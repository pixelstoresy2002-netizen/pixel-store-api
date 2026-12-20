import assert from 'node:assert/strict';
import test from 'node:test';

import { customerInterestFailure, submitCustomerInterestCore, type CustomerInterestProduct, type CustomerInterestRunner, type CustomerInterestTransaction } from './customer-interest-core.ts';

const productId = '550e8400-e29b-41d4-a716-446655440000';
const variantId = '550e8400-e29b-41d4-a716-446655440001';
const foreignVariantId = '550e8400-e29b-41d4-a716-446655440002';
const input = (variantIdInput?: string) => ({ productId, ...(variantIdInput ? { variantId: variantIdInput } : {}), customerName: 'Demo Customer', customerPhone: '+963900000000', note: 'Test' });
const product = (variants: CustomerInterestProduct['variants'] = [{ id: variantId, value: '128 GB', priceUsdCents: 120_000, stockStatus: 'IN_STOCK', isActive: true }]): CustomerInterestProduct => ({ id: productId, sku: 'PXL-1', nameAr: 'منتج', nameEn: 'Product', priceUsdCents: 150_000, variantAxisName: 'Capacity', variants });

function mockRunner(productValue: CustomerInterestProduct | null, created: unknown[], options: unknown[], productQueries: Parameters<CustomerInterestTransaction['product']['findFirst']>[0][] = []): CustomerInterestRunner {
  return { transaction: async (callback, transactionOptions) => { options.push(transactionOptions); return callback({ product: { findFirst: async (args) => { productQueries.push(args); return productValue; } }, siteSettings: { findFirst: async () => ({ usdToSypRate: 12_000 }) }, customerRequest: { findFirst: async () => null, create: async (args) => { created.push(args); return {}; } }, offer: { findFirst: async () => null } }); } };
}

test('variant inquiry rejects missing, foreign, and OUT_OF_STOCK selections without persistence', async () => {
  for (const [value, expected, code] of [
    [undefined, 'variant-required', 'VARIANT_SELECTION_REQUIRED'],
    [foreignVariantId, 'variant-invalid', 'INVALID_VARIANT_SELECTION'],
    [variantId, 'variant-unavailable', 'VARIANT_UNAVAILABLE'],
  ] as const) {
    const created: unknown[] = []; const options: unknown[] = [];
    const variants: CustomerInterestProduct['variants'] | undefined = expected === 'variant-unavailable' ? [{ id: variantId, value: '128 GB', priceUsdCents: 120_000, stockStatus: 'OUT_OF_STOCK', isActive: true }] : undefined;
    const result = await submitCustomerInterestCore(input(value), mockRunner(product(variants), created, options));
    assert.equal(result.status, expected);
    assert.deepEqual(customerInterestFailure(result.status as Exclude<typeof result.status, 'success'>), { httpStatus: expected === 'variant-unavailable' ? 409 : 400, code });
    assert.equal(created.length, 0);
    assert.deepEqual(options, [{ isolationLevel: 'RepeatableRead' }]);
  }
});

test('valid IN_STOCK variant persists server-authoritative price and immutable snapshots', async () => {
  const created: unknown[] = []; const options: unknown[] = [];
  const result = await submitCustomerInterestCore(input(variantId), mockRunner(product(), created, options));
  assert.deepEqual(result, { status: 'success', priceUsdCents: 120_000, variantId });
  const data = (created[0] as { data: Record<string, unknown> }).data;
  assert.equal(data.usdPriceCentsSnapshot, 120_000);
  assert.equal(data.usdRateSnapshot, 12_000);
  assert.equal(data.sypPriceSnapshot, 14_400_000n);
  assert.equal(data.variantIdSnapshot, variantId);
  assert.equal(data.variantAxisNameSnapshot, 'Capacity');
  assert.equal(data.variantValueSnapshot, '128 GB');
  assert.deepEqual(options, [{ isolationLevel: 'RepeatableRead' }]);
});

test('ON_REQUEST variant persists its authoritative price and snapshots', async () => {
  const created: unknown[] = []; const options: unknown[] = [];
  const onRequest = product([{ id: variantId, value: '256 GB', priceUsdCents: 130_000, stockStatus: 'ON_REQUEST', isActive: true }]);
  const result = await submitCustomerInterestCore(input(variantId), mockRunner(onRequest, created, options));
  assert.deepEqual(result, { status: 'success', priceUsdCents: 130_000, variantId });
  assert.deepEqual(created, [{ data: {
    customerName: 'Demo Customer', customerPhone: '+963900000000', note: 'Test', productId,
    productNameArSnapshot: 'منتج', productNameEnSnapshot: 'Product', productSkuSnapshot: 'PXL-1',
    variantIdSnapshot: variantId, variantAxisNameSnapshot: 'Capacity', variantValueSnapshot: '256 GB',
    usdPriceCentsSnapshot: 130_000, usdRateSnapshot: 12_000, sypPriceSnapshot: 15_600_000n, status: 'NEW',
  } }]);
  assert.deepEqual(options, [{ isolationLevel: 'RepeatableRead' }]);
});

