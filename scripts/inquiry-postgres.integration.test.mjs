import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';

// Explicitly opt in to a disposable, local-only test database. Never use .env.
const connection = process.env.PIXEL_INQUIRY_TEST_DATABASE_URL;
const marker = process.env.PIXEL_LOCAL_TEST_MARKER;
if (!connection || !/^[0-9a-f]{32}$/u.test(marker ?? '')) throw new Error('A disposable local test database and its unique instance marker are required.');
const parsed = new URL(connection);
if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || parsed.hostname !== '127.0.0.1' || parsed.pathname !== '/pixel_store_inquiry_test') throw new Error('Refusing nonlocal or incorrectly named database.');
const clients = [0, 1].map(() => new PrismaClient({ adapter: new PrismaPg({ connectionString: connection }) }));
let next = 0;
let contention;
globalThis.__guardPrisma = { $transaction: async (callback, options) => {
  try {
    return await clients[next++ % clients.length].$transaction((tx) => callback(new Proxy(tx, { get(target, property, receiver) {
      if (property !== '$queryRaw' || !contention) return Reflect.get(target, property, receiver);
      return async (...args) => {
        const isClaim = Array.isArray(args[0]) && args[0].join('').includes('INSERT INTO "InquiryAttemptGuard"');
        if (!isClaim || !contention || contention.claims++ > 1) return target.$queryRaw(...args);
        if (contention.claims === 1) { const result = await target.$queryRaw(...args); contention.firstLocked(); await contention.release; return result; }
        contention.secondEntered(); return target.$queryRaw(...args);
      };
    } })), options);
  } catch (error) {
    if (contention) contention.errors.push({ code: error?.code, metaCode: error?.meta?.code, metaKeys: Object.keys(error?.meta ?? {}), metaCauseCode: error?.meta?.driverAdapterError?.cause?.originalCode, metaCause: error?.meta?.driverAdapterError?.cause?.kind, causeCode: error?.cause?.code });
    if (contention && (error?.code === 'P2034' || error?.meta?.code === '40001' || error?.meta?.driverAdapterError?.cause?.originalCode === '40001')) contention.conflicts++;
    throw error;
  }
} };
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: 'data:text/javascript,export%20%7B%7D', shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: 'data:text/javascript,export%20const%20prisma%3DglobalThis.__guardPrisma', shortCircuit: true };
  return nextResolve(specifier, context);
} });
const { submitCustomerInterest } = await import('../src/lib/customer-interest.ts');

