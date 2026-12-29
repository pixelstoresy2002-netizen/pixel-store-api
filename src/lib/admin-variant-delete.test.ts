import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const root = new URL('../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__variantDeletePrisma;'), shortCircuit: true };
  if (specifier === '@/lib/admin-auth') return { url: virtual('export const getAdminAccess = () => globalThis.__variantDeleteAccess();'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, root).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
const productId = '550e8400-e29b-41d4-a716-446655440000', id = '550e8400-e29b-41d4-a716-446655440001';
const updatedAt = new Date('2026-12-24T10:00:00.000Z');
let authorization = 'APPROVED', active = false, historic = 0, belongs = true, writes = 0;
const tx = {
  $queryRaw: async () => [],
  product: { findUnique: async () => ({ id: productId, updatedAt }), updateMany: async () => { writes++; return { count: 1 }; } },
  productVariant: { findUnique: async () => ({ id, productId: belongs ? productId : id, isActive: active }), deleteMany: async () => { writes++; return { count: 1 }; } },
  customerRequest: { count: async () => historic },
};
Reflect.set(globalThis, '__variantDeletePrisma', { $transaction: async (fn: (tx: unknown) => Promise<unknown>, options: unknown) => { assert.deepEqual(options, { isolationLevel: 'ReadCommitted' }); return fn(tx); } });
Reflect.set(globalThis, '__variantDeleteAccess', async () => ({ authorization }));
process.env.ADMIN_ALLOWED_ORIGINS = 'https://admin.example.test';
const { DELETE } = await import('../app/api/admin/products/variants/route.ts');
const body = { id, productId, expectedUpdatedAt: updatedAt.toISOString() };
const request = (data = body, origin = 'https://admin.example.test') => new Request('https://api.example.test', { method: 'DELETE', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(data) });

test('variant deletion enforces origin, authorization, ownership and parent version', async () => {
  writes = 0; assert.equal((await DELETE(request(body, 'https://evil.example'))).status, 403);
  authorization = 'ANONYMOUS'; assert.equal((await DELETE(request())).status, 401);
  authorization = 'NOT_ALLOWLISTED'; assert.equal((await DELETE(request())).status, 403); authorization = 'APPROVED';
  assert.equal((await DELETE(request({ ...body, expectedUpdatedAt: '2020-01-01T00:00:00.000Z' }))).status, 409);
  belongs = false; assert.equal((await DELETE(request())).status, 404); belongs = true; assert.equal(writes, 0);
});

test('active and historically referenced variants remain archived; eligible variant can be deleted', async () => {
  writes = 0; active = true; let result = await DELETE(request()); assert.equal(result.status, 409); assert.equal((await result.json()).error.code, 'VARIANT_ACTIVE');
  active = false; historic = 1; result = await DELETE(request()); assert.equal(result.status, 409); assert.equal((await result.json()).error.code, 'VARIANT_HISTORICAL_REFERENCE');
  assert.equal(writes, 0); historic = 0; result = await DELETE(request()); assert.equal(result.status, 200); assert.equal((await result.json()).data.id, id); assert.equal(writes, 2);
});
