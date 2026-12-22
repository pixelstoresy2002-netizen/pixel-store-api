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
  const input = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), attributeConfiguration: { createMissing: true, items: [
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

test('ID-based replacement validates canonical ownership and returns the mapped association without touching variants or extraSpecs', async () => {
  const writes: Array<{ kind: string; args: unknown }> = [];
  let reads = 0;
  const input = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), attributeConfiguration: { items: [{ id: attributeId, definitionId, valueId, sortOrder: 3 }] } });
  const result = await updateAdminProductMetadataCore(input, runner({
    category: { findUnique: async () => null }, brand: { findUnique: async () => null },
    attributeDefinition: { findUnique: async () => ({ id: definitionId }), create: async () => { throw new Error('must not create definition'); } },
    attributeValue: { findUnique: async () => ({ id: valueId, attributeDefinitionId: definitionId }), create: async () => { throw new Error('must not create value'); } },
    productAttribute: {
      findMany: async () => [{ id: attributeId, productId: id, attributeDefinitionId: definitionId, attributeValueId: valueId, sortOrder: 0 }],
      deleteMany: async (args) => { writes.push({ kind: 'delete', args }); return { count: 0 }; },
      update: async (args) => { writes.push({ kind: 'association', args }); return { id: attributeId, productId: id, attributeDefinitionId: definitionId, attributeValueId: valueId, sortOrder: 3 }; },
      create: async () => { throw new Error('must not create'); },
    },
    product: { create: async () => record(), findUnique: async () => reads++ === 0 ? { id, updatedAt, isActive: false, variantAxisName: 'Capacity' } : record(), updateMany: async (args) => { writes.push({ kind: 'product', args }); return { count: 1 }; } },
  }));
  assert.equal(result.kind, 'updated');
  if (result.kind === 'updated') assert.deepEqual(result.item.attributes[0], { id: attributeId, definitionId, valueId, name: { ar: 'الاتصال', en: 'Connectivity' }, value: { ar: 'لاسلكي', en: 'Wireless' }, sortOrder: 0, createdAt: updatedAt.toISOString(), updatedAt: updatedAt.toISOString() });
  const productUpdate = writes.find((write) => write.kind === 'product')!.args as { data: Record<string, unknown>; where: unknown };
  assert.deepEqual(productUpdate.where, { id, updatedAt });
  assert.equal('extraSpecs' in productUpdate.data, false);
  assert.equal('variantAxisName' in productUpdate.data, false);
  assert.deepEqual((writes.find((write) => write.kind === 'association')!.args as { data: unknown }).data, { attributeDefinitionId: definitionId, attributeValueId: valueId, sortOrder: 3 });
});

test('invalid definition or foreign value is rejected before any writes; omission and null are distinct', async () => {
  const input = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), attributeConfiguration: { items: [{ definitionId, valueId, sortOrder: 0 }] } });
  const tx = (definition: boolean, foreign: boolean) => ({
    category: { findUnique: async () => null }, brand: { findUnique: async () => null },
    attributeDefinition: { findUnique: async () => definition ? { id: definitionId } : null, create: async () => { throw new Error('no writes'); } },
    attributeValue: { findUnique: async () => ({ id: valueId, attributeDefinitionId: foreign ? id : definitionId }), create: async () => { throw new Error('no writes'); } },
    productAttribute: { findMany: async () => [], deleteMany: async () => { throw new Error('no writes'); }, update: async () => { throw new Error('no writes'); }, create: async () => { throw new Error('no writes'); } },
    product: { create: async () => record(), findUnique: async () => ({ id, updatedAt }), updateMany: async () => { throw new Error('no writes'); } },
  });
  assert.deepEqual(await updateAdminProductMetadataCore(input, runner(tx(false, false))), { kind: 'invalid-attribute' });
  assert.deepEqual(await updateAdminProductMetadataCore(input, runner(tx(true, true))), { kind: 'invalid-attribute' });
  assert.equal(adminProductUpdateSchema.safeParse({ ...input, attributeConfiguration: null }).success, false);
  assert.equal(adminProductUpdateSchema.safeParse({ ...input, attributeConfiguration: { items: [input.attributeConfiguration!.items[0], input.attributeConfiguration!.items[0]] } }).success, false);
});

test('empty attributes remove all associations; createMissing false rejects missing text', async () => {
  const textInput = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), attributeConfiguration: { createMissing: false, items: [{ nameAr: 'جديد', valueAr: 'قيمة', sortOrder: 0 }] } });
  const deletes: unknown[] = [];
  let reads = 0;
  const tx = {
    category: { findUnique: async () => null }, brand: { findUnique: async () => null },
    attributeDefinition: { findUnique: async () => null, create: async () => { throw new Error('implicit creation'); } },
    attributeValue: { findUnique: async () => null, create: async () => { throw new Error('implicit creation'); } },
    productAttribute: { findMany: async () => [], deleteMany: async (args: unknown) => { deletes.push(args); return { count: 1 }; }, update: async () => { throw new Error('unexpected'); }, create: async () => { throw new Error('unexpected'); } },
    product: { create: async () => record(), findUnique: async () => reads++ === 0 ? { id, updatedAt } : record({ attributes: [] }), updateMany: async () => ({ count: 1 }) },
  };
  assert.deepEqual(await updateAdminProductMetadataCore(textInput, runner(tx)), { kind: 'invalid-attribute' });
  assert.equal(deletes.length, 0);
  reads = 0;
  const cleared = await updateAdminProductMetadataCore(adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), attributeConfiguration: { items: [] } }), runner(tx));
  assert.equal(cleared.kind, 'updated');
  assert.deepEqual(deletes, [{ where: { productId: id } }]);
});

