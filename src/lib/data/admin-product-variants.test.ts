import assert from 'node:assert/strict';
import test from 'node:test';

import { adminProductUpdateSchema } from '../admin-product-contract.ts';
import {
  updateAdminProductMetadataCore,
  type AdminProductTransactionClient,
  type AdminProductTransactionRunner,
} from './admin-product-mutation-core.ts';

const id = '550e8400-e29b-41d4-a716-446655440000';
const imageId = '550e8400-e29b-41d4-a716-446655440001';
const updatedAt = new Date('2026-12-14T10:00:00.000Z');
const variantId = '550e8400-e29b-41d4-a716-446655440002';

const storedVariant = (overrides = {}) => ({ id: variantId, productId: id, value: '64 GB', normalizedValue: '64 gb', priceUsdCents: 800, stockStatus: 'IN_STOCK' as const, imageId: null, sortOrder: 0, isActive: true, ...overrides });
const record = (overrides = {}) => ({
  id, sku: 'PXL-1', slug: 'pixel-1', nameAr: 'منتج', nameEn: 'Product', descriptionAr: 'وصف', descriptionEn: 'Description',
  condition: 'NEW' as const, isActive: false, stockStatus: 'IN_STOCK' as const, priceUsdCents: 1_000,
  variantAxisName: 'Capacity', isBestSeller: false, isNewArrival: false, isFeatured: false, sortOrder: 0,
  createdAt: updatedAt, updatedAt, category: { id, slug: 'laptops', nameAr: 'حاسبات', nameEn: 'Laptops' },
  brand: { id, slug: 'pixel', name: 'Pixel' }, images: [{ id: imageId, url: 'https://images.example/product', altAr: null, altEn: null, sortOrder: 0 }],
  variants: [{ ...storedVariant(), createdAt: updatedAt, updatedAt, image: null }], ...overrides,
});
const runner = (tx: AdminProductTransactionClient): AdminProductTransactionRunner => ({ transaction: async (callback) => callback(tx) });

test('variant configuration validates normalized duplicate values before persistence', () => {
  const parsed = adminProductUpdateSchema.safeParse({
    id, expectedUpdatedAt: updatedAt.toISOString(), variantConfiguration: {
      enabled: true, axisName: 'Capacity', variants: [
        { value: '64 GB', priceUsdCents: 800, stockStatus: 'IN_STOCK', sortOrder: 0, isActive: true },
        { value: ' 64   gb ', priceUsdCents: 1_000, stockStatus: 'IN_STOCK', sortOrder: 1, isActive: true },
      ],
    },
  });
  assert.equal(parsed.success, false);
});

test('variant PATCH updates existing stable IDs, writes new values atomically, and derives availability', async () => {
  const created: unknown[] = [];
  const updated: unknown[] = [];
  const productUpdates: unknown[] = [];
  let reads = 0;
  const result = await updateAdminProductMetadataCore(adminProductUpdateSchema.parse({
    id, expectedUpdatedAt: updatedAt.toISOString(), variantConfiguration: {
      enabled: true, axisName: 'Capacity', variants: [
        { id: variantId, value: '64 GB', priceUsdCents: 800, stockStatus: 'OUT_OF_STOCK', sortOrder: 1, isActive: true },
        { value: '128 GB', priceUsdCents: 1_200, stockStatus: 'IN_STOCK', imageId, sortOrder: 0, isActive: true },
      ],
    },
  }), runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    offer: { count: async () => 0 }, productImage: { findUnique: async () => ({ id: imageId, productId: id }) },
    productVariant: { findMany: async () => [storedVariant()], create: async (args) => { created.push(args); return storedVariant({ id: 'new-id' }); }, update: async (args) => { updated.push(args); return storedVariant(); } },
    product: {
      create: async () => record(),
      findUnique: async () => reads++ === 0 ? { id, updatedAt, isActive: false, stockStatus: 'IN_STOCK', variantAxisName: null } : record({ variants: [
        { ...storedVariant({ id: 'new-id', value: '128 GB', normalizedValue: '128 gb', priceUsdCents: 1_200, imageId, sortOrder: 0 }), createdAt: updatedAt, updatedAt, image: { id: imageId, url: 'https://images.example/product' } },
        { ...storedVariant({ stockStatus: 'OUT_OF_STOCK', sortOrder: 1 }), createdAt: updatedAt, updatedAt, image: null },
      ] }),
      updateMany: async (args) => { productUpdates.push(args); return { count: 1 }; },
    },
  }));
  assert.equal(result.kind, 'updated');
  assert.equal(updated.length, 1);
  assert.equal(created.length, 1);
  const updateData = (productUpdates[0] as { data: { stockStatus: string; variantAxisName: string; updatedAt: Date } }).data;
  assert.equal(updateData.variantAxisName, 'Capacity');
  assert.equal(updateData.stockStatus, 'IN_STOCK');
  assert.ok(updateData.updatedAt instanceof Date);
  assert.equal(result.kind === 'updated' && result.item.variants.items[0]?.id, 'new-id');
});

