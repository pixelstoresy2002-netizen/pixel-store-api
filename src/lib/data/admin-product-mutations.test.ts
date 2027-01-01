import assert from 'node:assert/strict';
import test from 'node:test';

import { adminProductCreateSchema, adminProductUpdateSchema } from '../admin-product-contract.ts';
import { createAdminProductCore as createAdminProduct, updateAdminProductMetadataCore as updateAdminProductMetadata, type AdminProductTransactionRunner } from './admin-product-mutation-core.ts';
import type { AdminProductTransactionClient } from './admin-product-mutations.ts';

const id = '550e8400-e29b-41d4-a716-446655440000';
const later = new Date('2026-11-30T10:00:00.000Z');
const record = (overrides = {}) => ({
  id, sku: 'PXL-1', slug: 'pixel-1', nameAr: 'منتج', nameEn: 'Product', descriptionAr: 'وصف', descriptionEn: 'Description', condition: 'NEW' as const,
  isActive: true, stockStatus: 'IN_STOCK' as const, priceUsdCents: 12345, isBestSeller: false,
  isNewArrival: false, isFeatured: false, sortOrder: 0, createdAt: later, updatedAt: later,
  category: { id, slug: 'laptops', nameAr: 'حاسبات', nameEn: 'Laptops' },
  brand: { id, slug: 'pixel', name: 'Pixel' }, images: [], ...overrides,
});

function runner(tx: AdminProductTransactionClient): AdminProductTransactionRunner {
  return { transaction: async (callback) => callback(tx) };
}

test('laptop specification edits are versioned and preserve unrelated product fields', async () => {
  const writes: Array<{ operation: string; args: unknown }> = []; let reads = 0;
  const tx: AdminProductTransactionClient = {
    category: { findUnique: async () => null }, brand: { findUnique: async () => null },
    product: { create: async () => record(), findUnique: async () => reads++ % 2 === 0 ? { id, updatedAt: later } : record({ laptopSpecs: { processor: 'CPU', memory: null, storage: null, display: null } }), updateMany: async (args) => { writes.push({ operation: 'product', args }); return { count: 1 }; } },
    laptopSpecs: { upsert: async (args) => { writes.push({ operation: 'upsert', args }); }, deleteMany: async (args) => { writes.push({ operation: 'delete', args }); return { count: 1 }; } },
  };
  const base = { id, expectedUpdatedAt: later.toISOString() };
  const input = adminProductUpdateSchema.parse({ ...base, laptopSpecs: { processor: ' CPU ' } });
  const result = await updateAdminProductMetadata(input, runner(tx));
  assert.equal(result.kind, 'updated');
  assert.equal(result.kind === 'updated' && result.item.laptopSpecs?.processor, 'CPU');
  assert.deepEqual(writes[1], { operation: 'upsert', args: { where: { productId: id }, create: { productId: id, processor: 'CPU' }, update: { processor: 'CPU' } } });
  assert.deepEqual(Object.keys((writes[0].args as { data: object }).data), ['updatedAt']);
  writes.length = 0;
  assert.equal((await updateAdminProductMetadata({ ...base, laptopSpecs: null }, runner(tx))).kind, 'updated');
  assert.deepEqual(writes[1], { operation: 'delete', args: { where: { productId: id } } });
  writes.length = 0;
  assert.equal((await updateAdminProductMetadata({ ...base, nameAr: 'تحديث' }, runner(tx))).kind, 'updated');
  assert.equal(writes.length, 1);
  assert.equal(adminProductUpdateSchema.safeParse({ ...base, laptopSpecs: {} }).success, false);
});

test('creation validates references in its transaction and maps the created DTO', async () => {
  const calls: string[] = [];
  const result = await createAdminProduct({ sku: 'PXL-1', slug: 'pixel-1', nameAr: 'منتج', nameEn: 'Product', priceUsdCents: 12345, categoryId: id, brandId: id }, runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    product: { create: async (args: unknown) => { calls.push((args as { data: { stockStatus: string } }).data.stockStatus); return record(); }, findUnique: async () => null, updateMany: async () => ({ count: 0 }) },
  }));
  assert.equal(result.kind, 'created');
  assert.deepEqual(calls, ['IN_STOCK']);
});

