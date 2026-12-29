import assert from 'node:assert/strict';
import test from 'node:test';

import {
  mapPublicOffer,
  mapPublicProductDetail,
  publicContentSectionsFromSearchParams,
} from './data/public-content-contract.ts';
import { openapiDocument, validateOpenApiDocument } from './openapi.ts';

test('public content sections default to the complete document and deduplicate supported sections', () => {
  assert.deepEqual(publicContentSectionsFromSearchParams(new URLSearchParams()), [
    'catalog', 'homepage', 'offers', 'services', 'settings',
  ]);
  assert.deepEqual(publicContentSectionsFromSearchParams(new URLSearchParams('section=services&section=services&section=unknown')), ['services']);
});

test('public product detail retains integer-cent pricing and only exposes a discounted active offer', () => {
  const detail = mapPublicProductDetail({
    id: 'product-1', slug: 'test-product', sku: 'TEST-1', nameAr: 'منتج', nameEn: 'Product', descriptionAr: 'وصف', descriptionEn: 'Description',
    priceUsdCents: 12500, stockStatus: 'IN_STOCK', condition: 'NEW', isBestSeller: false, isNewArrival: false, isFeatured: true, isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'), updatedAt: new Date('2026-01-02T00:00:00.000Z'), extraSpecs: null,
    category: { slug: 'laptops', parent: null }, brand: { slug: 'brand' }, useCaseTags: [], laptopSpecs: null, images: [],
    offers: [{ id: 'offer-1', titleAr: 'عرض', titleEn: 'Offer', descriptionAr: null, descriptionEn: null, priceUsdCents: 9900, startsAt: new Date('2026-01-01T00:00:00.000Z'), endsAt: new Date('2026-02-01T00:00:00.000Z') }],
  });
  assert.equal(detail.priceUsdCents, 12500);
  assert.equal(detail.effectivePriceUsdCents, 9900);
  assert.equal(detail.activeOffer?.priceUsdCents, 9900);
});

test('public product and offer presentation falls back to Arabic when English product content is absent', () => {
  const detail = mapPublicProductDetail({
    id: 'product-1', slug: 'arabic-only', sku: 'PXL-1', nameAr: 'منتج عربي', nameEn: null, descriptionAr: 'وصف عربي', descriptionEn: null,
    priceUsdCents: 100, stockStatus: 'IN_STOCK', condition: 'NEW', isBestSeller: false, isNewArrival: false, isFeatured: false, isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'), updatedAt: new Date('2026-01-02T00:00:00.000Z'), extraSpecs: null,
    category: { slug: 'laptops', parent: null }, brand: { slug: 'brand' }, useCaseTags: [], laptopSpecs: null, images: [], offers: [],
  });
  assert.deepEqual(detail.name, { ar: 'منتج عربي', en: 'منتج عربي' });
  assert.deepEqual(detail.description, { ar: 'وصف عربي', en: 'وصف عربي' });
  assert.equal(detail.effectivePriceUsdCents, 100);
  assert.equal(detail.activeOffer, undefined);
  const offer = mapPublicOffer({
    id: 'offer-1', titleAr: 'عرض', titleEn: 'Offer', descriptionAr: null, descriptionEn: null, priceUsdCents: 90,
    startsAt: new Date('2026-01-01T00:00:00.000Z'), endsAt: new Date('2026-02-01T00:00:00.000Z'),
    product: { id: 'product-1', slug: 'arabic-only', sku: 'PXL-1', nameAr: 'منتج عربي', nameEn: null, priceUsdCents: 100 },
  });
  assert.deepEqual(offer.product.name, { ar: 'منتج عربي', en: 'منتج عربي' });
});

test('public offer response maps only public product identity and integer cents', () => {
  const offer = mapPublicOffer({
    id: 'offer-1', titleAr: 'عرض', titleEn: 'Offer', descriptionAr: null, descriptionEn: null, priceUsdCents: 9900,
    startsAt: new Date('2026-01-01T00:00:00.000Z'), endsAt: new Date('2026-02-01T00:00:00.000Z'),
    product: { id: 'product-1', slug: 'test-product', sku: 'TEST-1', nameAr: 'منتج', nameEn: 'Product', priceUsdCents: 12500 },
  });
  assert.deepEqual(offer, {
    id: 'offer-1', title: { ar: 'عرض', en: 'Offer' }, description: { ar: '', en: '' }, priceUsdCents: 9900,
    basePriceUsdCents: 12500, savingsUsdCents: 2600, startsAt: '2026-01-01T00:00:00.000Z', endsAt: '2026-02-01T00:00:00.000Z',
    product: { id: 'product-1', slug: 'test-product', sku: 'TEST-1', name: { ar: 'منتج', en: 'Product' } },
  });
});

test('OpenAPI document is structurally valid, covers the public reads, and keeps documentation execution read-only', () => {
  assert.equal(validateOpenApiDocument(openapiDocument), true);
  assert.equal(validateOpenApiDocument({ openapi: '3.1.0', info: { title: 'Incomplete', version: '1' }, paths: {} }), false);
  assert.ok('/api/products/{slug}' in openapiDocument.paths);
  assert.ok('/api/content' in openapiDocument.paths);
  assert.ok('/api/services/{slug}' in openapiDocument.paths);
  assert.ok('/api/admin/products' in openapiDocument.paths);
});
