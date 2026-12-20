import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeVariantValue, resolvePublicVariantFamily, resolveVariantRepresentativePricing } from './product-variants.ts';

test('representative pricing selects the lowest active requestable price across IN_STOCK and ON_REQUEST variants', () => {
  assert.equal(normalizeVariantValue('  128   GB '), '128 gb');
  const representative = resolveVariantRepresentativePricing([
    { priceUsdCents: 500, stockStatus: 'OUT_OF_STOCK', isActive: true },
    { priceUsdCents: 800, stockStatus: 'ON_REQUEST', isActive: true },
    { priceUsdCents: 1_200, stockStatus: 'IN_STOCK', isActive: true },
    { priceUsdCents: 100, stockStatus: 'IN_STOCK', isActive: false },
  ]);
  assert.deepEqual(representative, { priceUsdCents: 800, stockStatus: 'IN_STOCK', hasAvailableVariant: true });
});

test('all unavailable active variants retain a deterministic representative price', () => {
  assert.deepEqual(resolveVariantRepresentativePricing([
    { priceUsdCents: 2_000, stockStatus: 'OUT_OF_STOCK', isActive: true },
    { priceUsdCents: 1_200, stockStatus: 'OUT_OF_STOCK', isActive: true },
  ]), { priceUsdCents: 1_200, stockStatus: 'OUT_OF_STOCK', hasAvailableVariant: false });
});

test('public family hides archived values, keeps ON_REQUEST selectable, and chooses configured-order default', () => {
  const family = resolvePublicVariantFamily('Capacity', [
    { id: 'archived', value: '32 GB', priceUsdCents: 100, stockStatus: 'IN_STOCK', isActive: false, sortOrder: 0, imageUrl: null },
    { id: 'request', value: '64 GB', priceUsdCents: 800, stockStatus: 'ON_REQUEST', isActive: true, sortOrder: 1, imageUrl: null },
    { id: 'stock', value: '128 GB', priceUsdCents: 1200, stockStatus: 'IN_STOCK', isActive: true, sortOrder: 2, imageUrl: null },
  ]);
  assert.equal(family.representative.priceUsdCents, 800);
  assert.equal(family.representative.stockStatus, 'IN_STOCK');
  assert.equal(family.defaultSelectionId, 'request');
  assert.deepEqual(family.items.map((item) => item.id), ['request', 'stock']);
});