test('creation generates a slug from SKU and rejects a variant image outside the initial gallery before writing', async () => {
  let writes = 0; let slug = '';
  const tx: AdminProductTransactionClient = {
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    product: { create: async (args: unknown) => { writes++; slug = (args as { data: { slug: string } }).data.slug; return record(); }, findUnique: async () => null, updateMany: async () => ({ count: 0 }) },
  };
  const base = { nameAr: 'منتج', priceUsdCents: 1, categoryId: id, brandId: id };
  assert.equal((await createAdminProduct(adminProductCreateSchema.parse(base), runner(tx), () => 'PXL-A_B')).kind, 'created');
  assert.equal(slug, 'product-pxl-a-b');
  const invalid = adminProductCreateSchema.parse({ ...base, variantConfiguration: { enabled: true, axisName: 'Size', variants: [{ value: 'S', priceUsdCents: 1, stockStatus: 'IN_STOCK', sortOrder: 0, isActive: true, imageMediaId: id }] } });
  assert.equal((await createAdminProduct(invalid, runner(tx), () => 'PXL-2')).kind, 'invalid-image');
  assert.equal(writes, 1);
});

test('creation generates an internal SKU, retries a generated collision, and preserves supplied SKU compatibility', async () => {
  const generated = ['PXL-GENERATED-A', 'PXL-GENERATED-B'];
  const attemptedSkus: string[] = [];
  let creates = 0;
  const result = await createAdminProduct(adminProductCreateSchema.parse({
    slug: 'arabic-first-product', nameAr: 'منتج عربي', nameEn: '', descriptionEn: '', priceUsdCents: 12345, categoryId: id, brandId: id,
  }), runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    product: {
      create: async (args: unknown) => {
        const data = (args as { data: { sku: string; descriptionAr: string; descriptionEn: string | null } }).data;
        attemptedSkus.push(data.sku);
        assert.equal(data.descriptionAr, 'منتج عربي');
        assert.equal(data.descriptionEn, null);
        if (creates++ === 0) throw { code: 'P2002' };
        return record({ sku: data.sku, nameAr: 'منتج عربي', nameEn: null, descriptionAr: 'منتج عربي', descriptionEn: null });
      },
      findUnique: async () => null,
      updateMany: async () => ({ count: 0 }),
    },
  }), () => generated.shift() ?? 'PXL-UNEXPECTED');
  assert.equal(result.kind, 'created');
  assert.deepEqual(attemptedSkus, ['PXL-GENERATED-A', 'PXL-GENERATED-B']);
  assert.equal(result.kind === 'created' && result.item.sku, 'PXL-GENERATED-B');
  assert.equal(result.kind === 'created' && result.item.name.en, 'منتج عربي');

  const explicitSkus: string[] = [];
  const explicitDescriptions: Array<string | null> = [];
  const explicit = await createAdminProduct({
    sku: 'MERCHANT-SKU', slug: 'explicit-sku', nameAr: 'منتج', priceUsdCents: 1, categoryId: id, brandId: id,
  }, runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    product: { create: async (args: unknown) => { const data = (args as { data: { sku: string; descriptionEn: string | null } }).data; explicitSkus.push(data.sku); explicitDescriptions.push(data.descriptionEn); return record({ sku: 'MERCHANT-SKU', nameEn: null, descriptionEn: null }); }, findUnique: async () => null, updateMany: async () => ({ count: 0 }) },
  }), () => { throw new Error('must not generate when SKU was supplied'); });
  assert.equal(explicit.kind, 'created');
  assert.deepEqual(explicitSkus, ['MERCHANT-SKU']);
  assert.deepEqual(explicitDescriptions, [null]);
});

