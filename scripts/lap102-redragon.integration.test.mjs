import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { updateAdminProductMetadataCore } from '../src/lib/data/admin-product-mutation-core.ts';
import { normalizeAttributeIdentity } from '../src/lib/product-attributes.ts';
import { productAdapter } from './lap102-apply.mjs';
import { compileLap102, stableId } from './lap102-plan.mjs';
import { productImageId, verifyExistingProduct } from './lap102-preflight.mjs';

const connection = process.env.PIXEL_LAP102_TEST_DATABASE_URL, marker = process.env.PIXEL_LOCAL_TEST_MARKER;
if (!connection || !/^[0-9a-f]{32}$/u.test(marker ?? '')) throw new Error('A disposable local LAP-102 database and marker are required.');
const url = new URL(connection);
if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1' || !/^\/pixel_store_lap102_[0-9a-f]{32}$/u.test(url.pathname)) throw new Error('Refusing nonlocal or incorrectly named database.');
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection }) });
const baseline = JSON.parse(await readFile('scripts/fixtures/lap102-redragon-baseline.json', 'utf8'));
const raw = await readFile('data/prelaunch-live-acceptance-proposal.json'), manifest = JSON.parse(raw);
const assets = new Map(await Promise.all(manifest.sources.map(async (item) => [item.id, await readFile(item.localPath)])));
const plan = compileLap102(raw, assets, new Date('2026-12-25T12:00:00Z'));
const item = plan.existing.find((entry) => entry.slug === 'redragon-k617');
const dates = (object) => Object.fromEntries(Object.entries(object).map(([key, value]) => [key, ['createdAt', 'updatedAt'].includes(key) && value ? new Date(`${value}Z`) : value]));

