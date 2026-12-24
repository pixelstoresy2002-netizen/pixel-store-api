import assert from 'node:assert/strict';
import test from 'node:test';

import { adminApiAuthorizationStatus } from './admin-api-authorization.ts';
import { adminProductCreateSchema, adminProductUpdateSchema } from './admin-product-contract.ts';

const id = '550e8400-e29b-41d4-a716-446655440000';

test('product POST accepts Arabic-first input and normalizes optional SKU and English content', () => {
  const parsed = adminProductCreateSchema.parse({
    sku: '', slug: 'pixel-001', nameAr: 'منتج', nameEn: '', descriptionEn: '',
    priceUsdCents: 12_345, categoryId: id, brandId: id,
  });
  assert.equal(parsed.priceUsdCents, 12345);
  assert.equal(parsed.sku, undefined);
  assert.equal(parsed.nameEn, null);
  assert.equal(parsed.descriptionEn, null);
  assert.equal(adminProductCreateSchema.parse({ ...parsed, sku: 'PXL-001', nameEn: 'Product' }).sku, 'PXL-001');
  assert.equal(adminProductCreateSchema.safeParse({ ...parsed, isActive: true }).success, false);
  assert.equal(adminProductCreateSchema.safeParse({ ...parsed, priceUsdCents: -1 }).success, false);
  assert.equal(adminProductCreateSchema.safeParse({ ...parsed, categoryId: 'invalid' }).success, false);
});

test('product PATCH validates a non-empty partial metadata update and USD-cent prices', () => {
  const parsed = adminProductUpdateSchema.parse({
    id, expectedUpdatedAt: '2026-11-29T10:00:00.000Z', nameEn: 'Renamed',
  });
  assert.deepEqual(parsed, { id, expectedUpdatedAt: '2026-11-29T10:00:00.000Z', nameEn: 'Renamed' });
  assert.equal(adminProductUpdateSchema.safeParse({ id: 'invalid', expectedUpdatedAt: 'invalid', nameEn: 'Name' }).success, false);
  assert.equal(adminProductUpdateSchema.safeParse({ id, expectedUpdatedAt: '2026-11-29T10:00:00.000Z' }).success, false);
  assert.equal(adminProductUpdateSchema.safeParse({ id, expectedUpdatedAt: '2026-11-29T10:00:00.000Z', priceUsdCents: 1 }).success, true);
  assert.equal(adminProductUpdateSchema.safeParse({ id, expectedUpdatedAt: '2026-11-29T10:00:00.000Z', priceUsdCents: -1 }).success, false);
  assert.equal(adminProductUpdateSchema.safeParse({ id, expectedUpdatedAt: '2026-11-29T10:00:00.000Z', categoryId: id, brandId: id }).success, true);
  assert.equal(adminProductUpdateSchema.safeParse({ id, expectedUpdatedAt: '2026-11-29T10:00:00.000Z', condition: 'USED', stockStatus: 'OUT_OF_STOCK', isActive: false }).success, true);
  assert.equal(adminProductUpdateSchema.safeParse({ id, expectedUpdatedAt: '2026-11-29T10:00:00.000Z', condition: 'OLD' }).success, false);
  assert.deepEqual(adminProductUpdateSchema.parse({ id, expectedUpdatedAt: '2026-11-29T10:00:00.000Z', nameEn: '', descriptionEn: null }), {
    id, expectedUpdatedAt: '2026-11-29T10:00:00.000Z', nameEn: null, descriptionEn: null,
  });
});

test('Admin product mutations remain fail-closed before any database work', () => {
  assert.equal(adminApiAuthorizationStatus('ANONYMOUS'), 401);
  assert.equal(adminApiAuthorizationStatus('EXPIRED'), 401);
  assert.equal(adminApiAuthorizationStatus('NOT_ALLOWLISTED'), 403);
  assert.equal(adminApiAuthorizationStatus('APPROVED'), null);
});
