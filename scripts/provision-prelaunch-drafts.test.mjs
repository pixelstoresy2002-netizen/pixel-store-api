import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compileDraftPlan, executeDraftPlan, verifyOptions } from './provision-prelaunch-drafts.mjs';

const manifest = JSON.parse((await readFile(new URL('../data/prelaunch-planned-manifest.json', import.meta.url), 'utf8')).replace(/^\uFEFF/u, ''));
const plan = compileDraftPlan(manifest);
const category = { id: manifest.categories[0].observedId, slug: 'accessories', isActive: true, nameAr: 'ملحقات', nameEn: 'Accessories' };
const redragon = { id: manifest.brands[0].observedId, slug: 'redragon', name: 'Redragon', isActive: true };
const time = new Date('2026-12-24T12:00:00.000Z');

function database() {
  let state = { brands: [redragon], products: [], definitions: [], values: [], associations: [], offers: [] }, writes = [];
  const db = {
    category: { findUnique: async ({ where }) => where.slug === category.slug || where.id === category.id ? category : null },
    brand: {
      findUnique: async ({ where }) => state.brands.find((item) => where.slug ? item.slug === where.slug : where.id ? item.id === where.id : item.normalizedName === where.normalizedName) ?? null,
      create: async ({ data }) => { writes.push('brand'); state.brands.push(data); return data; },
    },
    product: {
      findUnique: async ({ where }) => {
        const item = state.products.find((product) => where.slug ? product.slug === where.slug : where.sku ? product.sku === where.sku : product.id === where.id);
        if (!item) return null;
        return { ...item, category, brand: state.brands.find((brand) => brand.id === item.brandId), images: [], laptopSpecs: null, useCaseTags: [], attributes: state.associations.filter((association) => association.productId === item.id).map((association) => ({ ...association, attributeDefinition: state.definitions.find((definition) => definition.id === association.attributeDefinitionId), attributeValue: state.values.find((value) => value.id === association.attributeValueId) })) };
      },
      create: async ({ data }) => {
        writes.push('product');
        const variants = data.variants?.create.map((variant) => ({ ...variant, imageId: null, image: null, createdAt: time, updatedAt: time })) ?? [];
        const item = { condition: 'NEW', isBestSeller: false, isNewArrival: false, isFeatured: false, sortOrder: 0, nameEn: null, variantAxisName: null, ...data, variants, createdAt: time, updatedAt: time };
        state.products.push(item);
        return db.product.findUnique({ where: { id: item.id } });
      },
      updateMany: async ({ where, data }) => { const item = state.products.find((product) => product.id === where.id && product.updatedAt.getTime() === where.updatedAt.getTime()); if (!item) return { count: 0 }; writes.push('product-update'); Object.assign(item, data); return { count: 1 }; },
      update: async () => { throw new Error('unexpected product tag update'); },
    },
    productVariant: { findMany: async ({ where }) => state.products.flatMap((product) => product.variants.filter((variant) => where.id.in.includes(variant.id))) },
    offer: {
      findUnique: async ({ where }) => state.offers.find((item) => item.id === where.id) ?? null,
      findFirst: async ({ where }) => state.offers.find((item) => item.productId === where.productId && item.isEnabled && item.startsAt < where.startsAt.lt && item.endsAt > where.endsAt.gt && item.id !== where.id?.not) ?? null,
      create: async ({ data }) => { writes.push('offer'); const item = { descriptionAr: null, descriptionEn: null, isExclusive: false, sortOrder: 0, ...data, createdAt: time, updatedAt: time }; state.offers.push(item); return item; },
      updateMany: async () => { throw new Error('unexpected offer update'); },
    },
    attributeDefinition: {
      findUnique: async ({ where }) => state.definitions.find((item) => where.id ? item.id === where.id : item.normalizedName === where.normalizedName) ?? null,
      create: async ({ data }) => { writes.push('definition'); const item = { ...data, createdAt: time, updatedAt: time }; state.definitions.push(item); return item; },
    },
    attributeValue: {
      findUnique: async ({ where }) => state.values.find((item) => where.id ? item.id === where.id : item.attributeDefinitionId === where.attributeDefinitionId_normalizedValue.attributeDefinitionId && item.normalizedValue === where.attributeDefinitionId_normalizedValue.normalizedValue) ?? null,
      create: async ({ data }) => { writes.push('value'); const item = { ...data, createdAt: time, updatedAt: time }; state.values.push(item); return item; },
    },
    productAttribute: {
      findUnique: async ({ where }) => state.associations.find((item) => item.id === where.id) ?? null,
      findMany: async ({ where }) => state.associations.filter((item) => item.productId === where.productId),
      deleteMany: async ({ where }) => { assert.equal(state.associations.filter((item) => item.productId === where.productId).length, 0); return { count: 0 }; },
      create: async ({ data }) => { writes.push('association'); const item = { ...data, createdAt: time, updatedAt: time }; state.associations.push(item); return item; },
      update: async () => { throw new Error('unexpected association update'); },
    },
  };
  return { db, get state() { return state; }, get writes() { return writes; }, rollbackOnFailure: async (fn) => { const previous = structuredClone(state), previousWrites = [...writes]; try { return await fn(db); } catch (error) { state = previous; writes = previousWrites; throw error; } } };
}