test('creation returns reference and duplicate conflicts without unrelated writes', async () => {
  const missing = await createAdminProduct({ sku: 'P', slug: 'p', nameAr: 'أ', nameEn: 'P', priceUsdCents: 0, categoryId: id, brandId: id }, runner({
    category: { findUnique: async () => null }, brand: { findUnique: async () => ({ id, isActive: true }) }, product: { create: async () => { throw new Error('must not create'); }, findUnique: async () => null, updateMany: async () => ({ count: 0 }) },
  }));
  assert.deepEqual(missing, { kind: 'invalid-category' });
  const inactiveCategory = await createAdminProduct({ sku: 'P', slug: 'p', nameAr: 'أ', priceUsdCents: 0, categoryId: id, brandId: id }, runner({
    category: { findUnique: async () => ({ id, isActive: false }) }, brand: { findUnique: async () => ({ id, isActive: true }) }, product: { create: async () => { throw new Error('must not create'); }, findUnique: async () => null, updateMany: async () => ({ count: 0 }) },
  }));
  assert.deepEqual(inactiveCategory, { kind: 'invalid-category' });
  const inactiveBrand = await createAdminProduct({ sku: 'P', slug: 'p', nameAr: 'أ', priceUsdCents: 0, categoryId: id, brandId: id }, runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: false }) }, product: { create: async () => { throw new Error('must not create'); }, findUnique: async () => null, updateMany: async () => ({ count: 0 }) },
  }));
  assert.deepEqual(inactiveBrand, { kind: 'invalid-brand' });
  const conflict = await createAdminProduct({ sku: 'P', slug: 'p', nameAr: 'أ', nameEn: 'P', priceUsdCents: 0, categoryId: id, brandId: id }, runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) }, product: { create: async () => { throw { code: 'P2002' }; }, findUnique: async () => null, updateMany: async () => ({ count: 0 }) },
  }));
  assert.deepEqual(conflict, { kind: 'conflict' });
});

test('PATCH condition, visibility, category and brand uses conditional update and preserves unrelated values', async () => {
  const updateCalls: Array<{ where: unknown; data: Record<string, unknown> }> = [];
  let productRead = 0;
  const result = await updateAdminProductMetadata({ id, expectedUpdatedAt: later.toISOString(), condition: 'USED', stockStatus: 'OUT_OF_STOCK', isActive: false, categoryId: id, brandId: id }, runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    product: {
      findUnique: async () => productRead++ === 0 ? { id, updatedAt: later } : record({ condition: 'USED', stockStatus: 'OUT_OF_STOCK', isActive: false }),
      updateMany: async (args: unknown) => { updateCalls.push(args as { where: unknown; data: Record<string, unknown> }); return { count: 1 }; }, create: async () => record(),
    },
  }));
  assert.equal(result.kind, 'updated');
  assert.deepEqual(updateCalls[0].where, { id, updatedAt: later });
  assert.equal(updateCalls[0].data.priceUsdCents, undefined);
  assert.equal(updateCalls[0].data.sku, undefined);
  assert.equal(updateCalls[0].data.nameEn, undefined);
  assert.equal(updateCalls[0].data.descriptionEn, undefined);
  assert.equal(updateCalls[0].data.categoryId, id);
  assert.equal(result.kind === 'updated' && result.item.condition, 'USED');
});

test('PATCH omission preserves English content while explicit empty input clears it', async () => {
  const updates: Array<Record<string, unknown>> = [];
  const input = { id, expectedUpdatedAt: later.toISOString(), nameEn: null, descriptionEn: null };
  const result = await updateAdminProductMetadata(input, runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    product: { create: async () => record(), findUnique: async () => record(), updateMany: async (args: unknown) => { updates.push((args as { data: Record<string, unknown> }).data); return { count: 1 }; } },
  }));
  assert.equal(result.kind, 'updated');
  assert.deepEqual(updates[0], { nameEn: null, descriptionEn: null });
});

test('PATCH returns not found, stale and inactive reference results before mutation', async () => {
  const base = { category: { findUnique: async () => ({ id, isActive: false }) }, brand: { findUnique: async () => ({ id, isActive: true }) }, product: { create: async () => record(), findUnique: async () => null, updateMany: async () => ({ count: 1 }) } };
  assert.deepEqual(await updateAdminProductMetadata({ id, expectedUpdatedAt: later.toISOString(), nameEn: 'x' }, runner(base)), { kind: 'not-found' });
  const stale = { ...base, product: { ...base.product, findUnique: async () => ({ id, updatedAt: new Date('2026-01-01T00:00:00.000Z') }) } };
  assert.deepEqual(await updateAdminProductMetadata({ id, expectedUpdatedAt: later.toISOString(), nameEn: 'x' }, runner(stale)), { kind: 'conflict' });
  const inactive = { ...base, product: { ...base.product, findUnique: async () => ({ id, updatedAt: later }) } };
  assert.deepEqual(await updateAdminProductMetadata({ id, expectedUpdatedAt: later.toISOString(), categoryId: id }, runner(inactive)), { kind: 'invalid-category' });
});

