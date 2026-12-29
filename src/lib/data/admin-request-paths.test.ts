import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import type { AdminCustomerRequestDTO, CustomerRequestRecord } from './admin-contract.ts';

const virtualModule = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const sourceRoot = new URL('../../', import.meta.url);

// Load the real server-only modules with only their external boundaries replaced.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'server-only') return { url: virtualModule('export {};'), shortCircuit: true };
    if (specifier === '@/lib/prisma') return { url: virtualModule('export const prisma = globalThis.__adminRequestTestPrisma;'), shortCircuit: true };
    if (specifier === '@/lib/admin-auth') return { url: virtualModule('export const getAdminAccess = () => globalThis.__adminRequestTestAccess();'), shortCircuit: true };
    if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, sourceRoot).href, shortCircuit: true };
    if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const requestId = '550e8400-e29b-41d4-a716-446655440010';
const productId = '550e8400-e29b-41d4-a716-446655440000';
const variantId = '550e8400-e29b-41d4-a716-446655440001';
const createdAt = new Date('2026-12-01T10:00:00.000Z');
const updatedAt = new Date('2026-12-01T11:00:00.000Z');

const historicalRecord = (overrides: Partial<CustomerRequestRecord> = {}): CustomerRequestRecord => ({
  id: requestId, customerName: 'Ada', customerPhone: '+963900000000', note: 'Details please', adminNotes: null,
  productId, productNameArSnapshot: 'منتج قديم', productNameEnSnapshot: 'Old product', productSkuSnapshot: 'PXL-OLD',
  variantIdSnapshot: null, variantAxisNameSnapshot: null, variantValueSnapshot: null,
  usdPriceCentsSnapshot: 75_000, usdRateSnapshot: 12_000, sypPriceSnapshot: 9_000_000n,
  status: 'NEW', createdAt, updatedAt, ...overrides,
});

const variantRecord = (overrides: Partial<CustomerRequestRecord> = {}) => historicalRecord({
  variantIdSnapshot: variantId, variantAxisNameSnapshot: 'Capacity', variantValueSnapshot: '128 GB',
  usdPriceCentsSnapshot: 120_000, sypPriceSnapshot: 14_400_000n, ...overrides,
});

const calls = { count: [] as unknown[], findMany: [] as unknown[], findUnique: [] as unknown[], updateMany: [] as unknown[], variantReads: 0 };
let records: CustomerRequestRecord[] = [];
let beforeUpdate: CustomerRequestRecord | null = null;
let afterUpdate: CustomerRequestRecord | null = null;
let liveVariant: { id: string; value: string; priceUsdCents: number; isActive: boolean } | null = null;

const prismaMock = {
  customerRequest: {
    count: async (args: unknown) => { calls.count.push(args); return records.length; },
    findMany: async (args: unknown) => { calls.findMany.push(args); return records; },
    findUnique: async (args: unknown) => {
      calls.findUnique.push(args);
      return calls.findUnique.length % 2 === 1
        ? beforeUpdate && { ...beforeUpdate, contactedAt: null, inProgressAt: null, completedAt: null, cancelledAt: null }
        : afterUpdate;
    },
    updateMany: async (args: unknown) => { calls.updateMany.push(args); return { count: 1 }; },
  },
  productVariant: { findUnique: async () => { calls.variantReads++; return liveVariant; } },
};
Reflect.set(globalThis, '__adminRequestTestPrisma', prismaMock);
let authorization: 'APPROVED' | 'ANONYMOUS' | 'NOT_ALLOWLISTED' = 'APPROVED';
Reflect.set(globalThis, '__adminRequestTestAccess', async () => ({ authorization }));

const { getAdminCustomerRequests } = await import('./admin-request-queries.ts');
const { updateAdminCustomerRequest } = await import('./admin-request-mutations.ts');
const { GET, PATCH } = await import('../../app/api/admin/customer-requests/route.ts');
const { GET: GET_DETAIL } = await import('../../app/api/admin/customer-requests/[id]/route.ts');

function reset(record: CustomerRequestRecord = variantRecord()) {
  records = [record]; beforeUpdate = record; afterUpdate = record;
  liveVariant = { id: variantId, value: '128 GB', priceUsdCents: 120_000, isActive: true };
  calls.count.length = 0; calls.findMany.length = 0; calls.findUnique.length = 0; calls.updateMany.length = 0; calls.variantReads = 0;
  authorization = 'APPROVED';
}

