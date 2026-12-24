import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { compileDraftPlan, executeDraftPlan } from './provision-prelaunch-drafts.mjs';

const connection = process.env.PIXEL_INQUIRY_TEST_DATABASE_URL, marker = process.env.PIXEL_LOCAL_TEST_MARKER;
if (!connection || !/^[0-9a-f]{32}$/u.test(marker ?? '')) throw new Error('A disposable local test database and its unique instance marker are required.');
const parsed = new URL(connection);
if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || parsed.hostname !== '127.0.0.1' || parsed.pathname !== '/pixel_store_inquiry_test') throw new Error('Refusing nonlocal or incorrectly named database.');
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection }) });
const manifest = JSON.parse(await readFile(new URL('../data/prelaunch-offer-proposal.json', import.meta.url), 'utf8'));
const plan = compileDraftPlan(manifest, 'draft-products-and-offers');

test('real PostgreSQL draft and offer application is atomic, hidden and safely repeatable', async () => {
  try {
    const identity = await db.$queryRaw`SELECT current_database() AS db, inet_server_addr()::text AS address, current_setting('pixel_store.test_instance', true) AS marker, current_setting('neon.project_id', true) AS neon_project`;
    assert.equal(identity[0].db, 'pixel_store_inquiry_test'); assert.equal(identity[0].address, '127.0.0.1/32'); assert.equal(identity[0].marker, marker); assert.equal(identity[0].neon_project, null);
    if (!await db.category.findUnique({ where: { id: manifest.categories[0].observedId } })) await db.category.create({ data: { id: manifest.categories[0].observedId, slug: 'accessories', nameAr: 'اختبار', nameEn: 'Test' } });
    if (!await db.brand.findUnique({ where: { id: manifest.brands[0].observedId } })) await db.brand.create({ data: { id: manifest.brands[0].observedId, slug: 'redragon', name: 'Redragon', normalizedName: 'redragon' } });
    const before = await db.product.count({ where: { id: { in: plan.items.map((item) => item.productId) } } });
    const preview = await db.$transaction((tx) => executeDraftPlan(tx, plan, 'dry-run'), { isolationLevel: 'RepeatableRead' });
    assert.equal(await db.product.count({ where: { id: { in: plan.items.map((item) => item.productId) } } }), before);
    assert.equal(preview.operations.filter((item) => item.kind === 'offer').length, 3);
    await db.$transaction((tx) => executeDraftPlan(tx, plan, 'apply'), { isolationLevel: 'Serializable' });
    const products = await db.product.findMany({ where: { id: { in: plan.items.map((item) => item.productId) } }, include: { variants: true, attributes: true } });
    assert.equal(products.length, 2); assert.ok(products.every((item) => !item.isActive));
    assert.equal(products.find((item) => item.id === plan.items[1].productId).variants.length, 3);
    assert.equal(products.find((item) => item.id === plan.items[1].productId).attributes.length, 1);
    assert.equal(await db.offer.count({ where: { id: { in: plan.offers.map((item) => item.id) } } }), 3);
    const replay = await db.$transaction((tx) => executeDraftPlan(tx, plan, 'apply'), { isolationLevel: 'Serializable' });
    assert.equal(replay.operations.filter((item) => item.action === 'skip-owned-matching-scope').length, 2);
    assert.equal(replay.operations.filter((item) => item.kind === 'offer' && item.action === 'skip-deterministic-id-matching-fields').length, 3);
    const conflicting = structuredClone(manifest), slug = `rollback-${randomUUID()}`;
    conflicting.products[0].slug = slug; conflicting.products[1].nameAr = 'تغيير متعارض'; conflicting.offers = [];
    const conflictPlan = compileDraftPlan(conflicting);
    await assert.rejects(db.$transaction((tx) => executeDraftPlan(tx, conflictPlan, 'apply'), { isolationLevel: 'Serializable' }), /different or modified/u);
    assert.equal(await db.product.count({ where: { slug } }), 0);
  } finally { await db.$disconnect(); }
});