test('draft plan is deterministic, validates actual product contracts and discloses omitted operations', () => {
  const another = compileDraftPlan(manifest);
  assert.deepEqual(plan.items.map((item) => item.productId), another.items.map((item) => item.productId));
  assert.deepEqual(plan.items.map((item) => item.source.slug), ['redragon-g712-prelaunch', 'pixel-demo-capacity-prelaunch']);
  assert.equal(plan.items[1].variantIds.length, 3); assert.equal(plan.omitted.plannedOffers, 1);
  const wrong = structuredClone(manifest); wrong.target.branchId = 'wrong'; assert.throws(() => compileDraftPlan(wrong));
});

test('dry-run reads the current records without writing and enumerates draft and attribute identities', async () => {
  const store = database();
  const result = await executeDraftPlan(store.db, plan, 'dry-run');
  assert.equal(store.writes.length, 0); assert.equal(result.operations.filter((item) => item.kind === 'product').length, 2);
  assert.equal(result.operations.filter((item) => item.kind === 'product-attribute').length, 1);
  assert.equal(result.notApplied.plannedOffers, 1);
});

test('apply uses the actual product core, creates only hidden drafts, and safely skips an identical replay', async () => {
  const store = database();
  const result = await store.rollbackOnFailure((tx) => executeDraftPlan(tx, plan, 'apply'));
  assert.equal(result.operations.filter((item) => item.action === 'created-hidden').length, 2);
  assert.equal(store.state.products.length, 2); assert.ok(store.state.products.every((item) => item.isActive === false));
  assert.equal(store.state.products[0].stockStatus, 'ON_REQUEST'); assert.equal(store.state.products[1].variants.length, 3);
  assert.equal(store.state.associations.length, 1);
  const count = store.writes.length;
  const resumed = await store.rollbackOnFailure((tx) => executeDraftPlan(tx, plan, 'apply'));
  assert.equal(store.writes.length, count); assert.equal(resumed.operations.filter((item) => item.action === 'skip-owned-matching-scope').length, 2);
});

test('unrelated slug collisions abort and transaction rolls back prior draft writes', async () => {
  const store = database();
  store.state.products.push({ id: 'unrelated', slug: 'pixel-demo-capacity-prelaunch', variants: [], attributes: [] });
  await assert.rejects(store.rollbackOnFailure((tx) => executeDraftPlan(tx, plan, 'apply')), /different or modified/u);
  assert.equal(store.state.products.length, 1); assert.equal(store.state.brands.length, 1); assert.equal(store.writes.length, 0);
});

test('a deterministic product ID collision is detected in dry-run before any write', async () => {
  const store = database();
  store.state.products.push({ id: plan.items[0].productId, slug: 'unrelated-product', variants: [], attributes: [] });
  await assert.rejects(executeDraftPlan(store.db, plan, 'dry-run'), /identity or SKU/u);
  assert.equal(store.writes.length, 0);
});

test('a failed shared attribute write rolls back the entire draft batch', async () => {
  const store = database();
  store.db.attributeValue.create = async () => { throw new Error('simulated failure'); };
  await assert.rejects(store.rollbackOnFailure((tx) => executeDraftPlan(tx, plan, 'apply')), /simulated failure/u);
  assert.equal(store.state.products.length, 0); assert.equal(store.state.brands.length, 1); assert.equal(store.state.definitions.length, 0); assert.equal(store.writes.length, 0);
});

