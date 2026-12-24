import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const root = new URL('../../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__offerContentPrisma;'), shortCircuit: true };
  if (specifier === './catalog-queries') return { url: virtual('export const getBrands=()=>[]; export const getCategoryHierarchy=()=>[]; export const getProducts=()=>({items:[]}); export const getUseCaseTags=()=>[];'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, root).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
const calls: unknown[] = [];
Reflect.set(globalThis, '__offerContentPrisma', { offer: { findMany: async (args: unknown) => { calls.push(args); return [{ priceUsdCents: 900, product: { priceUsdCents: 1000 } }, { priceUsdCents: 1000, product: { priceUsdCents: 1000 } }, { priceUsdCents: 1100, product: { priceUsdCents: 1000 } }]; } } });
const { getPublicContent } = await import('./public-content-queries.ts');
test('public offers exclude variant products at query and invalid discounts after selection', async () => {
  const result = await getPublicContent(['offers']);
  assert.deepEqual(result.offers, [{ priceUsdCents: 900, product: { priceUsdCents: 1000 } }]);
  assert.equal((calls[0] as { where: { product: { variantAxisName: null } } }).where.product.variantAxisName, null);
});
