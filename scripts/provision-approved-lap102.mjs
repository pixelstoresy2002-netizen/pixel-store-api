import { readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { basename, dirname, resolve } from 'node:path';
import dotenv from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { cloudinaryTransport, mediaConfig } from '../src/lib/media-upload-core.ts';
import { APPROVED_DIGEST, EXPECTED_RELEASE, TARGET, compileLap102, sha256 } from './lap102-plan.mjs';
import { inspectLap102 } from './lap102-preflight.mjs';
import { applyLap102Content, ensureLap102Media, verifyReadyLap102Media } from './lap102-apply.mjs';
import { sanitizedFailure, traceTransaction } from './lap102-diagnostics.mjs';
import { createQueryProfiler } from './lap102-profiling.mjs';

const migrations = ['20261114000000_init_pixel_store', '20261122000000_remove_legacy_account_issuer', '20261214000000_add_product_variants', '20261214010000_add_product_attributes', '20261214020000_simplify_product_entry', '20261214030000_add_customer_request_variant_snapshots', '20261224000000_add_managed_media', '20261224010000_add_inquiry_attempt_guard'];
const filenames = ['scripts/provision-approved-lap102.mjs', 'scripts/lap102-plan.mjs', 'scripts/lap102-preflight.mjs', 'scripts/lap102-apply.mjs', 'scripts/lap102-diagnostics.mjs', 'scripts/lap102-profiling.mjs', 'src/lib/admin-product-contract.ts', 'src/lib/admin-offer-contract.ts', 'src/lib/admin-banner-contract.ts', 'src/lib/admin-taxonomy-contract.ts', 'src/lib/data/admin-product-mutation-core.ts', 'src/lib/data/admin-product-contract.ts', 'src/lib/data/admin-offer-core.ts', 'src/lib/product-attributes.ts', 'src/lib/product-variants.ts', 'src/lib/product-sku.ts', 'src/lib/variant-public-release.ts', 'src/lib/media-upload-core.ts', 'prisma/schema.prisma', 'prisma.config.ts', 'package.json', 'package-lock.json', ...migrations.map((name) => `prisma/migrations/${name}/migration.sql`)];
const args = new Map(process.argv.slice(2).map((arg) => { const i = arg.indexOf('='); return i < 0 ? [arg, ''] : [arg.slice(0, i), arg.slice(i + 1)]; }));
const allowed = new Set(['--dry-run', '--apply', '--resume-content-only', '--method-authorization', '--approved-bundle', '--backup-receipt', '--attest-deployed-publication', '--attest-locked-dependencies', '--maintenance-confirmed', '--operator-label']);
if ([...args.keys()].some((key) => !allowed.has(key)) || args.has('--apply') === args.has('--dry-run')) throw new Error('Specify exactly one of --dry-run or --apply with documented options.');
if (args.has('--resume-content-only') && !args.has('--apply')) throw new Error('Content-only resumption requires apply mode.');

async function bundleDigest() {
  async function generatedFiles(folder) {
    const entries = await readdir(resolve(folder), { withFileTypes: true });
    const files = await Promise.all(entries.map((entry) => {
      if (entry.isSymbolicLink()) throw new Error('Generated client contains a symbolic link.');
      const name = `${folder}/${entry.name}`;
      return entry.isDirectory() ? generatedFiles(name) : [name];
    }));
    return files.flat();
  }
  // Include the entire application library so transitive imports cannot change after review.
  const paths = [...new Set([...filenames, ...await generatedFiles('src/generated/prisma'), ...await generatedFiles('src/lib')])].sort();
  const files = await Promise.all(paths.map(async (name) => `${name}:${sha256(await readFile(resolve(name)))}`));
  return sha256(files.join('\n'));
}
async function checksums() {
  const root = resolve('prisma/migrations'), names = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  if (JSON.stringify(names) !== JSON.stringify(migrations)) throw new Error('Unexpected migration inventory.');
  return Object.fromEntries(await Promise.all(names.map(async (name) => [name, sha256(await readFile(resolve(root, name, 'migration.sql')))])));
}
async function verifyTarget(tx, sums) {
  const rows = await tx.$queryRaw`SELECT current_database() AS database_name, current_setting('neon.project_id', true) AS project_id, current_setting('neon.branch_id', true) AS branch_id, current_setting('neon.endpoint_id', true) AS endpoint_id`;
  const value = rows[0];
  if (value?.database_name !== TARGET.database || value?.project_id !== TARGET.project || value?.branch_id !== TARGET.branch || value?.endpoint_id !== TARGET.endpoint) throw new Error('Database identity mismatch.');
  const history = await tx.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY migration_name`;
  if (history.length !== migrations.length || history.some((item, index) => item.migration_name !== migrations[index] || !item.finished_at || item.rolled_back_at || item.checksum !== sums[item.migration_name])) throw new Error('Migration history differs from expected.');
}
async function verifiedBackup(receiptPath) {
  if (!process.env.LOCALAPPDATA) throw new Error('Local backup directory is unavailable.');
  const folder = await realpath(resolve(process.env.LOCALAPPDATA, 'PixelStore/private-backups'));
  const actualReceipt = await realpath(resolve(receiptPath));
  if (dirname(actualReceipt).toLowerCase() !== folder.toLowerCase() || !basename(actualReceipt).endsWith('.dump.receipt.json')) throw new Error('Backup receipt must be in the private backup directory.');
  const receipt = JSON.parse(await readFile(actualReceipt, 'utf8'));
  const archive = await realpath(receipt.archive), age = Date.now() - Date.parse(receipt.createdAt), details = await stat(archive);
  if (dirname(archive).toLowerCase() !== folder.toLowerCase() || `${archive}.receipt.json`.toLowerCase() !== actualReceipt.toLowerCase() || !Number.isFinite(age) || age < 0 || age > 30 * 60 * 1000 || Math.abs(details.mtimeMs - Date.parse(receipt.createdAt)) > 10 * 60 * 1000 || receipt.archiveList !== 'passed' || receipt.target?.project !== TARGET.project || receipt.target?.branch !== TARGET.branch || receipt.target?.endpoint !== TARGET.endpoint || receipt.target?.database !== TARGET.database || sha256(await readFile(archive)) !== receipt.sha256) throw new Error('Backup receipt, age, target or checksum is invalid.');
  const restore = resolve(process.env.LOCALAPPDATA, 'PixelStore/postgresql18/pgsql/bin/pg_restore.exe');
  const list = spawnSync(restore, ['--list', archive], { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
  if (list.status !== 0 || !list.stdout.includes('Archive created at')) throw new Error('Backup archive listing failed.');
  return { folder, createdAt: receipt.createdAt, sha256: receipt.sha256 };
}

async function main() {
  const applying = args.has('--apply'), bundle = await bundleDigest();
  if (applying && (args.get('--method-authorization') !== 'owner-approved-lap102-direct' || args.get('--approved-bundle') !== bundle || args.get('--attest-deployed-publication') !== 'enabled' || args.get('--attest-locked-dependencies') !== 'yes' || args.get('--maintenance-confirmed') !== 'yes' || !/^[a-z0-9_-]{1,32}$/u.test(args.get('--operator-label') ?? '') || !args.get('--backup-receipt'))) throw new Error('Direct method authorization, exact reviewed bundle, current backup, publication and maintenance attestations are required.');
  const backup = applying ? await verifiedBackup(args.get('--backup-receipt')) : null;
  const raw = await readFile(resolve('data/prelaunch-live-acceptance-proposal.json'));
  const manifest = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/u, ''));
  const assetRoot = await realpath(resolve('data/prelaunch-assets'));
  const assets = new Map(await Promise.all(manifest.sources.map(async (source) => {
    const path = await realpath(resolve(source.localPath));
    if (dirname(path).toLowerCase() !== assetRoot.toLowerCase()) throw new Error('Asset must be inside the approved asset directory.');
    return [source.id, await readFile(path)];
  })));
  const plan = compileLap102(raw, assets), sums = await checksums();
  const releaseResponse = await fetch('https://api.pixelstoreonline.com/api/version', { signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (!releaseResponse.ok || (await releaseResponse.json()).commit !== EXPECTED_RELEASE) throw new Error('Deployed release identity differs.');
  const local = dotenv.parse(await readFile(resolve('.env'))), url = new URL(local.DATABASE_URL_UNPOOLED);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname.split('.')[0] !== TARGET.endpoint || url.hostname.includes('-pooler') || decodeURIComponent(url.pathname.slice(1)) !== TARGET.database) throw new Error('Configured direct database target differs.');
  const config = mediaConfig(local);
  if (!config || config.cloudName !== 'eg8a5nuc') throw new Error('Cloudinary configuration is incomplete or mismatched.');
  const profiler = createQueryProfiler();
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: local.DATABASE_URL_UNPOOLED }), log: [{ emit: 'event', level: 'query' }] });
  db.$on('query', profiler.query);
  let receipt, receiptPath, contentCommitted = false;
  try {
    profiler.setStage('read-only-preflight');
    const preview = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const mode = await tx.$queryRaw`SHOW transaction_read_only`;
      if (mode[0]?.transaction_read_only !== 'on') throw new Error('Read-only mode was not established.');
      await verifyTarget(tx, sums); return inspectLap102(tx, plan);
    }, { isolationLevel: 'RepeatableRead', maxWait: 15000, timeout: 90000 });
    const report = { mode: applying ? 'apply' : 'dry-run', target: TARGET, release: EXPECTED_RELEASE, manifestSha256: APPROVED_DIGEST, bundleSha256: bundle, contentState: preview.mode, operations: { existingProducts: plan.existing.map((item) => ({ slug: item.slug, id: item.id, expectedUpdatedAt: item.patch.expectedUpdatedAt, priceUsdCents: item.observedPriceUsdCents, stockStatus: item.observedAvailability, galleryConfiguration: item.patch.galleryConfiguration, attributeConfiguration: item.patch.attributeConfiguration })), newBrand: { id: plan.brandId, slug: plan.brand.slug, name: plan.brand.name }, families: plan.families.map((item) => ({ slug: item.product.slug, id: item.productId, sku: item.product.sku, nameAr: item.product.nameAr, nameEn: item.product.nameEn, descriptionAr: item.product.descriptionAr, descriptionEn: item.product.descriptionEn, priceUsdCents: item.product.priceUsdCents, categoryId: item.product.categoryId, brandId: item.product.brandId, axisName: item.product.variantConfiguration.axisName, variants: item.product.variantConfiguration.variants.map((variant, index) => ({ ...variant, id: item.variantIds[index] })), coverMediaId: item.coverMediaId, variantOverrideMediaId: item.variantOverrideMediaId, overrideVariantIndex: item.variantOverrideMediaId ? 0 : null })), media: plan.uploads.map((item) => ({ id: item.idempotencyKey, publicId: item.cloudPublicId, purpose: item.purpose, sha256: item.sha256, existingReady: Boolean(preview.media.get(item.idempotencyKey)) })), category: plan.category, offers: plan.offers.map((item) => ({ id: item.id, productSlug: item.productSlug, ...item.payload, state: item.state })), banners: plan.banners.map((item) => ({ id: item.id, ...item.payload, finalIsActive: true })), settings: 'unchanged', services: 'unchanged', syntheticInquiries: 'not executed by this tool' } };
    if (!applying || preview.mode === 'already-applied') { console.log(JSON.stringify(report, null, 2)); return; }
    if (args.has('--resume-content-only') && [...preview.media.values()].some((item) => !item)) throw new Error('Content-only resumption requires all approved media to be READY.');
    receiptPath = resolve(backup.folder, `lap102-${bundle}-${Date.now()}.receipt.json`);
    receipt = { manifestSha256: APPROVED_DIGEST, bundleSha256: bundle, target: TARGET, backupSha256: backup.sha256, operatorLabel: args.get('--operator-label'), startedAt: new Date().toISOString(), events: [] };
    await writeFile(receiptPath, JSON.stringify(receipt, null, 2), { flag: 'wx' });
    const record = async (event) => { receipt.events.push({ ...event, at: new Date().toISOString() }); await writeFile(receiptPath, JSON.stringify(receipt, null, 2)); };
    const verifyDelivery = async (imageUrl) => { const response = await fetch(imageUrl, { signal: AbortSignal.timeout(30000), redirect: 'error' }); const ok = response.ok && (response.headers.get('content-type') ?? '').startsWith('image/'); await response.body?.cancel(); return ok; };
    if (args.has('--resume-content-only')) {
      await verifyReadyLap102Media(plan, preview.media, verifyDelivery);
      await record({ phase: 'media-reuse-confirmed', count: preview.media.size });
    } else await ensureLap102Media(db, plan, config, cloudinaryTransport, verifyDelivery, record);
    await record({ phase: 'content-transaction-started' });
    // Local operator attestation only; this does not modify Vercel settings.
    process.env.PIXEL_STORE_VARIANT_PUBLICATION = 'enabled';
    let stage = 'verify-target', operation = 'raw-query';
    const transactionRequestedAt = performance.now();
    let acquiredAt;
    let result;
    try {
      result = await db.$transaction(async (tx) => { acquiredAt = performance.now(); profiler.setStage(stage); await verifyTarget(tx, sums); return applyLap102Content(traceTransaction(tx, (value) => { operation = value; }), plan, (value) => { stage = value; operation = 'unknown'; profiler.setStage(value); }); }, { isolationLevel: 'Serializable', maxWait: 15000, timeout: 360000 });
    } catch (error) {
      const diagnostic = sanitizedFailure(error, stage, operation);
      await record({ ...diagnostic, acquisitionMs: acquiredAt === undefined ? null : Math.round(acquiredAt - transactionRequestedAt), elapsedMs: Math.round(performance.now() - transactionRequestedAt), queries: profiler.snapshot(), stages: profiler.stageDurations() });
      console.error(JSON.stringify(diagnostic));
      throw error;
    }
    contentCommitted = true; await record({ phase: 'content-transaction-finished', result, acquisitionMs: Math.round(acquiredAt - transactionRequestedAt), elapsedMs: Math.round(performance.now() - transactionRequestedAt), queries: profiler.snapshot(), stages: profiler.stageDurations() });
    console.log(JSON.stringify({ ...report, result, receiptPath }, null, 2));
  } catch (error) {
    if (receiptPath) console.error(contentCommitted ? 'Content transaction completed but receipt or later work failed; inspect before retry.' : 'Stopped; media or transaction outcome may require reconciliation. Do not retry blindly.');
    throw error;
  } finally { await db.$disconnect(); }
}

main().catch((error) => {
  const safe = new Set(['Direct method authorization, exact reviewed bundle, current backup, publication and maintenance attestations are required.', 'Approved manifest hash mismatch.', 'Asset integrity mismatch.', 'Offer window no longer matches the approved scope.', 'Database identity mismatch.', 'Migration history differs from expected.', 'Settings changed.', 'Existing product changed or has associations.', 'Category changed or already has media.', 'Existing planned records are incomplete, modified, or conflict.', 'Media is conflicting, pending, or requires reconciliation.', 'Deployed release identity differs.']);
  console.error(safe.has(error?.message) ? error.message : 'Stopped safely; inspect the documented preflight and reconcile any receipt.'); process.exitCode = 1;
});