test('variant writes fail closed for public products, enabled offers, stale versions, and foreign images', async () => {
  const input = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), variantConfiguration: { enabled: true, axisName: 'Capacity', variants: [{ value: '32 GB', priceUsdCents: 500, stockStatus: 'IN_STOCK', sortOrder: 0, isActive: true }] } });
  const tx = (current: { id: string; updatedAt: Date; isActive: boolean; stockStatus: 'IN_STOCK' | 'OUT_OF_STOCK' | 'ON_REQUEST'; variantAxisName: string | null }, options: { offers?: number; image?: { id: string; productId: string } | null } = {}) => ({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    offer: { count: async () => options.offers ?? 0 }, productImage: { findUnique: async () => options.image ?? null },
    productVariant: { findMany: async () => [], create: async () => storedVariant(), update: async () => storedVariant() },
    product: { create: async () => record(), findUnique: async () => current, updateMany: async () => ({ count: 1 }) },
  });
  assert.deepEqual(await updateAdminProductMetadataCore(input, runner(tx({ id, updatedAt, isActive: true, stockStatus: 'IN_STOCK', variantAxisName: null }))), { kind: 'variant-public-release-required' });
  assert.deepEqual(await updateAdminProductMetadataCore(input, runner(tx({ id, updatedAt, isActive: false, stockStatus: 'IN_STOCK', variantAxisName: null }, { offers: 1 }))), { kind: 'variant-offer-conflict' });
  assert.deepEqual(await updateAdminProductMetadataCore(input, runner(tx({ id, updatedAt: new Date('2026-01-01T00:00:00.000Z'), isActive: false, stockStatus: 'IN_STOCK', variantAxisName: null }))), { kind: 'conflict' });

  const foreignImageInput = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), variantConfiguration: { enabled: true, axisName: 'Capacity', variants: [{ value: '32 GB', priceUsdCents: 500, stockStatus: 'IN_STOCK', imageId, sortOrder: 0, isActive: true }] } });
  assert.deepEqual(await updateAdminProductMetadataCore(foreignImageInput, runner(tx({ id, updatedAt, isActive: false, stockStatus: 'IN_STOCK', variantAxisName: null }, { image: { id: imageId, productId: 'other-product' } }))), { kind: 'invalid-image' });
});

test('a configured variant product cannot be published through a separate visibility PATCH', async () => {
  const result = await updateAdminProductMetadataCore(adminProductUpdateSchema.parse({
    id, expectedUpdatedAt: updatedAt.toISOString(), isActive: true,
  }), runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    product: { create: async () => record(), findUnique: async () => ({ id, updatedAt, isActive: false, stockStatus: 'IN_STOCK', variantAxisName: 'Capacity' }), updateMany: async () => { throw new Error('must not publish'); } },
  }));
  assert.deepEqual(result, { kind: 'variant-public-release-required' });
});
