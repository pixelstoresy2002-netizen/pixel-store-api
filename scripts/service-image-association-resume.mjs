import { createHash } from 'node:crypto';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import dotenv from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { APPROVED_SHA256, TARGET, alreadyApplied, loadApprovedPlan, updateServiceImageLinks, verifyOriginalRows } from './service-image-migration-core.mjs';
import { verifyDeliveries } from './service-image-delivery.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const must = (value, message) => { if (!value) throw new Error(message); };
const args = new Map(process.argv.slice(2).map((x) => { const i = x.indexOf('='); return i < 0 ? [x, ''] : [x.slice(0, i), x.slice(i + 1)]; }));
must([...args.keys()].every((x) => ['--apply', '--dry-run', '--maintenance', '--backup-receipt'].includes(x)) && args.has('--apply') !== args.has('--dry-run'), 'Select exactly one valid mode.');
const applying = args.has('--apply');
if (applying) must(args.get('--maintenance') === 'confirmed' && args.has('--backup-receipt'), 'A current maintenance window and backup are required.');

async function backup() {
  const directory = await realpath(resolve(process.env.LOCALAPPDATA, 'PixelStore/private-backups'));
  const path = await realpath(args.get('--backup-receipt')), receipt = JSON.parse(await readFile(path, 'utf8')), archive = await realpath(receipt.archive), info = await stat(archive);
  const age = Date.now() - Date.parse(receipt.createdAt);
  must(dirname(path).toLowerCase() === directory.toLowerCase() && dirname(archive).toLowerCase() === directory.toLowerCase() && `${archive}.receipt.json`.toLowerCase() === path.toLowerCase() && age >= 0 && age <= 30 * 60 * 1000 && Math.abs(info.mtimeMs - Date.parse(receipt.createdAt)) < 600000 && ['project', 'branch', 'endpoint', 'database'].every((k) => receipt.target?.[k] === TARGET[k]) && receipt.archiveList === 'passed' && hash(await readFile(archive)) === receipt.sha256, 'Backup is invalid or stale.');
  const list = spawnSync(resolve(process.env.LOCALAPPDATA, 'PixelStore/postgresql18/pgsql/bin/pg_restore.exe'), ['--list', archive], { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
  must(list.status === 0 && list.stdout.includes('Archive created at'), 'Backup archive listing failed.');
  return receipt.sha256;
}

async function target(db) {
  const [x] = await db.$queryRaw`SELECT current_database() db, current_setting('neon.project_id',true) project, current_setting('neon.branch_id',true) branch, current_setting('neon.endpoint_id',true) endpoint`;
  must(x?.db === TARGET.database && x?.project === TARGET.project && x?.branch === TARGET.branch && x?.endpoint === TARGET.endpoint, 'Database identity mismatch.');
}

async function unrelated(db) {
  const products = await db.productImage.findMany({ select: { id: true, publicId: true, url: true }, orderBy: { id: 'asc' } });
  const banners = await db.homepageBanner.findMany({ select: { id: true, imagePublicId: true, imageUrl: true }, orderBy: { id: 'asc' } });
  return hash(JSON.stringify({ products, banners }));
}

const entries = await loadApprovedPlan('data/service-image-migration-manifest.json', '../pixel-store-design/public/assets/services');
const env = dotenv.parse(await readFile('.env')), url = new URL(env.DATABASE_URL_UNPOOLED);
must(url.hostname.split('.')[0] === TARGET.endpoint && decodeURIComponent(url.pathname.slice(1)) === TARGET.database, 'Configured target mismatch.');
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL_UNPOOLED }) });
let phase = 'starting';
const report = { manifestSha256: APPROVED_SHA256, mode: applying ? 'apply' : 'dry-run', uploads: 0, updated: null };
try {
  const backupSha256 = applying ? await backup() : null;
  phase = 'read-only-preflight';
  const state = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    await target(tx);
    const serviceIds = [...new Set(entries.map((x) => x.serviceId))];
    const services = await tx.storeService.findMany({ where: { id: { in: serviceIds } }, select: { id: true, slug: true } });
    const images = await tx.serviceImage.findMany({ where: { serviceId: { in: serviceIds } } });
    const media = await tx.managedMedia.findMany({ where: { id: { in: entries.map((x) => x.mediaId) } } });
    const complete = alreadyApplied(entries, images, services, media);
    if (!complete) verifyOriginalRows(entries, images, services);
    return { media, complete, unrelatedHash: await unrelated(tx) };
  }, { isolationLevel: 'RepeatableRead', maxWait: 15000, timeout: 30000 });
  phase = 'original-and-optimized-verification';
  report.delivery = await verifyDeliveries(entries, state.media);
  if (applying && !state.complete) {
    await backup();
    phase = 'association-transaction';
    report.updated = await db.$transaction(async (tx) => { await target(tx); return updateServiceImageLinks(tx, entries); }, { isolationLevel: 'Serializable', maxWait: 15000, timeout: 180000 });
    phase = 'unrelated-media-verification';
    must(await unrelated(db) === state.unrelatedHash, 'Unrelated media changed; investigate concurrent activity.');
    report.backupSha256 = backupSha256;
    phase = 'complete';
  } else { phase = applying ? 'already-applied' : 'dry-run-complete'; }
} catch (error) {
  report.error = { code: typeof error?.code === 'string' && /^P\d{4}$/u.test(error.code) ? error.code : undefined, name: ['TypeError', 'AbortError', 'TimeoutError'].includes(error?.name) ? error.name : undefined, causeCode: typeof error?.cause?.code === 'string' && /^[A-Z][A-Z0-9_]{1,40}$/u.test(error.cause.code) ? error.cause.code : undefined, message: /^(Original |Optimized |Delivered |Managed |Service |Backup |Database |Unrelated |Concurrent |Final )/u.test(error?.message ?? '') ? error.message : 'Stopped; inspect state before any retry.' };
  process.exitCode = 1;
} finally {
  report.phase = phase;
  const path = resolve(process.env.LOCALAPPDATA, `PixelStore/service-image-association-receipt-${Date.now()}.json`);
  try { await writeFile(path, JSON.stringify(report, null, 2), { flag: 'wx' }); console.log(JSON.stringify({ ...report, delivery: report.delivery?.length ?? 0, receipt: path })); }
  catch { console.error('Receipt write failed; inspect state before any retry.'); process.exitCode = 1; }
  await db.$disconnect();
}
