import assert from 'node:assert/strict';
import test from 'node:test';

import { adminApiAuthorizationStatus } from './admin-api-authorization.ts';
import {
  adminProductListInputFromSearchParams,
  adminProductPagination,
  normalizeAdminProductListInput,
} from './admin-product-contract.ts';
import { mapProductForAdmin } from './data/admin-product-contract.ts';

test('admin products validates filters, bounds pagination, and defaults invalid values safely', () => {
  const input = normalizeAdminProductListInput(adminProductListInputFromSearchParams(new URLSearchParams(
    'page=0&limit=1000&q=%20Arabic%20name%20&categoryId=invalid&brandId=invalid&condition=OLD&active=no&sort=invalid&order=up',
  )));
  assert.deepEqual(input, {
    page: 1, limit: 50, q: 'Arabic name', sort: 'updatedAt', order: 'desc', skip: 0,
  });
  assert.deepEqual(adminProductPagination(0, 4, 20), { page: 1, limit: 20, total: 0, totalPages: 0 });
  assert.deepEqual(adminProductPagination(41, 9, 20), { page: 3, limit: 20, total: 41, totalPages: 3 });
});

test('admin products keeps supported product metadata and ordered image metadata serializable', () => {
  const item = mapProductForAdmin({
    id: 'product-id', sku: 'PXL-1', slug: 'pixel-one', nameAr: 'منتج', nameEn: 'Product', descriptionAr: 'وصف', descriptionEn: 'Description',
    condition: 'NEW', isActive: false, stockStatus: 'IN_STOCK', priceUsdCents: 123_45,
    isBestSeller: true, isNewArrival: false, isFeatured: true, sortOrder: 7,
    createdAt: new Date('2026-11-29T10:00:00.000Z'), updatedAt: new Date('2026-11-29T11:00:00.000Z'),
    category: { id: 'category-id', slug: 'laptops', nameAr: 'حاسوبات', nameEn: 'Laptops' },
    brand: { id: 'brand-id', slug: 'pixel', name: 'Pixel' },
    images: [{ id: 'image-id', url: 'https://example.invalid/image', altAr: null, altEn: 'Alt', sortOrder: 0 }],
  });
  assert.equal(item.priceUsdCents, 12345);
  assert.equal(item.category.name.en, 'Laptops');
  assert.deepEqual(item.description, { ar: 'وصف', en: 'Description' });
  assert.deepEqual(item.images[0]?.alt, { ar: null, en: 'Alt' });
  assert.deepEqual(item.variants, { enabled: false, axisName: null, items: [], representative: null });
  assert.equal(item.updatedAt, '2026-11-29T11:00:00.000Z');
});

test('admin product API authorization remains fail-closed', () => {
  assert.equal(adminApiAuthorizationStatus('ANONYMOUS'), 401);
  assert.equal(adminApiAuthorizationStatus('EXPIRED'), 401);
  assert.equal(adminApiAuthorizationStatus('NOT_ALLOWLISTED'), 403);
  assert.equal(adminApiAuthorizationStatus('APPROVED'), null);
});
