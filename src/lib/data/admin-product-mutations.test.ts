import assert from 'node:assert/strict';
import test from 'node:test';

import { adminProductCreateSchema } from '../admin-product-contract.ts';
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

test('creation validates references in its transaction and maps the created DTO', async () => {
  const calls: string[] = [];
  const result = await createAdminProduct({ sku: 'PXL-1', slug: 'pixel-1', nameAr: 'منتج', nameEn: 'Product', priceUsdCents: 12345, categoryId: id, brandId: id }, runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    product: { create: async (args: unknown) => { calls.push((args as { data: { stockStatus: string } }).data.stockStatus); return record(); }, findUnique: async () => null, updateMany: async () => ({ count: 0 }) },
  }));
  assert.equal(result.kind, 'created');
  assert.deepEqual(calls, ['IN_STOCK']);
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
