import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, connect } from 'node:net';
import test from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { compileLap102 } from './lap102-plan.mjs';
import { applyLap102Content, verifyReadyLap102Media } from './lap102-apply.mjs';
import { inspectLap102 } from './lap102-preflight.mjs';
import { createQueryProfiler } from './lap102-profiling.mjs';

const connection = process.env.PIXEL_LAP102_TEST_DATABASE_URL, marker = process.env.PIXEL_LOCAL_TEST_MARKER;
if (!connection || !/^[0-9a-f]{32}$/u.test(marker ?? '')) throw new Error('A disposable local LAP-102 database and marker are required.');
const url = new URL(connection);
if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1' || !/^\/pixel_store_lap102_[0-9a-f]{32}$/u.test(url.pathname)) throw new Error('Refusing nonlocal or incorrectly named database.');
const raw = await readFile('data/prelaunch-live-acceptance-proposal.json'), manifest = JSON.parse(raw);
const assets = new Map(await Promise.all(manifest.sources.map(async (item) => [item.id, await readFile(item.localPath)])));
const plan = compileLap102(raw, assets, new Date('2026-12-25T12:00:00Z'));
const direct = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection }) });

test('full approved manifest completes and replays over representative loopback latency', { timeout: 360000 }, async () => {
  const oldFlag = process.env.PIXEL_STORE_VARIANT_PUBLICATION;
  let proxy, networkDb;
  try {
    const [identity] = await direct.$queryRaw`SELECT current_database() AS db, inet_server_addr()::text AS address, current_setting('pixel_store.test_instance', true) AS marker, current_setting('neon.project_id', true) AS neon_project`;
    assert.equal(identity.db, url.pathname.slice(1)); assert.equal(identity.address, '127.0.0.1/32'); assert.equal(identity.marker, marker); assert.equal(identity.neon_project, null);
    const brandId = randomUUID();
    await direct.category.create({ data: { id: plan.category.id, slug: plan.input.category.slug, nameAr: 'اختبار', nameEn: 'Test', updatedAt: new Date(plan.category.expectedUpdatedAt) } });
    await direct.brand.create({ data: { id: brandId, slug: 'original-test-brand', name: 'Original test brand', normalizedName: 'original test brand' } });
    await direct.siteSettings.create({ data: { id: plan.input.settings.id, storeNameAr: 'اختبار', storeNameEn: 'Test', usdToSypRate: plan.input.settings.observedUsdToSypRate } });
    for (const item of plan.existing) await direct.product.create({ data: { id: item.id, slug: item.slug, sku: `TEST-${item.id}`, nameAr: 'اختبار', descriptionAr: 'اختبار', priceUsdCents: item.observedPriceUsdCents, stockStatus: item.observedAvailability, isActive: true, categoryId: plan.category.id, brandId, updatedAt: new Date(item.patch.expectedUpdatedAt), extraSpecs: { retained: 'unchanged' } } });
    await direct.managedMedia.createMany({ data: plan.uploads.map((upload) => ({ id: upload.idempotencyKey, publicId: upload.cloudPublicId, url: `https://res.cloudinary.com/eg8a5nuc/image/upload/${upload.cloudPublicId}.png`, mimeType: upload.mimeType, sizeBytes: upload.bytes.length, sha256: upload.sha256, status: 'READY' })) });
    const sockets = new Set();
    proxy = createServer((downstream) => {
      const upstream = connect(Number(url.port), '127.0.0.1'); sockets.add(downstream); sockets.add(upstream);
      for (const socket of [upstream, downstream]) { socket.on('error', () => {}); socket.on('close', () => sockets.delete(socket)); }
      downstream.on('data', (chunk) => setTimeout(() => { if (!upstream.destroyed) upstream.write(chunk); }, 121));
      upstream.on('data', (chunk) => setTimeout(() => { if (!downstream.destroyed) downstream.write(chunk); }, 121));
      downstream.on('end', () => upstream.end()); upstream.on('end', () => downstream.end());
    });
    await new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(0, '127.0.0.1', resolve); });
    const proxyUrl = new URL(connection); proxyUrl.port = String(proxy.address().port);
    const profiler = createQueryProfiler();
    networkDb = new PrismaClient({ adapter: new PrismaPg({ connectionString: proxyUrl.toString() }), log: [{ emit: 'event', level: 'query' }] });
    networkDb.$on('query', profiler.query);
    const started = performance.now(); let acquired;
    process.env.PIXEL_STORE_VARIANT_PUBLICATION = 'enabled';
    const result = await networkDb.$transaction(async (tx) => { acquired = performance.now(); return applyLap102Content(tx, plan, profiler.setStage); }, { isolationLevel: 'Serializable', maxWait: 15000, timeout: 360000 });
    const elapsedMs = Math.round(performance.now() - started), queries = profiler.snapshot();
    assert.equal(result.mode, 'applied');
    assert.equal(await direct.product.count(), 8); assert.equal(await direct.productVariant.count(), 9); assert.equal(await direct.productImage.count(), 9); assert.equal(await direct.productAttribute.count(), 5); assert.equal(await direct.offer.count(), 4); assert.equal(await direct.homepageBanner.count(), 5); assert.equal(await direct.managedMedia.count({ where: { status: 'READY' } }), 15);
    for (const item of plan.existing) { const row = await direct.product.findUniqueOrThrow({ where: { id: item.id } }); assert.deepEqual(row.extraSpecs, { retained: 'unchanged' }); assert.equal(row.priceUsdCents, item.observedPriceUsdCents); assert.equal(row.stockStatus, item.observedAvailability); }
    const preview = await direct.$transaction((tx) => inspectLap102(tx, plan));
    assert.equal(preview.mode, 'already-applied'); let deliveries = 0;
    await verifyReadyLap102Media(plan, preview.media, async () => { deliveries++; return true; }); assert.equal(deliveries, 15);
    const replay = await direct.$transaction((tx) => applyLap102Content(tx, plan), { isolationLevel: 'Serializable', timeout: 60000 }); assert.equal(replay.mode, 'already-applied');
    assert.ok(elapsedMs < 180000, 'representative-latency execution must retain at least 50% timeout margin');
    console.log(JSON.stringify({ simulatedOneWayMs: 121, elapsedMs, acquisitionMs: Math.round(acquired - started), queryCount: queries.reduce((sum, entry) => sum + entry.count, 0), queries, stages: profiler.stageDurations() }));
    for (const socket of sockets) socket.destroy();
  } finally {
    await networkDb?.$disconnect();
    if (proxy) await new Promise((resolve) => proxy.close(resolve));
    await direct.$disconnect();
    if (oldFlag === undefined) delete process.env.PIXEL_STORE_VARIANT_PUBLICATION; else process.env.PIXEL_STORE_VARIANT_PUBLICATION = oldFlag;
  }
});
