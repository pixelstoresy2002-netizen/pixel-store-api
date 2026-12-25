import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';

const connection = process.env.PIXEL_INQUIRY_TEST_DATABASE_URL, marker = process.env.PIXEL_LOCAL_TEST_MARKER;
if (!connection || !/^[0-9a-f]{32}$/u.test(marker ?? '')) throw new Error('A disposable local test database and its unique instance marker are required.');
const url = new URL(connection);
if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1' || url.pathname !== '/pixel_store_inquiry_test') throw new Error('Refusing nonlocal or incorrectly named database.');
const reader = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection }) });
const writer = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection }) });
let target, changed = false;
globalThis.__catalogQueryTestPrisma = { $transaction: (callback, options) => reader.$transaction((tx) => callback(new Proxy(tx, {
  get(object, property, receiver) {
    if (property !== 'product') return Reflect.get(object, property, receiver);
    return new Proxy(object.product, { get(product, method, methodReceiver) {
      if (method !== 'findMany') return Reflect.get(product, method, methodReceiver);
      return async (args) => {
        const result = await product.findMany(args);
        if (args.select && target && !changed) {
          changed = true;
          await writer.product.update({ where: { id: target.productId }, data: { nameEn: 'Changed after stage one' } });
          await writer.productVariant.update({ where: { id: target.variantId }, data: { priceUsdCents: 9900 } });
        }
        return result;
      };
    } });
  },
})), options) };
const virtual = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const root = new URL('../src/', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__catalogQueryTestPrisma;'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, root).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
const { getProducts } = await import('../src/lib/data/catalog-queries.ts');
const { mapProduct } = await import('../src/lib/data/design-adapters.ts');

test('real catalog stages retain one PostgreSQL snapshot while variant prices change', async () => {
  try {
    const [identity] = await reader.$queryRaw`SELECT current_database() AS db, inet_server_addr()::text AS address, current_setting('pixel_store.test_instance', true) AS marker, current_setting('neon.project_id', true) AS neon_project`;
    assert.equal(identity.db, 'pixel_store_inquiry_test'); assert.equal(identity.address, '127.0.0.1/32'); assert.equal(identity.marker, marker); assert.equal(identity.neon_project, null);
    const key = randomUUID(), categoryId = randomUUID(), brandId = randomUUID(), productId = randomUUID(), variantId = randomUUID();
    await reader.category.create({ data: { id: categoryId, slug: `catalog-${key}`, nameAr: 'اختبار', nameEn: 'Test' } });
    await reader.brand.create({ data: { id: brandId, slug: `catalog-${key}`, name: `Catalog ${key}`, normalizedName: `catalog-${key}` } });
    await reader.product.create({ data: { id: productId, slug: `catalog-${key}`, sku: `CAT-${key}`, nameAr: 'اختبار', nameEn: `Catalog ${key}`, descriptionAr: 'اختبار', priceUsdCents: 3000, stockStatus: 'IN_STOCK', variantAxisName: 'Size', categoryId, brandId, variants: { create: [
      { id: variantId, value: 'On request', normalizedValue: 'on request', priceUsdCents: 2000, stockStatus: 'ON_REQUEST', sortOrder: 0 },
      { value: 'Available', normalizedValue: 'available', priceUsdCents: 3000, stockStatus: 'IN_STOCK', sortOrder: 1 },
      { value: 'Archived', normalizedValue: 'archived', priceUsdCents: 100, stockStatus: 'IN_STOCK', isActive: false, sortOrder: 2 },
    ] } } });
    target = { productId, variantId };
    const result = await getProducts({ q: key, sort: 'priceUsd', order: 'asc' });
    assert.equal(result.total, 1); assert.equal(result.items.length, 1); assert.equal(changed, true);
    assert.equal(result.items[0].nameEn, `Catalog ${key}`);
    assert.equal(result.items[0].variants.find((item) => item.id === variantId).priceUsdCents, 2000);
    const dto = mapProduct(result.items[0]);
    assert.equal(dto.variants.representative.priceUsdCents, 2000); assert.equal(dto.variants.representative.stockStatus, 'IN_STOCK');
    assert.equal((await writer.productVariant.findUniqueOrThrow({ where: { id: variantId } })).priceUsdCents, 9900);
  } finally { await Promise.all([reader.$disconnect(), writer.$disconnect()]); }
});
