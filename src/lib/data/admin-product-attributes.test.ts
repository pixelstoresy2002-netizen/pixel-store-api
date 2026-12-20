import assert from 'node:assert/strict';
import test from 'node:test';

import { adminProductUpdateSchema } from '../admin-product-contract.ts';
import {
  updateAdminProductMetadataCore,
  type AdminProductTransactionClient,
  type AdminProductTransactionRunner,
} from './admin-product-mutation-core.ts';

const id = '550e8400-e29b-41d4-a716-446655440000';
const attributeId = '550e8400-e29b-41d4-a716-446655440010';
const definitionId = '550e8400-e29b-41d4-a716-446655440011';
const valueId = '550e8400-e29b-41d4-a716-446655440012';
const updatedAt = new Date('2026-12-14T12:00:00.000Z');

const record = (overrides = {}) => ({
  id, sku: 'PXL-1', slug: 'pixel-1', nameAr: 'منتج', nameEn: 'Product', descriptionAr: 'وصف', descriptionEn: 'Description',
  condition: 'NEW' as const, isActive: false, stockStatus: 'IN_STOCK' as const, priceUsdCents: 1_000,
  variantAxisName: null, isBestSeller: false, isNewArrival: false, isFeatured: false, sortOrder: 0,
  createdAt: updatedAt, updatedAt, category: { id, slug: 'laptops', nameAr: 'حاسبات', nameEn: 'Laptops' }, brand: { id, slug: 'pixel', name: 'Pixel' },
  images: [], variants: [], attributes: [{ id: attributeId, sortOrder: 0, createdAt: updatedAt, updatedAt, attributeDefinition: { id: definitionId, normalizedName: 'connectivity', nameAr: 'الاتصال', nameEn: 'Connectivity' }, attributeValue: { id: valueId, normalizedValue: 'wireless', valueAr: 'لاسلكي', valueEn: 'Wireless' } }], ...overrides,
});
const runner = (tx: AdminProductTransactionClient): AdminProductTransactionRunner => ({ transaction: async (callback) => callback(tx) });

test('attribute configuration rejects normalized duplicate names and oversized values', () => {
  const base = { id, expectedUpdatedAt: updatedAt.toISOString(), attributeConfiguration: { items: [
    { nameAr: 'الاتصال', valueAr: 'لاسلكي', sortOrder: 0 },
    { nameAr: ' الاتصال ', valueAr: 'سلكي', sortOrder: 1 },
  ] } };
  assert.equal(adminProductUpdateSchema.safeParse(base).success, false);
  assert.equal(adminProductUpdateSchema.safeParse({ id, expectedUpdatedAt: updatedAt.toISOString(), attributeConfiguration: { items: [{ nameAr: 'م'.repeat(81), valueAr: 'x', sortOrder: 0 }] } }).success, false);
});

test('attribute PATCH replaces only product associations atomically and retains shared definitions', async () => {
  const calls: string[] = [];
  let reads = 0;
  const input = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), attributeConfiguration: { items: [
    { id: attributeId, nameAr: 'الاتصال', nameEn: 'Connectivity', valueAr: 'لاسلكي', valueEn: 'Wireless', sortOrder: 1 },
    { nameAr: 'الواجهة', valueAr: 'USB 3.2', sortOrder: 0 },
  ] } });
  const result = await updateAdminProductMetadataCore(input, runner({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    attributeDefinition: { findUnique: async (args) => { const normalized = (args as { where: { normalizedName: string } }).where.normalizedName; return normalized === 'connectivity' ? { id: definitionId } : null; }, create: async () => ({ id: 'new-definition' }) },
    attributeValue: { findUnique: async () => null, create: async () => ({ id: 'new-value' }) },
    productAttribute: { findMany: async () => [{ id: attributeId, productId: id, attributeDefinitionId: definitionId, attributeValueId: valueId, sortOrder: 0 }], deleteMany: async () => { calls.push('delete'); return { count: 0 }; }, update: async () => { calls.push('update'); return { id: attributeId, productId: id, attributeDefinitionId: definitionId, attributeValueId: 'new-value', sortOrder: 1 }; }, create: async () => { calls.push('create'); return { id: 'new-attribute', productId: id, attributeDefinitionId: 'new-definition', attributeValueId: 'new-value', sortOrder: 0 }; } },
    product: { create: async () => record(), findUnique: async () => reads++ === 0 ? { id, updatedAt, isActive: false, stockStatus: 'IN_STOCK', variantAxisName: null } : record({ attributes: [] }), updateMany: async () => { calls.push('product'); return { count: 1 }; } },
  }));
  assert.equal(result.kind, 'updated');
  assert.deepEqual(calls, ['product', 'delete', 'update', 'create']);
});

test('attribute PATCH rejects stale and foreign association ids before writes', async () => {
  const input = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), attributeConfiguration: { items: [{ id: attributeId, nameAr: 'الاتصال', valueAr: 'لاسلكي', sortOrder: 0 }] } });
  const tx = (current: { id: string; updatedAt: Date; isActive: boolean; stockStatus: 'IN_STOCK'; variantAxisName: null }, associations: Array<{ id: string; productId: string; attributeDefinitionId: string; attributeValueId: string; sortOrder: number }>) => ({
    category: { findUnique: async () => ({ id, isActive: true }) }, brand: { findUnique: async () => ({ id, isActive: true }) },
    attributeDefinition: { findUnique: async () => ({ id: definitionId }), create: async () => ({ id: definitionId }) }, attributeValue: { findUnique: async () => ({ id: valueId }), create: async () => ({ id: valueId }) },
    productAttribute: { findMany: async () => associations, deleteMany: async () => { throw new Error('must not delete'); }, create: async () => { throw new Error('must not create'); }, update: async () => { throw new Error('must not update'); } },
    product: { create: async () => record(), findUnique: async () => current, updateMany: async () => { throw new Error('must not update'); } },
  });
  assert.deepEqual(await updateAdminProductMetadataCore(input, runner(tx({ id, updatedAt: new Date('2026-01-01T00:00:00.000Z'), isActive: false, stockStatus: 'IN_STOCK', variantAxisName: null }, []))), { kind: 'conflict' });
  assert.deepEqual(await updateAdminProductMetadataCore(input, runner(tx({ id, updatedAt, isActive: false, stockStatus: 'IN_STOCK', variantAxisName: null }, []))), { kind: 'invalid-attribute' });
});
