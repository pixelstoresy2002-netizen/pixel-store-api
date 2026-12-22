import assert from 'node:assert/strict';
import test from 'node:test';

import { mapProduct } from './data/design-adapters.ts';
import { normalizeProductListQuery } from './data/query-inputs.ts';
import { attributeText, normalizeAttributeIdentity } from './product-attributes.ts';

const definitionId = '550e8400-e29b-41d4-a716-446655440011';
const valueOne = '550e8400-e29b-41d4-a716-446655440012';
const valueTwo = '550e8400-e29b-41d4-a716-446655440013';

test('attribute labels normalize consistently and retain Arabic-first fallback', () => {
  assert.equal(normalizeAttributeIdentity('  Switch   Type '), 'switch type');
  assert.deepEqual(attributeText('ميكانيكي', null), { ar: 'ميكانيكي', en: null });
});

test('catalog attributes group values with OR semantics and definitions with AND semantics', () => {
  const query = normalizeProductListQuery({
    categorySlug: 'accessories', brandSlugs: ['pixel'],
    attributeFilters: [
      { definitionId, valueId: valueTwo },
      { definitionId, valueId: valueOne },
      { definitionId: '550e8400-e29b-41d4-a716-446655440014', valueId: valueOne },
      { definitionId: 'invalid', valueId: valueOne },
    ],
  });
  assert.deepEqual(query.attributeFilters, [
    { definitionId, valueIds: [valueOne, valueTwo] },
    { definitionId: '550e8400-e29b-41d4-a716-446655440014', valueIds: [valueOne] },
  ]);
  assert.deepEqual(normalizeProductListQuery({}).attributeFilters, []);
});

test('public product DTO exposes structured attributes without changing legacy specs', () => {
  const item = mapProduct({
    id: 'product', slug: 'product', sku: 'PXL-1', nameAr: 'منتج', nameEn: 'Product', descriptionAr: 'وصف', descriptionEn: 'Description',
    priceUsdCents: 500, stockStatus: 'IN_STOCK', condition: 'NEW', isBestSeller: false, isNewArrival: false, isFeatured: false, isActive: true,
    createdAt: new Date('2026-12-14T00:00:00.000Z'), updatedAt: new Date('2026-12-14T00:00:00.000Z'), extraSpecs: null,
    category: { slug: 'accessories', parent: null }, brand: { slug: 'pixel' }, useCaseTags: [], laptopSpecs: null, images: [],
    attributes: [{ id: 'association', sortOrder: 0, attributeDefinition: { id: definitionId, nameAr: 'الاتصال', nameEn: null }, attributeValue: { id: valueOne, valueAr: 'لاسلكي', valueEn: null } }],
  });
  assert.deepEqual(item.attributes, [{ id: 'association', definitionId, valueId: valueOne, name: { ar: 'الاتصال', en: 'الاتصال' }, value: { ar: 'لاسلكي', en: 'لاسلكي' }, sortOrder: 0 }]);
  assert.deepEqual(item.specs, []);
});

test('legacy specifications retain Arabic-only entries and bilingual text without accepting empty values', () => {
  const item = mapProduct({
    id: 'product', slug: 'product', sku: 'PXL-1', nameAr: 'منتج', nameEn: null, descriptionAr: 'وصف', descriptionEn: null,
    priceUsdCents: 500, stockStatus: 'IN_STOCK', condition: 'NEW', isBestSeller: false, isNewArrival: false, isFeatured: false, isActive: true,
    createdAt: new Date('2026-12-14T00:00:00.000Z'), updatedAt: new Date('2026-12-14T00:00:00.000Z'),
    extraSpecs: [
      { labelAr: 'الضمان', valueAr: 'سنة', labelEn: null, valueEn: '' },
      { labelAr: 'Processor', labelEn: ' Processor ', valueAr: 'Intel', valueEn: ' Intel ' },
      { labelAr: '  ', valueAr: 'invalid' },
      { labelAr: 'Valid', valueAr: null },
      'invalid',
    ],
    category: { slug: 'accessories', parent: null }, brand: { slug: 'pixel' }, useCaseTags: [], laptopSpecs: null, images: [],
  });
  assert.deepEqual(item.specs, [
    { label: { ar: 'الضمان', en: 'الضمان' }, value: { ar: 'سنة', en: 'سنة' } },
    { label: { ar: 'Processor', en: ' Processor ' }, value: { ar: 'Intel', en: ' Intel ' } },
  ]);
});