test('simple products create requests without variant snapshots and reject incompatible variant IDs', async () => {
  const simple = { ...product([]), variantAxisName: null, priceUsdCents: 75_000 };
  const created: unknown[] = []; const options: unknown[] = [];
  const success = await submitCustomerInterestCore(input(), mockRunner(simple, created, options));
  assert.deepEqual(success, { status: 'success', priceUsdCents: 75_000 });
  assert.deepEqual(created, [{ data: {
    customerName: 'Demo Customer', customerPhone: '+963900000000', note: 'Test', productId,
    productNameArSnapshot: 'منتج', productNameEnSnapshot: 'Product', productSkuSnapshot: 'PXL-1',
    variantIdSnapshot: null, variantAxisNameSnapshot: null, variantValueSnapshot: null,
    usdPriceCentsSnapshot: 75_000, usdRateSnapshot: 12_000, sypPriceSnapshot: 9_000_000n, status: 'NEW',
  } }]);
  assert.deepEqual(options, [{ isolationLevel: 'RepeatableRead' }]);
  const rejected: unknown[] = [];
  const invalid = await submitCustomerInterestCore(input(variantId), mockRunner(simple, rejected, []));
  assert.equal(invalid.status, 'variant-invalid');
  assert.deepEqual(customerInterestFailure(invalid.status as Exclude<typeof invalid.status, 'success'>), { httpStatus: 400, code: 'INVALID_VARIANT_SELECTION' });
  assert.equal(rejected.length, 0);
});

test('archived variants and non-public products are rejected without persistence', async () => {
  const archived: unknown[] = [];
  const archivedResult = await submitCustomerInterestCore(input(variantId), mockRunner(product([{ id: variantId, value: '128 GB', priceUsdCents: 120_000, stockStatus: 'IN_STOCK', isActive: false }]), archived, []));
  assert.equal(archivedResult.status, 'variant-invalid');
  assert.deepEqual(customerInterestFailure(archivedResult.status), { httpStatus: 400, code: 'INVALID_VARIANT_SELECTION' });
  assert.equal(archived.length, 0);
  const hidden: unknown[] = [];
  const productQueries: Parameters<CustomerInterestTransaction['product']['findFirst']>[0][] = [];
  const unavailable = await submitCustomerInterestCore(input(), mockRunner(null, hidden, [], productQueries));
  assert.equal(unavailable.status, 'unavailable');
  assert.deepEqual(customerInterestFailure(unavailable.status as Exclude<typeof unavailable.status, 'success'>), { httpStatus: 404, code: 'PRODUCT_UNAVAILABLE' });
  assert.deepEqual(productQueries[0]?.where, { id: productId, isActive: true, category: { isActive: true }, brand: { isActive: true } });
  assert.equal(hidden.length, 0);
});

test('untrusted price, label, and exchange-rate input fields are ignored at the production persistence boundary', async () => {
  const created: unknown[] = [];
  const tampered = { ...input(variantId), priceUsdCents: 1, sypPriceSnapshot: 1, usdRateSnapshot: 1, variantValue: 'forged' };
  const result = await submitCustomerInterestCore(tampered, mockRunner(product(), created, []));
  assert.deepEqual(result, { status: 'success', priceUsdCents: 120_000, variantId });
  const data = (created[0] as { data: Record<string, unknown> }).data;
  assert.equal(data.usdPriceCentsSnapshot, 120_000);
  assert.equal(data.usdRateSnapshot, 12_000);
  assert.equal(data.sypPriceSnapshot, 14_400_000n);
  assert.equal(data.variantIdSnapshot, variantId);
  assert.equal(data.variantAxisNameSnapshot, 'Capacity');
  assert.equal(data.variantValueSnapshot, '128 GB');
  assert.equal(created.length, 1);
  assert.deepEqual(created, [{ data: {
    customerName: 'Demo Customer', customerPhone: '+963900000000', note: 'Test', productId,
    productNameArSnapshot: 'منتج', productNameEnSnapshot: 'Product', productSkuSnapshot: 'PXL-1',
    variantIdSnapshot: variantId, variantAxisNameSnapshot: 'Capacity', variantValueSnapshot: '128 GB',
    usdPriceCentsSnapshot: 120_000, usdRateSnapshot: 12_000, sypPriceSnapshot: 14_400_000n, status: 'NEW',
  } }]);
});