test('PATCH treats a zero-row conditional update as conflict and propagates transaction failures', async () => {
  const tx = {
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    product: { create: async () => record(), findUnique: async () => ({ id, updatedAt: later }), updateMany: async () => ({ count: 0 }) },
  };
  assert.deepEqual(await updateAdminProductMetadata({ id, expectedUpdatedAt: later.toISOString(), nameEn: 'x' }, runner(tx)), { kind: 'conflict' });
  await assert.rejects(
    createAdminProduct({ sku: 'P', slug: 'p', nameAr: 'أ', nameEn: 'P', priceUsdCents: 0, categoryId: id, brandId: id }, {
      transaction: async () => { throw new Error('transaction failed'); },
    }),
    /transaction failed/,
  );
});

test('product writes surface serializable transaction conflicts without retrying blindly', async () => {
  const conflicting: AdminProductTransactionRunner = { transaction: async () => { throw { code: 'P2034' }; } };
  assert.deepEqual(await createAdminProduct({ sku: 'P', slug: 'p', nameAr: 'أ', priceUsdCents: 0, categoryId: id, brandId: id }, conflicting), { kind: 'conflict' });
  assert.deepEqual(await updateAdminProductMetadata({ id, expectedUpdatedAt: later.toISOString(), nameAr: 'أ' }, conflicting), { kind: 'conflict' });
});

test('price and merchandising edits reject enabled offers at or above the new price before writes', async () => {
  let writes = 0;
  const offerQueries: unknown[] = [];
  const tx = {
    category: { findUnique: async () => null }, brand: { findUnique: async () => null },
    offer: { count: async (args: unknown) => { offerQueries.push(args); return 1; } },
    product: { create: async () => record(), findUnique: async () => ({ id, updatedAt: later }), updateMany: async () => { writes++; return { count: 1 }; } },
  };
  const result = await updateAdminProductMetadata({ id, expectedUpdatedAt: later.toISOString(), priceUsdCents: 1000, isFeatured: true }, runner(tx));
  assert.deepEqual(result, { kind: 'product-offer-price-conflict' });
  assert.deepEqual(offerQueries[0], { where: { productId: id, isEnabled: true, priceUsdCents: { gte: 1000 } } });
  assert.equal(writes, 0);
  const allowedWrites: unknown[] = [];
  let reads = 0;
  const allowed = await updateAdminProductMetadata({ id, expectedUpdatedAt: later.toISOString(), priceUsdCents: 2000, isFeatured: true }, runner({
    ...tx, offer: { count: async () => 0 }, product: { ...tx.product, findUnique: async () => reads++ === 0 ? { id, updatedAt: later } : record({ priceUsdCents: 2000, isFeatured: true }), updateMany: async (args) => { allowedWrites.push(args); return { count: 1 }; } },
  }));
  assert.equal(allowed.kind, 'updated');
  assert.deepEqual((allowedWrites[0] as { data: unknown }).data, { priceUsdCents: 2000, isFeatured: true });
});

test('publishing a product rejects an inactive category or brand before writes', async () => {
  const input = { id, expectedUpdatedAt: later.toISOString(), isActive: true };
  const tx = (categoryActive: boolean, brandActive: boolean) => ({
    category: { findUnique: async () => ({ id, isActive: categoryActive }) }, brand: { findUnique: async () => ({ id, isActive: brandActive }) },
    product: { create: async () => record(), findUnique: async () => ({ id, updatedAt: later, categoryId: id, brandId: id, isActive: false }), updateMany: async () => { throw new Error('must not publish'); } },
  });
  assert.deepEqual(await updateAdminProductMetadata(input, runner(tx(false, true))), { kind: 'invalid-category' });
  assert.deepEqual(await updateAdminProductMetadata(input, runner(tx(true, false))), { kind: 'invalid-brand' });
});