test('apply requires exact scoped digest, attested target, recent snapshot and maintenance', () => {
  const digest = 'a'.repeat(64), now = Date.parse('2026-12-24T12:00:00Z');
  const options = new Map([['--scope', 'draft-products-only'], ['--approved-sha256', digest], ['--target-confirmed', 'billowing-salad-56258743/br-fancy-glitter-bbmo607e/neondb'], ['--snapshot-id', 'snap-approved'], ['--snapshot-created-at', '2026-12-24T11:50:00Z'], ['--maintenance-confirmed', 'yes']]);
  assert.doesNotThrow(() => verifyOptions(options, digest, now));
  for (const key of options.keys()) { const missing = new Map(options); missing.delete(key); assert.throws(() => verifyOptions(missing, digest, now)); }
  const stale = new Map(options); stale.set('--snapshot-created-at', '2026-12-24T11:00:00Z'); assert.throws(() => verifyOptions(stale, digest, now));
});

function manifestWithOffers() {
  const value = structuredClone(manifest);
  value.offers = [
    ['past', '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'],
    ['current', '2026-12-01T00:00:00Z', '2027-01-31T00:00:00Z'],
    ['future', '2027-02-01T00:00:00Z', '2027-04-01T00:00:00Z'],
  ].map(([key, startsAt, endsAt]) => ({ action: 'create-if-absent', key, productSlug: value.products[0].slug, titleAr: 'عرض تجريبي', titleEn: 'Temporary offer', temporaryPriceUsdCents: 2000, startsAt, endsAt, status: 'temporary', provenance: 'Synthetic test fixture' }));
  return value;
}

test('offer scope requires complete, nonoverlapping offers on simple discounted products', () => {
  assert.throws(() => compileDraftPlan(manifest, 'draft-products-and-offers'), /incomplete/u);
  const valid = manifestWithOffers();
  assert.equal(compileDraftPlan(valid, 'draft-products-and-offers').offers.length, 3);
  const overlap = structuredClone(valid); overlap.offers[1].startsAt = '2026-01-01T12:00:00Z';
  assert.throws(() => compileDraftPlan(overlap, 'draft-products-and-offers'), /Overlapping/u);
  const variant = structuredClone(valid); variant.offers[0].productSlug = variant.products[1].slug;
  assert.throws(() => compileDraftPlan(variant, 'draft-products-and-offers'), /discounted simple/u);
});

test('offer provisioning uses production offer logic for hidden products and is idempotent', async () => {
  const store = database(), offerPlan = compileDraftPlan(manifestWithOffers(), 'draft-products-and-offers');
  const preview = await executeDraftPlan(store.db, offerPlan, 'dry-run');
  assert.equal(store.writes.length, 0); assert.equal(preview.operations.filter((item) => item.kind === 'offer').length, 3);
  await store.rollbackOnFailure((tx) => executeDraftPlan(tx, offerPlan, 'apply'));
  assert.equal(store.state.offers.length, 3); assert.ok(store.state.products.every((item) => !item.isActive));
  const count = store.writes.length;
  const replay = await store.rollbackOnFailure((tx) => executeDraftPlan(tx, offerPlan, 'apply'));
  assert.equal(store.writes.length, count); assert.equal(replay.operations.filter((item) => item.kind === 'offer' && item.action === 'skip-deterministic-id-matching-fields').length, 3);
  store.state.offers[0].descriptionAr = 'Changed';
  await assert.rejects(store.rollbackOnFailure((tx) => executeDraftPlan(tx, offerPlan, 'apply')), /modified record/u);
});

test('an existing conflicting offer aborts and rolls back the entire batch', async () => {
  const store = database(), offerPlan = compileDraftPlan(manifestWithOffers(), 'draft-products-and-offers');
  store.state.offers.push({ id: 'other', productId: offerPlan.items[0].productId, isEnabled: true, startsAt: new Date('2026-01-01T01:00:00Z'), endsAt: new Date('2026-01-01T02:00:00Z') });
  await assert.rejects(store.rollbackOnFailure((tx) => executeDraftPlan(tx, offerPlan, 'apply')), /conflicts/u);
  assert.equal(store.state.products.length, 0); assert.equal(store.state.brands.length, 1); assert.equal(store.state.offers.length, 1); assert.equal(store.writes.length, 0);
});