test('real PostgreSQL guard serializes duplicates, persists snapshots and enforces the phone limit', async () => {
  const db = clients[0], identity = await db.$queryRaw`SELECT current_database() AS db, inet_server_addr()::text AS address, current_setting('pixel_store.test_instance', true) AS marker, current_setting('neon.project_id', true) AS neon_project`;
  assert.equal(identity[0].db, 'pixel_store_inquiry_test');
  assert.equal(identity[0].address, '127.0.0.1/32');
  assert.equal(identity[0].marker, marker); assert.equal(identity[0].neon_project, null);
  const unique = randomUUID(), categoryId = randomUUID(), brandId = randomUUID(), productId = randomUUID(), variantId = randomUUID();
  const originalSecret = process.env.BETTER_AUTH_SECRET;
  const originalVercel = process.env.VERCEL, originalTrust = process.env.PIXEL_STORE_TRUST_VERCEL_IP;
  process.env.BETTER_AUTH_SECRET = 'isolated-postgres-inquiry-test-secret-123456';
  delete process.env.PIXEL_STORE_TRUST_VERCEL_IP;
  try {
    await db.$executeRaw`DELETE FROM "InquiryAttemptGuard" WHERE "expiresAt" < timezone('UTC', clock_timestamp()) - interval '1 day'`;
    await db.category.create({ data: { id: categoryId, nameAr: 'اختبار', nameEn: 'Test', slug: `test-${unique}` } });
    await db.brand.create({ data: { id: brandId, name: `Test ${unique}`, normalizedName: `test-${unique}`, slug: `test-${unique}` } });
    await db.product.create({ data: { id: productId, slug: `test-${unique}`, sku: `TEST-${unique}`, nameAr: 'منتج اختبار', nameEn: 'Test product', descriptionAr: 'اختبار', categoryId, brandId, priceUsdCents: 1000, stockStatus: 'IN_STOCK', variantAxisName: 'Size', variants: { create: { id: variantId, value: 'Test', normalizedValue: 'test', priceUsdCents: 1234, stockStatus: 'ON_REQUEST' } } } });
    await db.siteSettings.create({ data: { storeNameAr: 'اختبار', storeNameEn: 'Test', usdToSypRate: 12500 } });
    const phone = `+999${BigInt(`0x${randomUUID().replaceAll('-', '').slice(0, 10)}`).toString().padStart(13, '0')}`, input = { productId, variantId, customerName: 'Synthetic Test', customerPhone: phone, note: '' };
    let firstLocked, secondEntered, releaseFirst;
    const firstReady = new Promise((resolve) => { firstLocked = resolve; });
    const secondReady = new Promise((resolve) => { secondEntered = resolve; });
    const release = new Promise((resolve) => { releaseFirst = resolve; });
    contention = { claims: 0, conflicts: 0, errors: [], firstLocked, secondEntered, release };
    const first = submitCustomerInterest(input); await firstReady;
    const second = submitCustomerInterest(input); await secondReady;
    await new Promise((resolve) => setTimeout(resolve, 100)); releaseFirst();
    const results = await Promise.all([first, second]);
    assert.ok(contention.conflicts >= 1, `Expected a real serialization conflict and retry; statuses=${results.map((item) => item.status)} errors=${JSON.stringify(contention.errors)}`); contention = undefined;
    assert.deepEqual(results.map((item) => item.status).sort(), ['duplicate', 'success']);
    const requests = await db.customerRequest.findMany({ where: { productId } });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].variantIdSnapshot, variantId); assert.equal(requests[0].variantAxisNameSnapshot, 'Size'); assert.equal(requests[0].variantValueSnapshot, 'Test');
    assert.equal(requests[0].usdPriceCentsSnapshot, 1234); assert.equal(requests[0].usdRateSnapshot, 12500); assert.equal(requests[0].sypPriceSnapshot.toString(), '154250');
    for (let i = 0; i < 8; i++) assert.equal((await submitCustomerInterest(input)).status, 'duplicate');
    assert.equal((await submitCustomerInterest(input)).status, 'rate-limited');
    assert.equal(await db.customerRequest.count({ where: { productId } }), 1);
    const expectedHash = createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(`pixel-store:inquiry:v1:${phone}`).digest('hex');
    const guards = await db.$queryRaw`SELECT "keyHash", attempts FROM "InquiryAttemptGuard" WHERE "keyHash" = ${expectedHash}`;
    assert.equal(guards.length, 1); assert.equal(guards[0].attempts, 11); assert.match(guards[0].keyHash, /^[0-9a-f]{64}$/u); assert.notEqual(guards[0].keyHash, phone);
    await db.productVariant.update({ where: { id: variantId }, data: { value: 'Changed after inquiry', priceUsdCents: 9999 } });
    const historical = await db.customerRequest.findUniqueOrThrow({ where: { id: requests[0].id } });
    assert.equal(historical.variantValueSnapshot, 'Test'); assert.equal(historical.usdPriceCentsSnapshot, 1234); assert.equal(historical.sypPriceSnapshot.toString(), '154250');
    await db.$executeRaw`UPDATE "InquiryAttemptGuard" SET "expiresAt" = timezone('UTC', clock_timestamp()) - interval '1 hour' WHERE "keyHash" = ${guards[0].keyHash}`;
    assert.equal((await submitCustomerInterest(input)).status, 'duplicate');
    const reset = await db.$queryRaw`SELECT attempts FROM "InquiryAttemptGuard" WHERE "keyHash" = ${guards[0].keyHash}`;
    assert.equal(reset[0].attempts, 1);
    await db.$executeRaw`INSERT INTO "InquiryAttemptGuard" ("keyHash", attempts, "expiresAt") SELECT lpad(to_hex(i), 64, '0'), 1, timezone('UTC', clock_timestamp()) - interval '2 days' FROM generate_series(1, 21) AS i`;
    assert.equal((await submitCustomerInterest({ ...input, customerPhone: `${phone}1` })).status, 'success');
    const old = await db.$queryRaw`SELECT count(*)::integer AS count FROM "InquiryAttemptGuard" WHERE "expiresAt" < timezone('UTC', clock_timestamp()) - interval '1 day'`;
    assert.equal(old[0].count, 1);
    process.env.VERCEL = '1'; process.env.PIXEL_STORE_TRUST_VERCEL_IP = 'enabled';
    const source = '203.0.113.18', sourceRequest = new Request('https://api.example.test/', { headers: { 'x-vercel-forwarded-for': source } });
    const sourceKey = createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(`pixel-store:inquiry:source:v1:${source}`).digest('hex');
    for (let i = 0; i < 10; i++) assert.equal((await submitCustomerInterest({ ...input, customerPhone: `${phone}${i}` }, sourceRequest)).status, 'success');
    assert.equal((await submitCustomerInterest({ ...input, customerPhone: `${phone}10` }, sourceRequest)).status, 'rate-limited');
    const [sourceGuard] = await db.$queryRaw`SELECT attempts FROM "InquiryAttemptGuard" WHERE "keyHash" = ${sourceKey}`; assert.equal(sourceGuard.attempts, 11);
    await db.$executeRaw`UPDATE "InquiryAttemptGuard" SET "expiresAt" = timezone('UTC', clock_timestamp()) - interval '1 second' WHERE "keyHash" = ${sourceKey}`;
    assert.equal((await submitCustomerInterest({ ...input, customerPhone: `${phone}11` }, sourceRequest)).status, 'success');
    const secondSource = new Request('https://api.example.test/', { headers: { 'x-vercel-forwarded-for': '203.0.113.19' } });
    const concurrent = await Promise.all([12, 13].map((i) => submitCustomerInterest({ ...input, customerPhone: `${phone}${i}` }, secondSource)));
    assert.deepEqual(concurrent.map((item) => item.status).sort(), ['success', 'success']);
    await db.$executeRaw`UPDATE "InquiryAttemptGuard" SET "expiresAt" = timezone('UTC', clock_timestamp()) - interval '2 days' WHERE "keyHash" = ${sourceKey}`;
    assert.equal((await submitCustomerInterest({ ...input, customerPhone: `${phone}14` }, secondSource)).status, 'success');
    assert.equal((await db.$queryRaw`SELECT count(*)::integer AS count FROM "InquiryAttemptGuard" WHERE "keyHash" = ${sourceKey}`)[0].count, 0);
  } finally {
    if (originalSecret === undefined) delete process.env.BETTER_AUTH_SECRET; else process.env.BETTER_AUTH_SECRET = originalSecret;
    if (originalVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = originalVercel;
    if (originalTrust === undefined) delete process.env.PIXEL_STORE_TRUST_VERCEL_IP; else process.env.PIXEL_STORE_TRUST_VERCEL_IP = originalTrust;
    await Promise.all(clients.map((client) => client.$disconnect()));
  }
});
