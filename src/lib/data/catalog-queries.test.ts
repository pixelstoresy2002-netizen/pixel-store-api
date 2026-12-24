import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import type { ProductRecord } from './design-adapters.ts';

const virtualModule = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const sourceRoot = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'server-only') return { url: virtualModule('export {};'), shortCircuit: true };
    if (specifier === '@/lib/prisma') return { url: virtualModule('export const prisma = globalThis.__catalogQueryTestPrisma;'), shortCircuit: true };
    if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, sourceRoot).href, shortCircuit: true };
    if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

type StockStatus = ProductRecord['stockStatus'];
type CandidateVariant = { id: string; value: string; priceUsdCents: number; stockStatus: StockStatus; isActive: boolean; sortOrder: number };
type Candidate = {
  id: string; sku: string; nameAr: string; nameEn: string | null; priceUsdCents: number;
  stockStatus: StockStatus; variantAxisName: string | null; isFeatured: boolean; sortOrder: number;
  createdAt: Date; updatedAt: Date; variants: CandidateVariant[];
  offers?: Array<{ priceUsdCents: number }>;
};

const day = (number: number) => new Date(`2026-12-${String(number).padStart(2, '0')}T00:00:00.000Z`);
const candidate = (id: string, overrides: Partial<Candidate> = {}): Candidate => ({
  id, sku: `SKU-${id}`, nameAr: `منتج ${id}`, nameEn: `Product ${id}`,
  priceUsdCents: 1_000, stockStatus: 'IN_STOCK', variantAxisName: null,
  isFeatured: false, sortOrder: 0, createdAt: day(1), updatedAt: day(1), variants: [], ...overrides,
});
const variant = (id: string, priceUsdCents: number, stockStatus: StockStatus, isActive = true): CandidateVariant => ({
  id, value: id, priceUsdCents, stockStatus, isActive, sortOrder: 0,
});
const detail = (item: Candidate): ProductRecord => ({
  ...item, slug: `product-${item.id}`, descriptionAr: 'وصف', descriptionEn: 'Description',
  condition: 'NEW', isBestSeller: false, isNewArrival: false, isActive: true, extraSpecs: null,
  category: { slug: 'accessories', parent: null }, brand: { slug: 'pixel' }, useCaseTags: [],
  laptopSpecs: null, images: [{ url: `https://images.example/${item.id}`, sortOrder: 0 }], attributes: [],
  variants: item.variants.map((value) => ({ ...value, image: null })),
});

const calls = { stageOne: [] as unknown[], stageTwo: [] as unknown[], attributes: [] as unknown[] };
let candidates: Candidate[] = [];
let details: ProductRecord[] = [];
const prismaMock = {
  product: {
    findMany: async (args: unknown) => {
      if (typeof args === 'object' && args !== null && 'select' in args) {
        calls.stageOne.push(args);
        return candidates;
      }
      if (typeof args === 'object' && args !== null && 'include' in args && 'where' in args) {
        calls.stageTwo.push(args);
        const ids = (args.where as { id: { in: string[] } }).id.in;
        // Prisma does not guarantee the same row order as the first-stage list.
        return details.filter((item) => ids.includes(item.id)).reverse();
      }
      throw new Error('Unexpected product query');
    },
  },
  attributeDefinition: { findMany: async (args: unknown) => { calls.attributes.push(args); return []; } },
};
const transactionOptions: unknown[] = [];
Reflect.set(globalThis, '__catalogQueryTestPrisma', { ...prismaMock, $transaction: async (callback: (tx: typeof prismaMock) => Promise<unknown>, options: unknown) => { transactionOptions.push(options); return callback(prismaMock); } });

const { getProducts } = await import('./catalog-queries.ts');
const { mapProduct } = await import('./design-adapters.ts');
const { GET } = await import('../../app/api/catalog/route.ts');

