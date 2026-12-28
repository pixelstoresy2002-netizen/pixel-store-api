import { createHash } from 'node:crypto';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import dotenv from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { cloudinaryTransport, mediaConfig } from '../src/lib/media-upload-core.ts';
import { APPROVED_SHA256, TARGET, alreadyApplied, loadApprovedPlan, updateServiceImageLinks, uploadApproved, verifyOriginalRows, verifyReadyMedia } from './service-image-migration-core.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const must = (ok, message) => { if (!ok) throw new Error(message); };
const args = new Map(process.argv.slice(2).map((arg) => { const i = arg.indexOf('='); return i < 0 ? [arg, ''] : [arg.slice(0, i), arg.slice(i + 1)]; }));
const allow = new Set(['--backup-receipt', '--maintenance', '--visual', '--apply', '--dry-run']);
must([...args.keys()].every((key) => allow.has(key)), 'Unsupported option.');
must(args.has('--apply') !== args.has('--dry-run'), 'Choose exactly one mode.');
const applying = args.has('--apply');
if (applying) must(args.get('--maintenance') === 'confirmed' && args.get('--visual') === 'approved' && args.has('--backup-receipt'), 'Owner visual, maintenance and backup attestations are required.');

async function verifyBackup() {
  const folder = await realpath(resolve(process.env.LOCALAPPDATA, 'PixelStore/private-backups'));
  const path = await realpath(args.get('--backup-receipt'));
  const receipt = JSON.parse(await readFile(path, 'utf8'));
  const archive = await realpath(receipt.archive), details = await stat(archive), age = Date.now() - Date.parse(receipt.createdAt);
  must(dirname(path).toLowerCase() === folder.toLowerCase() && dirname(archive).toLowerCase() === folder.toLowerCase() && `${archive}.receipt.json`.toLowerCase() === path.toLowerCase() && age >= 0 && age <= 30 * 60 * 1000 && Math.abs(details.mtimeMs - Date.parse(receipt.createdAt)) <= 10 * 60 * 1000 && ['project', 'branch', 'endpoint', 'database'].every((key) => receipt.target?.[key] === TARGET[key]) && receipt.archiveList === 'passed' && hash(await readFile(archive)) === receipt.sha256, 'Backup receipt is invalid or stale.');
  const list = spawnSync(resolve(process.env.LOCALAPPDATA, 'PixelStore/postgresql18/pgsql/bin/pg_restore.exe'), ['--list', archive], { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
  must(list.status === 0 && list.stdout.includes('Archive created at'), 'Backup archive listing failed.');
  return receipt.sha256;
}

async function verifyTarget(db) {
  const rows = await db.$queryRaw`SELECT current_database() AS database_name, current_setting('neon.project_id', true) AS project_id, current_setting('neon.branch_id', true) AS branch_id, current_setting('neon.endpoint_id', true) AS endpoint_id`;
  const x = rows[0];
  must(x?.database_name === TARGET.database && x?.project_id === TARGET.project && x?.branch_id === TARGET.branch && x?.endpoint_id === TARGET.endpoint, 'Database identity mismatch.');
}

async function verifyDelivery(media) {
  verifyReadyMedia(entries, media);
  for (const row of entries) {
    const asset = media.find((item) => item.id === row.mediaId);
    const response = await fetch(asset.url, { signal: AbortSignal.timeout(20000), redirect: 'error' });
    must(response.status === 200 && response.headers.get('content-type')?.split(';')[0] === 'image/png', 'Managed media delivery failed.');
    const bytes = Buffer.from(await response.arrayBuffer());
    must(bytes.length === row.pngSizeBytes && hash(bytes) === row.pngSha256, 'Managed media delivered bytes mismatch.');
  }
}

async function unrelatedMediaDigest(db) {
  const products = await db.productImage.findMany({ select: { id: true, publicId: true, url: true }, orderBy: { id: 'asc' } });
  const banners = await db.homepageBanner.findMany({ select: { id: true, imagePublicId: true, imageUrl: true }, orderBy: { id: 'asc' } });
  return hash(JSON.stringify({ products, banners }));
}

const entries = await loadApprovedPlan('data/service-image-migration-manifest.json', '../pixel-store-design/public/assets/services');
const env = dotenv.parse(await readFile('.env'));
const config = mediaConfig(env), url = new URL(env.DATABASE_URL_UNPOOLED);
must(config?.cloudName === TARGET.cloud && url.hostname.split('.')[0] === TARGET.endpoint && decodeURIComponent(url.pathname.slice(1)) === TARGET.database, 'Configured target mismatch.');
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL_UNPOOLED }) });
let phase = 'initial';
const report = { manifestSha256: APPROVED_SHA256, uploaded: [], updated: null, phase };
try {
  const backupSha256 = applying ? await verifyBackup() : null;
  phase = 'read-only-preflight';
  const preflight = await client.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    await verifyTarget(tx);
    const services = await tx.storeService.findMany({ where: { id: { in: [...new Set(entries.map((x) => x.serviceId))] } }, select: { id: true, slug: true } });
    const images = await tx.serviceImage.findMany({ where: { serviceId: { in: services.map((x) => x.id) } } });
    const duplicates = await tx.managedMedia.findMany({ where: { sha256: { in: entries.map((x) => x.pngSha256) } } });
    must(duplicates.every((asset) => entries.some((x) => x.mediaId === asset.id && x.pngSha256 === asset.sha256 && x.proposedPublicId === asset.publicId)), 'Existing identical media requires reconciliation.');
    let complete = false;
    if (duplicates.length === entries.length && duplicates.every((asset) => asset.status === 'READY')) complete = alreadyApplied(entries, images, services, duplicates);
    if (!complete) verifyOriginalRows(entries, images, services);
    return { unrelated: await unrelatedMediaDigest(tx), complete };
  }, { isolationLevel: 'RepeatableRead', maxWait: 15000, timeout: 30000 });
  if (applying && !preflight.complete) {
  await verifyBackup();
  phase = 'managed-uploads';
  const ledger = {
    reserve: async (data) => {
      try { await client.managedMedia.create({ data }); return { kind: 'created' }; }
      catch (error) {
        if (error?.code !== 'P2002') throw error;
        const existing = await client.managedMedia.findUnique({ where: { id: data.id } });
        if (!existing) throw error;
        return { kind: 'existing', ...existing };
      }
    },
    complete: async (id, assetUrl) => (await client.managedMedia.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'READY', url: assetUrl } })).count === 1,
  };
  await uploadApproved(entries, config, ledger, cloudinaryTransport, (item) => report.uploaded.push(item));
  phase = 'verify-delivery-before-update';
  await verifyDelivery(await client.managedMedia.findMany({ where: { id: { in: entries.map((x) => x.mediaId) } } }));
  await verifyBackup();
  phase = 'atomic-service-image-update';
  report.updated = await client.$transaction(async (tx) => { await verifyTarget(tx); return updateServiceImageLinks(tx, entries); }, { isolationLevel: 'Serializable', maxWait: 15000, timeout: 180000 });
  phase = 'verify-unrelated-media';
  must(await unrelatedMediaDigest(client) === preflight.unrelated, 'Unrelated media changed; investigate concurrent activity.');
  phase = 'complete'; report.backupSha256 = backupSha256;
  } else { phase = applying ? 'already-applied' : 'dry-run-complete'; }
} catch (error) {
  report.error = { code: typeof error?.code === 'string' && /^P\d{4}$/u.test(error.code) ? error.code : undefined, name: ['TypeError', 'AbortError', 'TimeoutError'].includes(error?.name) ? error.name : undefined, causeCode: typeof error?.cause?.code === 'string' && /^[A-Z][A-Z0-9_]{1,40}$/u.test(error.cause.code) ? error.cause.code : undefined, message: /^(Approved |Manifest |Asset |Service |Managed |Cloud |Upload |Backup |Database |Configured |Existing |Concurrent |Final )/u.test(error?.message ?? '') ? error.message : 'Operation stopped; inspect state before any retry.' };
  process.exitCode = 1;
} finally {
  report.phase = phase;
  const receipt = resolve(process.env.LOCALAPPDATA, `PixelStore/service-image-receipt-${Date.now()}.json`);
  try { await writeFile(receipt, JSON.stringify(report, null, 2), { flag: 'wx' }); console.log(JSON.stringify({ ...report, receipt })); }
  catch { console.error('Receipt write failed; inspect deterministic IDs before any retry.'); process.exitCode = 1; }
  await client.$disconnect();
}