test('Admin detail enforces authorization and returns immutable historical snapshots', async () => {
  reset();
  const request = new Request('https://api.example.test');
  const context = { params: Promise.resolve({ id: requestId }) };
  authorization = 'ANONYMOUS'; assert.equal((await GET_DETAIL(request, context)).status, 401);
  authorization = 'NOT_ALLOWLISTED'; assert.equal((await GET_DETAIL(request, context)).status, 403);
  authorization = 'APPROVED';
  const response = await GET_DETAIL(request, context); assert.equal(response.status, 200);
  const item = (await response.json()).data.item;
  assert.equal(item.variant.id, variantId); assert.equal(item.variant.value, '128 GB');
  assert.equal(item.sypPriceSnapshot, '14400000');
  assert.equal((await GET_DETAIL(request, { params: Promise.resolve({ id: 'bad' }) })).status, 400);
});

function assertSnapshotSelection() {
  assert.equal(calls.findMany.length, 1);
  const args = calls.findMany[0] as { select: Record<string, boolean>; include?: unknown };
  for (const field of ['variantIdSnapshot', 'variantAxisNameSnapshot', 'variantValueSnapshot', 'usdPriceCentsSnapshot', 'usdRateSnapshot', 'sypPriceSnapshot']) {
    assert.equal(args.select[field], true, `${field} must be selected from the request`);
  }
  assert.equal(args.include, undefined);
  assert.equal(calls.variantReads, 0);
}

function assertHistoricalSnapshots(item: AdminCustomerRequestDTO) {
  assert.deepEqual({
    productId: item.productId, productName: item.productName, productSku: item.productSku, variant: item.variant,
    usdPriceCentsSnapshot: item.usdPriceCentsSnapshot, usdRateSnapshot: item.usdRateSnapshot,
    sypPriceSnapshot: item.sypPriceSnapshot,
  }, {
    productId, productName: { ar: 'منتج قديم', en: 'Old product' }, productSku: 'PXL-OLD',
    variant: { id: variantId, axisName: 'Capacity', value: '128 GB' },
    usdPriceCentsSnapshot: 120_000, usdRateSnapshot: 12_000, sypPriceSnapshot: '14400000',
  });
}

function assertMutationSnapshotSelection() {
  assert.equal(calls.findUnique.length, 2);
  const args = calls.findUnique[1] as { select: Record<string, boolean> };
  for (const field of ['productId', 'productNameArSnapshot', 'productNameEnSnapshot', 'productSkuSnapshot', 'variantIdSnapshot', 'variantAxisNameSnapshot', 'variantValueSnapshot', 'usdPriceCentsSnapshot', 'usdRateSnapshot', 'sypPriceSnapshot']) {
    assert.equal(args.select[field], true, `${field} must be selected after the update`);
  }
}

test('historical simple inquiry returns variant null through the Admin query', async () => {
  reset(historicalRecord());
  const result = await getAdminCustomerRequests();
  assert.deepEqual(result, { items: [{
    id: requestId, customerName: 'Ada', customerPhone: '+963900000000', note: 'Details please', adminNotes: null,
    productId, productName: { ar: 'منتج قديم', en: 'Old product' }, productSku: 'PXL-OLD', variant: null,
    usdPriceCentsSnapshot: 75_000, usdRateSnapshot: 12_000, sypPriceSnapshot: '9000000',
    status: 'NEW', createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString(),
  }], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } });
  assertSnapshotSelection();
});

test('variant inquiry returns stored historical identity and price snapshots', async () => {
  reset();
  const result = await getAdminCustomerRequests();
  assert.deepEqual(result.items[0]?.variant, { id: variantId, axisName: 'Capacity', value: '128 GB' });
  assert.deepEqual([result.items[0]?.usdPriceCentsSnapshot, result.items[0]?.usdRateSnapshot, result.items[0]?.sypPriceSnapshot], [120_000, 12_000, '14400000']);
  assertSnapshotSelection();
});

test('later variant rename leaves the Admin response unchanged', async () => {
  reset();
  liveVariant = { id: variantId, value: '256 GB', priceUsdCents: 120_000, isActive: true };
  const result = await getAdminCustomerRequests();
  assert.deepEqual(result.items[0]?.variant, { id: variantId, axisName: 'Capacity', value: '128 GB' });
  assertSnapshotSelection();
});

test('later variant price change leaves historical USD, SYP and rate unchanged', async () => {
  reset();
  liveVariant = { id: variantId, value: '128 GB', priceUsdCents: 200_000, isActive: true };
  const result = await getAdminCustomerRequests();
  assert.deepEqual([result.items[0]?.usdPriceCentsSnapshot, result.items[0]?.usdRateSnapshot, result.items[0]?.sypPriceSnapshot], [120_000, 12_000, '14400000']);
  assertSnapshotSelection();
});

test('archived and deleted variants do not invalidate historical Admin responses', async () => {
  for (const variant of [{ id: variantId, value: '128 GB', priceUsdCents: 120_000, isActive: false }, null]) {
    reset(variantRecord(variant === null ? { productId: null } : {}));
    liveVariant = variant;
    const result = await getAdminCustomerRequests();
    assert.deepEqual(result.items[0]?.variant, { id: variantId, axisName: 'Capacity', value: '128 GB' });
    assert.equal(result.items[0]?.sypPriceSnapshot, '14400000');
    assertSnapshotSelection();
  }
});