function reset(items: Candidate[]) {
  candidates = items;
  details = items.map(detail);
  calls.stageOne.length = 0; calls.stageTwo.length = 0; calls.attributes.length = 0;
}

function returnedIds(items: ProductRecord[]) { return items.map((item) => item.id); }

test('offer-only catalog excludes invalid discounts and variant product offers', async () => {
  reset([
    candidate('valid', { priceUsdCents: 1000, offers: [{ priceUsdCents: 900 }] }),
    candidate('invalid', { priceUsdCents: 1000, offers: [{ priceUsdCents: 1000 }] }),
    candidate('variant', { priceUsdCents: 1000, variantAxisName: 'Size', variants: [variant('v', 1000, 'IN_STOCK')], offers: [{ priceUsdCents: 900 }] }),
  ]);
  const result = await getProducts({ onlyOffers: true });
  assert.equal(result.total, 1);
  assert.deepEqual(returnedIds(result.items), ['valid']);
});

test('two stages keep heavy relations on selected IDs and restore sorted page order with accurate counts', async () => {
  reset([
    candidate('d', { priceUsdCents: 4_000, stockStatus: 'OUT_OF_STOCK' }),
    candidate('c', { priceUsdCents: 3_000 }),
    candidate('a', { priceUsdCents: 1_000 }),
    candidate('b', { priceUsdCents: 2_000 }),
  ]);
  const input = { availability: 'IN_STOCK' as const, minPriceUsdCents: 1_500, sort: 'priceUsd' as const, order: 'asc' as const, limit: 2 };
  const result = await getProducts(input);
  assert.deepEqual({ total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages }, { total: 2, page: 1, limit: 2, totalPages: 1 });
  assert.deepEqual(returnedIds(result.items), ['b', 'c']);
  assert.deepEqual(transactionOptions.at(-1), { isolationLevel: 'RepeatableRead' });
  assert.equal(calls.stageOne.length, 1);
  const first = calls.stageOne[0] as { select: Record<string, unknown>; include?: unknown; take: number; orderBy: unknown };
  assert.deepEqual(Object.keys(first.select).sort(), ['createdAt', 'id', 'isFeatured', 'nameAr', 'nameEn', 'priceUsdCents', 'sku', 'sortOrder', 'stockStatus', 'updatedAt', 'variantAxisName', 'variants']);
  assert.deepEqual(first.select.variants, { select: { id: true, value: true, priceUsdCents: true, stockStatus: true, isActive: true, sortOrder: true } });
  assert.equal(first.include, undefined);
  assert.equal(first.take, 10_001);
  assert.deepEqual(first.orderBy, { id: 'asc' });
  assert.equal(calls.stageTwo.length, 1);
  const second = calls.stageTwo[0] as { where: unknown; include: Record<string, unknown>; select?: unknown };
  assert.deepEqual(second.where, { id: { in: ['b', 'c'] } });
  assert.equal(second.select, undefined);
  for (const relation of ['category', 'brand', 'useCaseTags', 'laptopSpecs', 'variants', 'images', 'attributes']) {
    assert.ok(relation in second.include, `${relation} should be hydrated only for the page`);
  }
  const pageTwo = await getProducts({ ...input, page: 2, limit: 1 });
  assert.deepEqual({ ids: returnedIds(pageTwo.items), total: pageTwo.total, totalPages: pageTwo.totalPages }, { ids: ['c'], total: 2, totalPages: 2 });
  assert.deepEqual((calls.stageTwo[1] as { where: unknown }).where, { id: { in: ['c'] } });
});