test('use-case tag replacement validates active IDs and preserves omission semantics', async () => {
  const writes: unknown[] = [];
  let reads = 0;
  const tx = {
    category: { findUnique: async () => null }, brand: { findUnique: async () => null },
    useCaseTag: { findMany: async () => [] as Array<{ id: string }> },
    product: { create: async () => record(), findUnique: async () => reads++ === 0 ? { id, updatedAt: later } : record({ useCaseTags: [] }), updateMany: async () => ({ count: 1 }), update: async (args: unknown) => { writes.push(args); } },
  };
  const bad = await updateAdminProductMetadata({ id, expectedUpdatedAt: later.toISOString(), useCaseTagIds: [id] }, runner(tx));
  assert.deepEqual(bad, { kind: 'invalid-tag' }); assert.equal(writes.length, 0);
  reads = 0;
  const cleared = await updateAdminProductMetadata({ id, expectedUpdatedAt: later.toISOString(), useCaseTagIds: [] }, runner(tx));
  assert.equal(cleared.kind, 'updated');
  assert.deepEqual(writes[0], { where: { id }, data: { useCaseTags: { set: [] } } });
  reads = 0;
  const valid = await updateAdminProductMetadata({ id, expectedUpdatedAt: later.toISOString(), useCaseTagIds: [id] }, runner({ ...tx, useCaseTag: { findMany: async () => [{ id }] } }));
  assert.equal(valid.kind, 'updated');
  assert.deepEqual(writes[1], { where: { id }, data: { useCaseTags: { set: [{ id }] } } });
});

const draftInput = {
  slug: 'draft-family', nameAr: 'منتج', priceUsdCents: 1000, categoryId: id, brandId: id,
  variantConfiguration: { enabled: true, axisName: 'Capacity', variants: [
    { value: ' 64   GB ', priceUsdCents: 800, stockStatus: 'ON_REQUEST', sortOrder: 0, isActive: true },
    { value: '128 GB', priceUsdCents: 1200, stockStatus: 'OUT_OF_STOCK', sortOrder: 1, isActive: true },
  ] },
};

test('variant creation writes a hidden product and its values together and maps the resulting DTO', async () => {
  const writes: unknown[] = [];
  const result = await createAdminProduct(adminProductCreateSchema.parse(draftInput), runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    product: { create: async (args) => {
      writes.push(args);
      return record({ isActive: false, stockStatus: 'ON_REQUEST', variantAxisName: 'Capacity', variants: [
        { id, value: '64 GB', priceUsdCents: 800, stockStatus: 'ON_REQUEST', imageId: null, image: null, sortOrder: 0, isActive: true, createdAt: later, updatedAt: later },
      ] });
    }, findUnique: async () => null, updateMany: async () => { throw new Error('no follow-up write'); } },
  }));
  assert.equal(writes.length, 1);
  const data = (writes[0] as { data: { isActive: boolean; stockStatus: string; variantAxisName: string; variantConfiguration?: unknown; variants: { create: Array<{ value: string; normalizedValue: string }> } } }).data;
  assert.equal(data.isActive, false);
  assert.equal(data.stockStatus, 'ON_REQUEST');
  assert.equal(data.variantAxisName, 'Capacity');
  assert.equal(data.variantConfiguration, undefined);
  assert.equal(data.variants.create.length, 2);
  assert.equal(data.variants.create[0].value, '64 GB');
  assert.equal(data.variants.create[0].normalizedValue, '64 gb');
  assert.equal(result.kind, 'created');
  if (result.kind === 'created') {
    assert.equal(result.item.isActive, false);
    assert.equal(result.item.variants.representative?.priceUsdCents, 800);
  }
});

test('initial variants reject invalid and foreign references before any persistence', () => {
  const first = draftInput.variantConfiguration.variants[0];
  for (const variants of [
    [first, { ...first, value: '64 gb' }],
    [{ ...first, id }], [{ ...first, imageId: id }], [{ ...first, imageId: null }],
    [{ ...first, isActive: false }], [{ ...first, priceUsdCents: -1 }],
    [{ ...first, stockStatus: 'UNKNOWN' }],
  ]) {
    assert.equal(adminProductCreateSchema.safeParse({ ...draftInput, variantConfiguration: { ...draftInput.variantConfiguration, variants } }).success, false);
  }
  assert.equal(adminProductCreateSchema.safeParse({ ...draftInput, variantConfiguration: { enabled: false } }).success, false);
  assert.equal(adminProductCreateSchema.safeParse({ ...draftInput, isActive: true }).success, false);
});

test('a failed nested variant create propagates without a second product write', async () => {
  let writes = 0;
  await assert.rejects(createAdminProduct(adminProductCreateSchema.parse({ ...draftInput, sku: 'EXPLICIT' }), runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    product: { create: async () => { writes++; throw new Error('nested create failed'); }, findUnique: async () => null, updateMany: async () => ({ count: 0 }) },
  })), /nested create failed/);
  assert.equal(writes, 1);
});