test('redragon production-shaped relations preserve transaction-local image and attribute writes', async () => {
  try {
    const [identity] = await db.$queryRaw`SELECT current_database() AS db, inet_server_addr()::text AS address, current_setting('pixel_store.test_instance', true) AS marker, current_setting('neon.project_id', true) AS neon_project`;
    assert.equal(identity.db, url.pathname.slice(1)); assert.equal(identity.address, '127.0.0.1/32'); assert.equal(identity.marker, marker); assert.equal(identity.neon_project, null);
    assert.equal(baseline.product.id, item.id); assert.equal(baseline.images.length, 0); assert.equal(baseline.attributes.length, 0); assert.equal(baseline.variants.length, 0); assert.equal(baseline.tags.length, 1);
    const pending = [...baseline.tagCategories], inserted = new Set();
    while (pending.length) {
      const index = pending.findIndex((category) => !category.parentId || inserted.has(category.parentId));
      assert.notEqual(index, -1, 'category parents must be included');
      const [category] = pending.splice(index, 1);
      await db.category.create({ data: dates(category) }); inserted.add(category.id);
    }
    await db.brand.create({ data: dates(baseline.brand) });
    await db.useCaseTag.create({ data: { ...dates(baseline.tags[0]), categories: { connect: baseline.tagCategories.map(({ id }) => ({ id })) } } });
    await db.product.create({ data: { ...dates(baseline.product), useCaseTags: { connect: [{ id: baseline.tags[0].id }] } } });
    await db.managedMedia.create({ data: dates(baseline.approvedMedia) });
    const tag = await db.useCaseTag.findUniqueOrThrow({ where: { id: baseline.tags[0].id }, include: { categories: true } });
    assert.deepEqual(tag.categories.map(({ id }) => id).sort(), baseline.tagCategories.map(({ id }) => id).sort());
    const attr = item.patch.attributeConfiguration.items[0], definitionId = stableId(`definition:${normalizeAttributeIdentity(attr.nameAr)}`), valueId = stableId(`value:${definitionId}:${normalizeAttributeIdentity(attr.valueAr)}`), associationId = stableId(`association:${item.id}:${definitionId}`), imageId = productImageId(item.id, baseline.approvedMedia.publicId);
    let countsBeforeTimeout;
    await assert.rejects(db.$transaction(async (tx) => {
      const updated = await updateAdminProductMetadataCore(item.patch, { transaction: (callback) => callback(productAdapter(tx, {})) });
      assert.equal(updated.kind, 'updated');
      countsBeforeTimeout = [await tx.productImage.count({ where: { productId: item.id } }), await tx.productAttribute.count({ where: { productId: item.id } })];
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await verifyExistingProduct(tx, item, new Map([[baseline.approvedMedia.id, baseline.approvedMedia]]), 2);
    }, { isolationLevel: 'Serializable', timeout: 1000 }), (error) => error?.code === 'P2028');
    assert.deepEqual(countsBeforeTimeout, [1, 1]);
    assert.equal(await db.productImage.count({ where: { productId: item.id } }), 0);
    assert.equal(await db.productAttribute.count({ where: { productId: item.id } }), 0);
    const observations = [];
    const result = await db.$transaction(async (tx) => {
      const [identityBefore] = await tx.$queryRaw`SELECT txid_current()::text AS id`;
      const adapter = productAdapter(tx, {});
      const observe = async (phase) => {
        const [txIdentity] = await tx.$queryRaw`SELECT txid_current()::text AS id`;
        const images = await tx.productImage.findMany({ where: { productId: item.id }, select: { id: true, productId: true, publicId: true } });
        const attributes = await tx.productAttribute.findMany({ where: { productId: item.id }, select: { id: true, productId: true, attributeDefinitionId: true, attributeValueId: true } });
        observations.push({ phase, transaction: txIdentity.id, images, attributes });
      };
      const imageCreate = adapter.productImage.create, attributeCreate = adapter.productAttribute.create;
      adapter.productImage.create = async (args) => { const row = await imageCreate(args); await observe('image'); return row; };
      adapter.productAttribute.create = async (args) => { const row = await attributeCreate(args); await observe('attribute'); return row; };
      const updated = await updateAdminProductMetadataCore(item.patch, { transaction: (callback) => callback(adapter) });
      assert.equal(updated.kind, 'updated');
      const media = new Map([[baseline.approvedMedia.id, baseline.approvedMedia]]);
      let mismatch;
      assert.equal(await verifyExistingProduct(tx, item, media, 2, (value) => { mismatch = value; }), true, mismatch);
      await observe('final');
      for (const observation of observations) assert.equal(observation.transaction, identityBefore.id);
      return updated;
    }, { isolationLevel: 'Serializable', timeout: 60000 });
    assert.equal(result.kind, 'updated');
    assert.deepEqual(observations.map((entry) => [entry.phase, entry.images.length, entry.attributes.length]), [['image', 1, 0], ['attribute', 1, 1], ['final', 1, 1]]);
    for (const observation of observations) assert.deepEqual(observation.images, [{ id: imageId, productId: item.id, publicId: baseline.approvedMedia.publicId }]);
    for (const observation of observations.slice(1)) assert.deepEqual(observation.attributes, [{ id: associationId, productId: item.id, attributeDefinitionId: definitionId, attributeValueId: valueId }]);
    const persisted = await db.product.findUniqueOrThrow({ where: { id: item.id }, include: { images: true, attributes: true, useCaseTags: true } });
    assert.equal(persisted.images.length, 1); assert.equal(persisted.attributes.length, 1); assert.deepEqual(persisted.extraSpecs, baseline.product.extraSpecs); assert.deepEqual(persisted.useCaseTags.map((tag) => tag.id), [baseline.tags[0].id]);
    assert.equal(persisted.priceUsdCents, baseline.product.priceUsdCents); assert.equal(persisted.stockStatus, baseline.product.stockStatus);
    console.log(JSON.stringify({ productId: item.id, expected: { images: 1, attributes: 1, imageId, associationId, definitionId, valueId }, observed: observations.map(({ phase, images, attributes }) => ({ phase, images: images.length, attributes: attributes.length })), sameTransaction: true }));
  } finally { await db.$disconnect(); }
});