test('name, SKU, creation, update, featured and price sorts use stable ID ties', async () => {
  reset([
    candidate('c', { nameEn: 'Bravo', sku: 'SKU-A', priceUsdCents: 2_000, createdAt: day(2), updatedAt: day(2), isFeatured: true, sortOrder: 1 }),
    candidate('a', { nameEn: 'Charlie', sku: 'SKU-B', priceUsdCents: 3_000, createdAt: day(3), updatedAt: day(1), sortOrder: 2 }),
    candidate('b', { nameEn: 'Alpha', sku: 'SKU-C', priceUsdCents: 1_000, createdAt: day(1), updatedAt: day(3), isFeatured: true, sortOrder: 0 }),
  ]);
  const scenarios = [
    { sort: 'name', order: 'asc', ids: ['b', 'c', 'a'] },
    { sort: 'name', order: 'desc', ids: ['a', 'c', 'b'] },
    { sort: 'sku', order: 'asc', ids: ['c', 'a', 'b'] },
    { sort: 'sku', order: 'desc', ids: ['b', 'a', 'c'] },
    { sort: 'createdAt', order: 'asc', ids: ['b', 'c', 'a'] },
    { sort: 'createdAt', order: 'desc', ids: ['a', 'c', 'b'] },
    { sort: 'updatedAt', order: 'asc', ids: ['a', 'c', 'b'] },
    { sort: 'updatedAt', order: 'desc', ids: ['b', 'c', 'a'] },
    { sort: 'priceUsd', order: 'asc', ids: ['b', 'c', 'a'] },
    { sort: 'priceUsd', order: 'desc', ids: ['a', 'c', 'b'] },
    { sort: 'featured', order: 'desc', ids: ['b', 'c', 'a'] },
    { sort: 'featured', order: 'asc', ids: ['a', 'b', 'c'] },
  ] as const;
  for (const scenario of scenarios) {
    const result = await getProducts({ sort: scenario.sort, order: scenario.order, limit: 3 });
    assert.deepEqual(returnedIds(result.items), scenario.ids, `${scenario.sort} ${scenario.order}`);
  }
  reset([candidate('b', { nameEn: 'Same' }), candidate('a', { nameEn: 'Same' })]);
  assert.deepEqual(returnedIds((await getProducts({ sort: 'name', order: 'asc' })).items), ['a', 'b']);
  assert.deepEqual(returnedIds((await getProducts({ sort: 'name', order: 'desc' })).items), ['a', 'b']);
  assert.deepEqual(returnedIds((await getProducts({ sort: 'featured', order: 'desc' })).items), ['a', 'b']);
});

test('representative pricing and availability drive filters for variant and simple families', async () => {
  reset([
    candidate('request', { variantAxisName: 'Capacity', priceUsdCents: 9_000, variants: [variant('out', 500, 'OUT_OF_STOCK'), variant('on-request', 800, 'ON_REQUEST'), variant('archived', 100, 'IN_STOCK', false)] }),
    candidate('unavailable', { variantAxisName: 'Capacity', priceUsdCents: 9_000, variants: [variant('out-2', 1_500, 'OUT_OF_STOCK'), variant('out-1', 1_000, 'OUT_OF_STOCK'), variant('archived', 100, 'IN_STOCK', false)] }),
    candidate('simple', { priceUsdCents: 700, stockStatus: 'IN_STOCK' }),
    candidate('mixed', { variantAxisName: 'Capacity', priceUsdCents: 9_000, variants: [variant('on-request', 800, 'ON_REQUEST'), variant('stock', 1_200, 'IN_STOCK'), variant('archived', 100, 'IN_STOCK', false)] }),
  ]);
  const all = await getProducts({ sort: 'priceUsd', order: 'asc' });
  assert.deepEqual(returnedIds(all.items), ['simple', 'mixed', 'request', 'unavailable']);
  const publicItems = all.items.map(mapProduct);
  assert.deepEqual(publicItems.map((item) => [item.id, item.priceUsd, item.availability]), [
    ['simple', 7, 'IN_STOCK'], ['mixed', 8, 'IN_STOCK'], ['request', 8, 'ON_REQUEST'], ['unavailable', 10, 'OUT_OF_STOCK'],
  ]);
  assert.deepEqual(publicItems.find((item) => item.id === 'request')?.variants.representative, { priceUsdCents: 800, stockStatus: 'ON_REQUEST', hasAvailableVariant: true });
  assert.deepEqual(publicItems.find((item) => item.id === 'unavailable')?.variants.representative, { priceUsdCents: 1_000, stockStatus: 'OUT_OF_STOCK', hasAvailableVariant: false });
  assert.deepEqual(returnedIds((await getProducts({ availability: 'ON_REQUEST', maxPriceUsdCents: 900 })).items), ['request']);
  assert.deepEqual(returnedIds((await getProducts({ availability: 'OUT_OF_STOCK', maxPriceUsdCents: 1_100 })).items), ['unavailable']);
  assert.deepEqual(returnedIds((await getProducts({ availability: 'IN_STOCK', maxPriceUsdCents: 900, sort: 'priceUsd', order: 'asc' })).items), ['simple', 'mixed']);
});