function prepareUpdate(after: CustomerRequestRecord) {
  reset();
  afterUpdate = after;
}

test('Admin status update writes only mutable fields and returns historical snapshots', async () => {
  prepareUpdate(variantRecord({ status: 'CONTACTED', updatedAt: new Date('2026-12-01T12:00:00.000Z') }));
  const result = await updateAdminCustomerRequest({ id: requestId, expectedUpdatedAt: updatedAt.toISOString(), status: 'CONTACTED' });
  assert.equal(result.kind, 'updated');
  if (result.kind !== 'updated') return;
  assert.equal(result.item.status, 'CONTACTED');
  assertHistoricalSnapshots(result.item);
  assertMutationSnapshotSelection();
  assert.equal(calls.updateMany.length, 1);
  const args = calls.updateMany[0] as { where: unknown; data: Record<string, unknown> };
  assert.deepEqual(args.where, { id: requestId, updatedAt });
  assert.deepEqual(Object.keys(args.data).sort(), ['contactedAt', 'status']);
  assert.equal(args.data.status, 'CONTACTED');
  assert.ok(args.data.contactedAt instanceof Date);
});

test('Admin internal-note update writes only notes and preserves historical snapshots', async () => {
  prepareUpdate(variantRecord({ adminNotes: 'Follow up tomorrow', updatedAt: new Date('2026-12-01T12:00:00.000Z') }));
  const result = await updateAdminCustomerRequest({ id: requestId, expectedUpdatedAt: updatedAt.toISOString(), adminNotes: 'Follow up tomorrow' });
  assert.equal(result.kind, 'updated');
  if (result.kind !== 'updated') return;
  assert.equal(result.item.adminNotes, 'Follow up tomorrow');
  assertHistoricalSnapshots(result.item);
  assertMutationSnapshotSelection();
  assert.deepEqual(calls.updateMany, [{ where: { id: requestId, updatedAt }, data: { adminNotes: 'Follow up tomorrow' } }]);
});

test('Admin GET keeps authorization checks and the success/error envelopes', async () => {
  reset();
  authorization = 'ANONYMOUS';
  const denied = await GET(new Request('https://api.example.test/api/admin/customer-requests'));
  const deniedBody = await denied.json();
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get('x-request-id'), deniedBody.requestId);
  assert.deepEqual(deniedBody.error, { code: 'ADMIN_AUTH_REQUIRED', message: 'Admin authentication is required.' });
  assert.equal(calls.count.length, 0);
  authorization = 'APPROVED';
  const allowed = await GET(new Request('https://api.example.test/api/admin/customer-requests'));
  const allowedBody = await allowed.json();
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('x-request-id'), allowedBody.requestId);
  assert.deepEqual(allowedBody.data.items[0].variant, { id: variantId, axisName: 'Capacity', value: '128 GB' });
  assert.equal(allowedBody.error, undefined);
});

test('Admin PATCH keeps authorization checks and the updated-item envelope', async () => {
  prepareUpdate(variantRecord({ adminNotes: 'Reviewed' }));
  const previousOrigins = process.env.ADMIN_ALLOWED_ORIGINS;
  process.env.ADMIN_ALLOWED_ORIGINS = 'https://admin.example.test';
  try {
    const request = () => new Request('https://api.example.test/api/admin/customer-requests', {
      method: 'PATCH', headers: { origin: 'https://admin.example.test', 'content-type': 'application/json' },
      body: JSON.stringify({ id: requestId, expectedUpdatedAt: updatedAt.toISOString(), adminNotes: 'Reviewed' }),
    });
    authorization = 'NOT_ALLOWLISTED';
    const denied = await PATCH(request());
    const deniedBody = await denied.json();
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('x-request-id'), deniedBody.requestId);
    assert.equal(deniedBody.error.code, 'ADMIN_ACCESS_DENIED');
    assert.equal(calls.updateMany.length, 0);
    authorization = 'APPROVED';
    const allowed = await PATCH(request());
    const allowedBody = await allowed.json();
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get('x-request-id'), allowedBody.requestId);
    assert.deepEqual(allowedBody.data.item.variant, { id: variantId, axisName: 'Capacity', value: '128 GB' });
    assert.equal(allowedBody.data.item.adminNotes, 'Reviewed');
    assert.equal(allowedBody.error, undefined);
    assert.deepEqual(calls.updateMany, [{ where: { id: requestId, updatedAt }, data: { adminNotes: 'Reviewed' } }]);
  } finally {
    if (previousOrigins === undefined) delete process.env.ADMIN_ALLOWED_ORIGINS;
    else process.env.ADMIN_ALLOWED_ORIGINS = previousOrigins;
  }
});
