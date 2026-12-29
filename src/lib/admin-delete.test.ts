import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const root = new URL('../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__deletePrisma;'), shortCircuit: true };
  if (specifier === '@/lib/admin-auth') return { url: virtual('export const getAdminAccess = () => globalThis.__deleteAccess();'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, root).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
const id = '550e8400-e29b-41d4-a716-446655440000';
const updatedAt = new Date('2026-12-24T10:00:00.000Z');
let authorization = 'APPROVED', exists = true, refs = 0, writes = 0, conflict = false;
const model = {
  findUnique: async () => exists ? { id, updatedAt } : null,
  count: async () => refs,
  deleteMany: async (args: { where: { id: string; updatedAt: Date } }) => { assert.equal(args.where.id, id); assert.equal(args.where.updatedAt.toISOString(), updatedAt.toISOString()); writes++; return { count: conflict ? 0 : 1 }; },
};
const tx = { product: model, category: model, brand: model, useCaseTag: model, offer: model, homepageBanner: model, storeService: model, customerRequest: model };
Reflect.set(globalThis, '__deleteAccess', async () => ({ authorization }));
Reflect.set(globalThis, '__deletePrisma', { $transaction: async (fn: (tx: unknown) => Promise<unknown>, options: unknown) => { assert.deepEqual(options, { isolationLevel: 'Serializable' }); return fn(tx); } });
process.env.ADMIN_ALLOWED_ORIGINS = 'https://admin.example.test';
const products = await import('../app/api/admin/products/route.ts');
const offers = await import('../app/api/admin/offers/route.ts');
const banners = await import('../app/api/admin/banners/route.ts');
const services = await import('../app/api/admin/services/route.ts');
const requests = await import('../app/api/admin/customer-requests/route.ts');
const taxonomy = await import('../app/api/admin/taxonomy/[kind]/route.ts');
const body = { id, expectedUpdatedAt: updatedAt.toISOString() };
const request = (value: unknown = body, origin = 'https://admin.example.test') => new Request('https://api.example.test', { method: 'DELETE', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(value) });
const context = (kind: string) => ({ params: Promise.resolve({ kind }) });

test('DELETE blocks untrusted origin, anonymous and non-allowlisted administrators before writes', async () => {
  writes = 0; authorization = 'APPROVED'; assert.equal((await products.DELETE(request(body, 'https://evil.example'))).status, 403);
  authorization = 'ANONYMOUS'; assert.equal((await products.DELETE(request())).status, 401);
  authorization = 'NOT_ALLOWLISTED'; assert.equal((await products.DELETE(request())).status, 403);
  assert.equal(writes, 0); authorization = 'APPROVED';
});

test('DELETE validates input, checks versions and reports repeat deletion and concurrent conflict', async () => {
  writes = 0; exists = true; conflict = false;
  assert.equal((await products.DELETE(request({ id }))).status, 400);
  assert.equal((await products.DELETE(request({ ...body, expectedUpdatedAt: '2020-01-01T00:00:00.000Z' }))).status, 409);
  exists = false; assert.equal((await products.DELETE(request())).status, 404);
  exists = true; conflict = true; assert.equal((await products.DELETE(request())).status, 409);
  conflict = false;
});

test('actual DELETE handlers dispatch each eligible resource and retain response envelope', async () => {
  exists = true; refs = 0; writes = 0;
  for (const handler of [products.DELETE, offers.DELETE, banners.DELETE, services.DELETE, requests.DELETE]) {
    const response = await handler(request()); assert.equal(response.status, 200); assert.equal((await response.json()).data.id, id);
  }
  for (const kind of ['categories', 'brands', 'use-case-tags']) assert.equal((await taxonomy.DELETE(request(), context(kind))).status, 200);
  assert.equal((await taxonomy.DELETE(request(), context('invalid'))).status, 404);
  assert.equal(writes, 8);
});

test('category and brand references block removal; tag associations do not', async () => {
  exists = true; refs = 1; writes = 0;
  for (const kind of ['categories', 'brands']) { const response = await taxonomy.DELETE(request(), context(kind)); assert.equal(response.status, 409); assert.equal((await response.json()).error.code, 'RESOURCE_REFERENCED'); }
  assert.equal(writes, 0); assert.equal((await taxonomy.DELETE(request(), context('use-case-tags'))).status, 200);
  refs = 0;
});