test('attribute filters retain OR values within a definition and AND across definitions', async () => {
  reset([candidate('matching')]);
  const definitionOne = '550e8400-e29b-41d4-a716-446655440011';
  const definitionTwo = '550e8400-e29b-41d4-a716-446655440014';
  const valueOne = '550e8400-e29b-41d4-a716-446655440012';
  const valueTwo = '550e8400-e29b-41d4-a716-446655440013';
  const result = await getProducts({ attributeFilters: [
    { definitionId: definitionOne, valueId: valueTwo }, { definitionId: definitionOne, valueId: valueOne },
    { definitionId: definitionTwo, valueId: valueOne },
  ] });
  assert.equal(result.total, 1);
  const where = (calls.stageOne[0] as { where: unknown }).where;
  assert.deepEqual(where, { isActive: true, category: { isActive: true }, brand: { isActive: true }, AND: [
    { attributes: { some: { attributeDefinitionId: definitionOne, attributeValueId: { in: [valueOne, valueTwo] } } } },
    { attributes: { some: { attributeDefinitionId: definitionTwo, attributeValueId: { in: [valueOne] } } } },
  ] });
  const facets = calls.attributes[0] as { where: { productAttributes: { some: { product: unknown } } }; select: { values: { where: { productAttributes: { some: { product: unknown } } } } } };
  assert.deepEqual(facets.where.productAttributes.some.product, where);
  assert.deepEqual(facets.select.values.where.productAttributes.some.product, where);
});

test('catalog keeps category and brand visibility when combining Customer filters', async () => {
  reset([candidate('visible')]);
  await getProducts({ categorySlug: 'laptops', brandSlugs: ['pixel'], q: 'gaming', attributeFilters: [
    { definitionId: '550e8400-e29b-41d4-a716-446655440011', valueId: '550e8400-e29b-41d4-a716-446655440012' },
  ] });
  const where = (calls.stageOne[0] as { where: Record<string, unknown> }).where;
  assert.deepEqual(where.category, { isActive: true, OR: [{ slug: 'laptops' }, { parent: { is: { slug: 'laptops' } } }] });
  assert.deepEqual(where.brand, { isActive: true, slug: { in: ['pixel'] } });
  assert.equal(where.isActive, true);
  assert.equal((where.AND as unknown[]).length, 1);
});

test('10,000-family bound fails closed before detail reads or pagination output', async () => {
  reset(Array.from({ length: 10_001 }, (_, index) => candidate(`family-${index}`)));
  await assert.rejects(() => getProducts({ page: 2 }), /Catalog family scan limit exceeded/);
  assert.equal(calls.stageOne.length, 1);
  assert.equal(calls.stageTwo.length, 0);
  assert.equal(calls.attributes.length, 0);
  const response = await GET(new Request('https://api.example.test/api/catalog?page=2'));
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('x-request-id'), body.requestId);
  assert.deepEqual(body.error, { code: 'CATALOG_UNAVAILABLE', message: 'Catalog data is temporarily unavailable.' });
  assert.equal(body.data, undefined);
  assert.equal(calls.stageTwo.length, 0);
});