test('omitting attribute configuration does not read or write associations', async () => {
  let reads = 0;
  const result = await updateAdminProductMetadataCore(adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), nameAr: 'اسم جديد' }), runner({
    category: { findUnique: async () => null }, brand: { findUnique: async () => null },
    product: { create: async () => record(), findUnique: async () => reads++ === 0 ? { id, updatedAt } : record(), updateMany: async (args) => {
      assert.deepEqual((args as { data: unknown }).data, { nameAr: 'اسم جديد' });
      return { count: 1 };
    } },
  }));
  assert.equal(result.kind, 'updated');
});

test('mixed text and ID references to the same definition are rejected before writes', async () => {
  const input = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), attributeConfiguration: { items: [
    { definitionId, valueId, sortOrder: 0 }, { nameAr: 'الاتصال', valueAr: 'لاسلكي', sortOrder: 1 },
  ] } });
  const tx = {
    category: { findUnique: async () => null }, brand: { findUnique: async () => null },
    attributeDefinition: { findUnique: async () => ({ id: definitionId }), create: async () => { throw new Error('no writes'); } },
    attributeValue: { findUnique: async () => ({ id: valueId, attributeDefinitionId: definitionId }), create: async () => { throw new Error('no writes'); } },
    productAttribute: { findMany: async () => [], deleteMany: async () => { throw new Error('no writes'); }, create: async () => { throw new Error('no writes'); }, update: async () => { throw new Error('no writes'); } },
    product: { create: async () => record(), findUnique: async () => ({ id, updatedAt }), updateMany: async () => { throw new Error('no writes'); } },
  };
  assert.deepEqual(await updateAdminProductMetadataCore(input, runner(tx)), { kind: 'invalid-attribute' });
});

test('legacy text requests and explicit createMissing true create missing canonical values atomically', async () => {
  for (const createMissing of [undefined, true]) {
    const writes: Array<{ type: string; args: unknown }> = [];
    let reads = 0;
    const input = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), attributeConfiguration: {
      ...(createMissing === undefined ? {} : { createMissing }),
      items: [{ nameAr: '  الاتصال  ', nameEn: 'Connectivity', valueAr: '  لاسلكي  ', valueEn: 'Wireless', sortOrder: 0 }],
    } });
    const result = await updateAdminProductMetadataCore(input, runner({
      category: { findUnique: async () => null }, brand: { findUnique: async () => null },
      attributeDefinition: { findUnique: async () => null, create: async (args) => { writes.push({ type: 'definition', args }); return { id: definitionId }; } },
      attributeValue: { findUnique: async () => null, create: async (args) => { writes.push({ type: 'value', args }); return { id: valueId }; } },
      productAttribute: { findMany: async () => [], deleteMany: async () => ({ count: 0 }), update: async () => { throw new Error('unexpected'); }, create: async (args) => { writes.push({ type: 'association', args }); return { id: attributeId, productId: id, attributeDefinitionId: definitionId, attributeValueId: valueId, sortOrder: 0 }; } },
      product: { create: async () => record(), findUnique: async () => reads++ === 0 ? { id, updatedAt } : record(), updateMany: async () => ({ count: 1 }) },
    }));
    assert.equal(result.kind, 'updated');
    assert.deepEqual(writes.map((write) => write.type), ['definition', 'value', 'association']);
    assert.deepEqual((writes[0].args as { data: unknown }).data, { normalizedName: 'الاتصال', nameAr: 'الاتصال', nameEn: 'Connectivity' });
    assert.deepEqual((writes[1].args as { data: unknown }).data, { attributeDefinitionId: definitionId, normalizedValue: 'لاسلكي', valueAr: 'لاسلكي', valueEn: 'Wireless' });
  }
});

test('a conflicting English definition label cannot create a value under an ambiguous shared definition', async () => {
  const input = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), attributeConfiguration: { items: [{ nameAr: 'الاتصال', nameEn: 'Display', valueAr: 'لاسلكي', sortOrder: 0 }] } });
  const tx = {
    category: { findUnique: async () => null }, brand: { findUnique: async () => null },
    attributeDefinition: { findUnique: async () => ({ id: definitionId, nameEn: 'Connectivity' }), create: async () => { throw new Error('no writes'); } },
    attributeValue: { findUnique: async () => null, create: async () => { throw new Error('no writes'); } },
    productAttribute: { findMany: async () => [], deleteMany: async () => { throw new Error('no writes'); }, create: async () => { throw new Error('no writes'); }, update: async () => { throw new Error('no writes'); } },
    product: { create: async () => record(), findUnique: async () => ({ id, updatedAt }), updateMany: async () => { throw new Error('no writes'); } },
  };
  assert.deepEqual(await updateAdminProductMetadataCore(input, runner(tx)), { kind: 'invalid-attribute' });
});
