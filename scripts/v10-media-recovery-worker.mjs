// Test-only worker: fixed loopback database, attested marker and local fake provider.
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { reserveMediaContent } from '../src/lib/data/media-reservation.ts';
import { uploadManagedMedia } from '../src/lib/media-upload-core.ts';
import { reconcilePendingMedia } from '../src/lib/media-reconciliation-core.ts';
import { postgresReconciliationIO } from './reconcile-managed-media.mjs';
import { createAdminProductCore } from '../src/lib/data/admin-product-mutation-core.ts';
import { adminProductCreateSchema } from '../src/lib/admin-product-contract.ts';

async function main() {
  const [phase, id, seed, categoryId, brandId] = process.argv.slice(2);
  if (!['reserve', 'upload-interrupted', 'upload-crash', 'reconcile', 'absent', 'uncertain', 'foreign', 'stale', 'attach', 'attach-shared'].includes(phase) || !/^[0-9a-f-]{36}$/u.test(id ?? '') || !/^\d{1,3}$/u.test(seed ?? '') || Number(seed) > 255) throw new Error('Invalid test parameters.');
  const connection = process.env.PIXEL_MEDIA_V10_TEST_URL, marker = process.env.PIXEL_LOCAL_TEST_MARKER, requestedRoot = process.env.PIXEL_MEDIA_V10_TEST_ROOT;
  if (!connection || !requestedRoot || !/^[0-9a-f]{32}$/u.test(marker ?? '')) throw new Error('Missing isolated target.');
  const url = new URL(connection); if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1' || url.pathname !== '/pixel_store_reconcile_test') throw new Error('Invalid isolated target.');
  const root = await realpath(requestedRoot); if (!/^v10-media-test-[0-9a-f-]+$/u.test(basename(root))) throw new Error('Invalid fixture root.');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection }) });
  try {
    const [identity] = await db.$queryRaw`SELECT current_database() AS db, inet_server_addr()::text AS address, current_setting('pixel_store.test_instance', true) AS marker, current_setting('neon.project_id', true) AS neon`;
    if (identity.db !== 'pixel_store_reconcile_test' || identity.address !== '127.0.0.1/32' || identity.marker !== marker || identity.neon !== null) throw new Error('Target verification failed.');
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, Number(seed)]), sha256 = createHash('sha256').update(bytes).digest('hex');
    const publicId = `pixel-store/prelaunch/${id}`, canonicalUrl = `https://res.cloudinary.com/demo/image/upload/v1/${publicId}.png`, directory = resolve(root, 'provider'); await mkdir(directory, { recursive: true });
    const objectPath = resolve(directory, `${id}.png`), config = { cloudName: 'demo', apiKey: 'synthetic', apiSecret: 'synthetic' };
    let result;
    if (phase === 'reserve') {
      result = await reserveMediaContent(db, { id, publicId, cloudName: 'demo', mimeType: 'image/png', sizeBytes: bytes.length, sha256 });
    } else if (phase === 'upload-interrupted' || phase === 'upload-crash') {
      result = await uploadManagedMedia(bytes, 'image/png', config, { reserve: (value) => reserveMediaContent(db, value), complete: async () => { if (phase === 'upload-crash') process.exit(77); throw new Error('Simulated stop before READY'); } }, async () => { await writeFile(objectPath, bytes, { flag: 'wx' }); return { publicId, url: canonicalUrl }; }, () => id);
    } else if (phase === 'attach' || phase === 'attach-shared') {
      if (!/^[0-9a-f-]{36}$/u.test(categoryId ?? '') || !/^[0-9a-f-]{36}$/u.test(brandId ?? '')) throw new Error('Invalid fixture references.');
      const slug = `v10-${phase}-${id}`, existing = await db.product.findUnique({ where: { slug }, include: { images: true } });
      if (existing) {
        if (existing.images.length !== 1 || existing.images[0].publicId !== publicId || existing.priceUsdCents !== 1000) throw new Error('Existing fixture changed.');
        result = { kind: 'unchanged', id: existing.id, updatedAt: existing.updatedAt.toISOString() };
      } else {
        const input = adminProductCreateSchema.parse({ slug, sku: `V10-${phase}-${id}`, nameAr: 'منتج اختبار', descriptionAr: 'اختبار', categoryId, brandId, priceUsdCents: 1000, stockStatus: 'ON_REQUEST', isActive: false, galleryConfiguration: { items: [{ mediaId: id }] } });
        result = await createAdminProductCore(input, { transaction: (callback) => db.$transaction(callback, { isolationLevel: 'Serializable' }) });
        if (result.kind !== 'created') throw new Error('Fixture attachment failed.');
        result = { kind: 'created', id: result.item.id };
      }
    } else {
      const inspect = async (media) => {
        if (phase === 'uncertain') return { kind: 'uncertain' };
        if (phase === 'absent') return { kind: 'absent' };
        if (phase === 'stale') await db.managedMedia.update({ where: { id }, data: { updatedAt: new Date() } });
        let originalBytes; try { originalBytes = await readFile(objectPath); } catch { return { kind: 'absent' }; }
        return { kind: 'found', cloudName: phase === 'foreign' ? 'foreign' : 'demo', publicId: media.publicId, canonicalUrl, originalBytes };
      };
      result = await reconcilePendingMedia(id, 'demo', postgresReconciliationIO(db, inspect), { now: new Date(), minAgeMs: 300000, apply: true, writersDrained: true });
    }
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally { await db.$disconnect(); }
}
main().catch(() => { process.stderr.write('Isolated media recovery fixture stopped.\n'); process.exitCode = 1; });
