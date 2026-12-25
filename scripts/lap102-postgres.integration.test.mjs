import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { compileLap102 } from './lap102-plan.mjs';
import { inspectLap102 } from './lap102-preflight.mjs';
import { applyLap102Content, ensureLap102Media } from './lap102-apply.mjs';

const connection = process.env.PIXEL_LAP102_TEST_DATABASE_URL, marker = process.env.PIXEL_LOCAL_TEST_MARKER;
if (!connection || !/^[0-9a-f]{32}$/u.test(marker ?? '')) throw new Error('A disposable local LAP-102 database and marker are required.');
const url = new URL(connection);
if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1' || !/^\/pixel_store_lap102_[0-9a-f]{32}$/u.test(url.pathname)) throw new Error('Refusing nonlocal or incorrectly named database.');
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection }) });
const raw = await readFile('data/prelaunch-live-acceptance-proposal.json'), manifest = JSON.parse(raw);
const assets = new Map(await Promise.all(manifest.sources.map(async (item) => [item.id, await readFile(item.localPath)])));
const plan = compileLap102(raw, assets, new Date('2026-12-25T12:00:00Z'));
const config = { cloudName: 'eg8a5nuc', apiKey: 'local-test-key', apiSecret: 'local-test-secret' };

test('approved exact scope uses production cores, preserves records, rolls back atomically and replays safely on PostgreSQL', async () => {
  const previousFlag = process.env.PIXEL_STORE_VARIANT_PUBLICATION;
  try {
    const [identity] = await db.$queryRaw`SELECT current_database() AS db, inet_server_addr()::text AS address, current_setting('pixel_store.test_instance', true) AS marker, current_setting('neon.project_id', true) AS neon_project`;
    assert.equal(identity.db, url.pathname.slice(1)); assert.equal(identity.address, '127.0.0.1/32'); assert.equal(identity.marker, marker); assert.equal(identity.neon_project, null);
    const brandId = randomUUID();
    await db.category.create({ data: { id: plan.category.id, slug: plan.input.category.slug, nameAr: 'اختبار', nameEn: 'Test', updatedAt: new Date(plan.category.expectedUpdatedAt) } });
    await db.brand.create({ data: { id: brandId, slug: 'original-test-brand', name: 'Original test brand', normalizedName: 'original test brand' } });
    await db.siteSettings.create({ data: { id: plan.input.settings.id, storeNameAr: 'اختبار', storeNameEn: 'Test', usdToSypRate: plan.input.settings.observedUsdToSypRate } });
    for (const item of plan.existing) await db.product.create({ data: { id: item.id, slug: item.slug, sku: `TEST-${item.id}`, nameAr: 'اختبار', descriptionAr: 'اختبار', priceUsdCents: item.observedPriceUsdCents, stockStatus: item.observedAvailability, isActive: true, categoryId: plan.category.id, brandId, updatedAt: new Date(item.patch.expectedUpdatedAt), extraSpecs: { retained: 'unchanged' } } });
    const preview = await db.$transaction(async (tx) => { await tx.$executeRaw`SET TRANSACTION READ ONLY`; return inspectLap102(tx, plan); }, { isolationLevel: 'RepeatableRead' });
    assert.equal(preview.mode, 'ready'); assert.equal(await db.managedMedia.count(), 0);
    await assert.rejects(db.$transaction(async (tx) => { await tx.product.update({ where: { id: plan.existing[0].id }, data: { priceUsdCents: 1 } }); return inspectLap102(tx, plan); }), /Existing product changed/u);
    assert.equal(await db.managedMedia.count(), 0);
    let calls = 0; const transport = async ({ publicId }) => { calls++; return { publicId, url: `https://res.cloudinary.com/eg8a5nuc/image/upload/${publicId}.png` }; };
    await assert.rejects(ensureLap102Media(db, plan, config, transport, async () => true, async () => { throw new Error('receipt unavailable'); }), /receipt unavailable/u);
    assert.equal(calls, 0); assert.equal(await db.managedMedia.count(), 0);
    const uploaded = await ensureLap102Media(db, plan, config, transport, async () => true);
    assert.equal(uploaded.length, 15); assert.equal(calls, 15); assert.equal(await db.managedMedia.count({ where: { status: 'READY' } }), 15);
    const replayed = await ensureLap102Media(db, plan, config, transport, async () => true);
    assert.equal(calls, 15); assert.ok(replayed.every((item) => item.replayed));
    process.env.PIXEL_STORE_VARIANT_PUBLICATION = 'disabled';
    await assert.rejects(db.$transaction((tx) => applyLap102Content(tx, plan), { isolationLevel: 'Serializable', timeout: 60000 }), /Publication gate is disabled/u);
    assert.equal(await db.product.count(), 5);
    process.env.PIXEL_STORE_VARIANT_PUBLICATION = 'enabled';
    await assert.rejects(db.$transaction((tx) => applyLap102Content(new Proxy(tx, { get(object, property, receiver) { if (property !== 'homepageBanner') return Reflect.get(object, property, receiver); return new Proxy(object.homepageBanner, { get(delegate, method, inner) { if (method === 'create') return async () => { throw new Error('synthetic banner failure'); }; return Reflect.get(delegate, method, inner); } }); } }), plan), { isolationLevel: 'Serializable', timeout: 60000 }), /synthetic banner failure/u);
    assert.equal(await db.product.count(), 5); assert.equal(await db.productImage.count(), 0); assert.equal(await db.productAttribute.count(), 0); assert.equal(await db.brand.count({ where: { id: plan.brandId } }), 0); assert.equal(await db.managedMedia.count(), 15);
    const result = await db.$transaction((tx) => applyLap102Content(tx, plan), { isolationLevel: 'Serializable', timeout: 60000 });
    assert.equal(result.mode, 'applied'); assert.equal(result.products.length, 3);
    assert.equal(await db.product.count(), 8); assert.equal(await db.productVariant.count(), 9); assert.equal(await db.productAttribute.count(), 5); assert.equal(await db.offer.count(), 4); assert.equal(await db.homepageBanner.count(), 5); assert.equal(await db.productImage.count(), 9);
    for (const item of plan.existing) { const row = await db.product.findUniqueOrThrow({ where: { id: item.id } }); assert.equal(row.priceUsdCents, item.observedPriceUsdCents); assert.equal(row.stockStatus, item.observedAvailability); assert.deepEqual(row.extraSpecs, { retained: 'unchanged' }); }
    const before = await db.product.findUniqueOrThrow({ where: { id: plan.existing[0].id } });
    const again = await db.$transaction((tx) => applyLap102Content(tx, plan), { isolationLevel: 'Serializable', timeout: 60000 });
    assert.equal(again.mode, 'already-applied'); assert.equal((await db.product.findUniqueOrThrow({ where: { id: before.id } })).updatedAt.toISOString(), before.updatedAt.toISOString());
    await db.brand.update({ where: { id: plan.brandId }, data: { name: 'changed locally' } });
    await assert.rejects(db.$transaction((tx) => applyLap102Content(tx, plan), { isolationLevel: 'Serializable', timeout: 60000 }), /incomplete, modified, or conflict/u);
    assert.equal(await db.product.count(), 8);
    const id = randomUUID(), pending = { ...plan.uploads[0], idempotencyKey: id, cloudPublicId: `pixel-store/prelaunch/${id}` };
    let pendingCalls = 0;
    await assert.rejects(ensureLap102Media(db, { ...plan, uploads: [pending] }, config, async () => { pendingCalls++; return null; }, async () => true), /pending or conflicting/u);
    await assert.rejects(ensureLap102Media(db, { ...plan, uploads: [pending] }, config, async () => { pendingCalls++; return null; }, async () => true), /pending or conflicting/u);
    assert.equal(pendingCalls, 1); assert.equal((await db.managedMedia.findUniqueOrThrow({ where: { id } })).status, 'PENDING');
  } finally {
    if (previousFlag === undefined) delete process.env.PIXEL_STORE_VARIANT_PUBLICATION; else process.env.PIXEL_STORE_VARIANT_PUBLICATION = previousFlag;
    await db.$disconnect();
  }
});
