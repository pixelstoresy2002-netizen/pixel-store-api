import assert from 'node:assert/strict';
import test from 'node:test';

import { customerInterestFailure, submitCustomerInterestCore, type CustomerInterestProduct, type CustomerInterestRunner, type CustomerInterestTransaction } from './customer-interest-core.ts';

const productId = '550e8400-e29b-41d4-a716-446655440000';
const variantId = '550e8400-e29b-41d4-a716-446655440001';
const foreignVariantId = '550e8400-e29b-41d4-a716-446655440002';
const input = (variantIdInput?: string) => ({ productId, ...(variantIdInput ? { variantId: variantIdInput } : {}), customerName: 'Demo Customer', customerPhone: '+963900000000', note: 'Test' });
const product = (variants: CustomerInterestProduct['variants'] = [{ id: variantId, value: '128 GB', priceUsdCents: 120_000, stockStatus: 'IN_STOCK', isActive: true }]): CustomerInterestProduct => ({ id: productId, sku: 'PXL-1', nameAr: 'منتج', nameEn: 'Product', priceUsdCents: 150_000, stockStatus: 'IN_STOCK', variantAxisName: 'Capacity', variants });

function mockRunner(productValue: CustomerInterestProduct | null, created: unknown[], options: unknown[], productQueries: Parameters<CustomerInterestTransaction['product']['findFirst']>[0][] = [], offerQueries: unknown[] = [], offerValue: { priceUsdCents: number } | null = null): CustomerInterestRunner {
  return { transaction: async (callback, transactionOptions) => { options.push(transactionOptions); return callback({ inquiryGuard: { claim: async () => 'allowed' }, product: { findFirst: async (args) => { productQueries.push(args); return productValue; } }, siteSettings: { findFirst: async () => ({ usdToSypRate: 12_000 }) }, customerRequest: { findFirst: async () => null, create: async (args) => { created.push(args); return {}; } }, offer: { findFirst: async (args) => { offerQueries.push(args); return offerValue; } } }); } };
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

test('simple out-of-stock products cannot create inquiries, and active discounted offers set the stored price', async () => {
  const simple = { ...product([]), variantAxisName: null, priceUsdCents: 75_000 };
  const blocked: unknown[] = [];
  assert.deepEqual(await submitCustomerInterestCore(input(), mockRunner({ ...simple, stockStatus: 'OUT_OF_STOCK' }, blocked, [])), { status: 'unavailable' });
  assert.equal(blocked.length, 0);

  const created: unknown[] = [], offerQueries: unknown[] = [];
  const result = await submitCustomerInterestCore(input(), mockRunner(simple, created, [], [], offerQueries, { priceUsdCents: 60_000 }));
  assert.deepEqual(result, { status: 'success', priceUsdCents: 60_000 });
  assert.equal((created[0] as { data: { usdPriceCentsSnapshot: number } }).data.usdPriceCentsSnapshot, 60_000);
  const query = offerQueries[0] as { where: Record<string, unknown>; orderBy: unknown[] };
  assert.equal(query.where.productId, productId);
  assert.equal(query.where.isEnabled, true);
  assert.deepEqual(query.where.priceUsdCents, { lt: 75_000 });
  assert.ok((query.where.startsAt as { lte: Date }).lte instanceof Date);
  assert.ok((query.where.endsAt as { gt: Date }).gt instanceof Date);
  assert.deepEqual(query.orderBy, [{ priceUsdCents: 'asc' }, { startsAt: 'desc' }]);
});

test('inquiry rejects punctuation-only, zero-only, and misplaced-plus phone numbers before persistence', async () => {
  for (const customerPhone of ['.......', '0000000', '12+34567', '++1234567']) {
    const created: unknown[] = [];
    const result = await submitCustomerInterestCore({ ...input(variantId), customerPhone }, mockRunner(product(), created, []));
    assert.deepEqual(result, { status: 'validation-error' }, customerPhone);
    assert.equal(created.length, 0);
  }
});

test('simple ON_REQUEST inquiry falls back to the base price when no eligible offer exists', async () => {
  const simple = { ...product([]), stockStatus: 'ON_REQUEST' as const, variantAxisName: null, priceUsdCents: 75_000 };
  const created: unknown[] = [], offerQueries: unknown[] = [];
  const result = await submitCustomerInterestCore(input(), mockRunner(simple, created, [], [], offerQueries));
  assert.deepEqual(result, { status: 'success', priceUsdCents: 75_000 });
  const query = offerQueries[0] as { where: { startsAt: { lte: Date }; endsAt: { gt: Date }; priceUsdCents: { lt: number }; isEnabled: boolean } };
  assert.equal(query.where.isEnabled, true);
  assert.equal(query.where.priceUsdCents.lt, 75_000);
  assert.equal(query.where.startsAt.lte.getTime(), query.where.endsAt.gt.getTime());
  const data = (created[0] as { data: Record<string, unknown> }).data;
  assert.equal(data.usdPriceCentsSnapshot, 75_000);
  assert.equal(data.usdRateSnapshot, 12_000);
  assert.equal(data.sypPriceSnapshot, 9_000_000n);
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

test('database guard can reject a normalized phone before product lookup or persistence', async () => {
  const created: unknown[] = [], queries: Parameters<CustomerInterestTransaction['product']['findFirst']>[0][] = [];
  const delegate = mockRunner(product(), created, [], queries);
  const runner: CustomerInterestRunner = { transaction: (callback, options) => delegate.transaction((tx) => callback({ ...tx, inquiryGuard: { claim: async (phone) => { assert.equal(phone, '+963900000000'); return 'limited'; } } }), options) };
  const result = await submitCustomerInterestCore({ ...input(variantId), customerPhone: '+963 (900) 000-000' }, runner);
  assert.deepEqual(result, { status: 'rate-limited' });
  assert.deepEqual(customerInterestFailure('rate-limited'), { httpStatus: 429, code: 'RATE_LIMITED' });
  assert.equal(queries.length, 0); assert.equal(created.length, 0);
});

test('missing or invalid currency settings fail closed without an inquiry snapshot', async () => {
  for (const settings of [null, { usdToSypRate: 0 }, { usdToSypRate: -1 }]) {
    const created: unknown[] = []; const delegate = mockRunner(product(), created, []);
    const runner: CustomerInterestRunner = { transaction: (callback, options) => delegate.transaction((tx) => callback({ ...tx, siteSettings: { findFirst: async () => settings } }), options) };
    assert.equal((await submitCustomerInterestCore(input(variantId), runner)).status, 'error');
    assert.equal(created.length, 0);
  }
});

test('serialization conflicts retry the complete guarded transaction, then fail closed after three attempts', async () => {
  let attempts = 0; const created: unknown[] = [];
  const delegate = mockRunner(product(), created, []);
  const runner: CustomerInterestRunner = { transaction: (callback, options) => { attempts++; if (attempts < 3) throw { code: 'P2034' }; return delegate.transaction(callback, options); } };
  assert.equal((await submitCustomerInterestCore(input(variantId), runner)).status, 'success');
  assert.equal(attempts, 3); assert.equal(created.length, 1);
  attempts = 0;
  const failing: CustomerInterestRunner = { transaction: async () => { attempts++; throw { code: 'P2010', meta: { code: '40001' } }; } };
  assert.equal((await submitCustomerInterestCore(input(variantId), failing)).status, 'error');
  assert.equal(attempts, 3);
});

test('Prisma PostgreSQL adapter serialization errors retry while unrelated raw-query failures do not', async () => {
  let attempts = 0; const created: unknown[] = [], delegate = mockRunner(product(), created, []);
  const retrying: CustomerInterestRunner = { transaction: (callback, options) => { attempts++; if (attempts === 1) throw { code: 'P2010', meta: { driverAdapterError: { cause: { originalCode: '40001', kind: 'TransactionWriteConflict' } } } }; return delegate.transaction(callback, options); } };
  assert.equal((await submitCustomerInterestCore(input(variantId), retrying)).status, 'success');
  assert.equal(attempts, 2); assert.equal(created.length, 1);
  attempts = 0;
  const unrelated: CustomerInterestRunner = { transaction: async () => { attempts++; throw { code: 'P2010', meta: { driverAdapterError: { cause: { originalCode: '23505' } } } }; } };
  assert.equal((await submitCustomerInterestCore(input(variantId), unrelated)).status, 'error'); assert.equal(attempts, 1);
});

test('duplicate lookup distinguishes selected variants while preserving product and normalized phone identity', async () => {
  const created: unknown[] = []; let duplicateQuery: Parameters<CustomerInterestTransaction['customerRequest']['findFirst']>[0] | undefined;
  const delegate = mockRunner(product(), created, []);
  const runner: CustomerInterestRunner = { transaction: (callback, options) => delegate.transaction((tx) => callback({ ...tx, customerRequest: { ...tx.customerRequest, findFirst: async (args) => { duplicateQuery = args; return { id: productId }; } } }), options) };
  assert.equal((await submitCustomerInterestCore(input(variantId), runner)).status, 'duplicate');
  assert.equal(duplicateQuery?.where.variantIdSnapshot, variantId);
  assert.equal(duplicateQuery?.where.productId, productId);
  assert.equal(duplicateQuery?.where.customerPhone, '+963900000000');
  assert.equal(created.length, 0);
});
