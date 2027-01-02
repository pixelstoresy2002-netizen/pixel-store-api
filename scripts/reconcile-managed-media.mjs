import { pathToFileURL } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { mediaConfig, MAX_IMAGE_BYTES } from '../src/lib/media-upload-core.ts';
import { reconcilePendingMedia } from '../src/lib/media-reconciliation-core.ts';

/** Read-only Cloudinary inspection; no upload, overwrite, or deletion. */
export function cloudinaryInspector(config, fetcher = fetch) {
  return async (media) => {
    const path = media.publicId.split('/').map(encodeURIComponent).join('/');
    const auth = Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64');
    const response = await fetcher(`https://api.cloudinary.com/v1_1/${config.cloudName}/resources/image/upload/${path}`, { headers: { Authorization: `Basic ${auth}` }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (response.status === 404) return { kind: 'absent' };
    if (!response.ok) return { kind: 'uncertain' };
    const data = await response.json();
    if (data.public_id !== media.publicId || data.resource_type !== 'image' || data.type !== 'upload' || typeof data.secure_url !== 'string') return { kind: 'uncertain' };
    const canonical = new URL(data.secure_url), prefix = `/${config.cloudName}/image/upload/`;
    if (canonical.protocol !== 'https:' || canonical.hostname !== 'res.cloudinary.com' || canonical.port || canonical.username || canonical.password || canonical.search || canonical.hash || !canonical.pathname.startsWith(prefix)) return { kind: 'uncertain' };
    const original = new URL(canonical); original.pathname = original.pathname.replace(prefix, `${prefix}fl_original/`);
    const file = await fetcher(original, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!file.ok || Number(file.headers.get('content-length') ?? 0) > MAX_IMAGE_BYTES || !file.body) return { kind: 'uncertain' };
    const reader = file.body.getReader(), parts = []; let length = 0;
    for (;;) { const part = await reader.read(); if (part.done) break; length += part.value.length; if (length > MAX_IMAGE_BYTES) { await reader.cancel(); return { kind: 'uncertain' }; } parts.push(part.value); }
    const bytes = new Uint8Array(length); let offset = 0; for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    return { kind: 'found', cloudName: config.cloudName, publicId: data.public_id, canonicalUrl: canonical.toString(), originalBytes: bytes };
  };
}

export function postgresReconciliationIO(db, inspect) {
  return {
    read: async (id) => { const item = await db.managedMedia.findUnique({ where: { id }, include: { contentIdentity: true } }); return item ? { ...item, identity: item.contentIdentity } : null; },
    inspect,
    promote: async (id, updatedAt, url) => (await db.managedMedia.updateMany({ where: { id, status: 'PENDING', updatedAt }, data: { status: 'READY', url } })).count === 1,
  };
}

/** Bounded discovery only: age does not establish that an uploader has stopped. */
export async function listPendingCandidates(db, after) {
  return db.managedMedia.findMany({ where: { status: 'PENDING', ...(after ? { id: { gt: after } } : {}) }, select: { id: true, updatedAt: true }, orderBy: { id: 'asc' }, take: 100 });
}

async function main() {
  const args = process.argv.slice(2), id = args.find((arg) => arg.startsWith('--id='))?.slice(5), after = args.find((arg) => arg.startsWith('--after='))?.slice(8), list = args.includes('--list-pending');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
  if (args.some((arg) => !arg.startsWith('--id=') && !arg.startsWith('--after=') && !['--apply', '--writers-drained', '--list-pending'].includes(arg)) || (list ? Boolean(id || args.includes('--apply') || args.includes('--writers-drained') || (after && !uuid.test(after))) : Boolean(!id || !uuid.test(id) || after))) throw new Error('Choose --list-pending [--after=<uuid>] or --id=<uuid> [--apply --writers-drained].');
  const connection = process.env.PIXEL_MEDIA_RECONCILE_LOCAL_URL, marker = process.env.PIXEL_LOCAL_TEST_MARKER;
  if (!connection || !/^[0-9a-f]{32}$/u.test(marker ?? '')) throw new Error('An isolated local database URL and unique test marker are required.');
  const parsed = new URL(connection);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || parsed.hostname !== '127.0.0.1' || parsed.pathname !== '/pixel_store_reconcile_test') throw new Error('Only the designated isolated local database is supported.');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection }) });
  try {
    const rows = await db.$queryRaw`SELECT current_database() AS db, inet_server_addr()::text AS address, current_setting('pixel_store.test_instance', true) AS marker, current_setting('neon.project_id', true) AS neon_project`;
    if (rows[0]?.db !== 'pixel_store_reconcile_test' || rows[0]?.address !== '127.0.0.1/32' || rows[0]?.marker !== marker || rows[0]?.neon_project !== null) throw new Error('Local database identity verification failed.');
    if (list) { process.stdout.write(`${JSON.stringify({ items: await listPendingCandidates(db, after) })}\n`); return; }
    const config = mediaConfig(process.env); if (!config) throw new Error('Cloudinary configuration is unavailable.');
    const result = await reconcilePendingMedia(id, config.cloudName, postgresReconciliationIO(db, cloudinaryInspector(config)), { now: new Date(), minAgeMs: 300000, apply: args.includes('--apply'), writersDrained: args.includes('--writers-drained') });
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally { await db.$disconnect(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(() => { process.stderr.write('Reconciliation stopped; verify local target and configuration. No credentials were printed.\n'); process.exitCode = 1; });
