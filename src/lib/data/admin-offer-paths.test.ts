import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const sourceRoot = new URL('../../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__offerPrisma;'), shortCircuit: true };
  if (specifier === '@/lib/admin-auth') return { url: virtual('export const getAdminAccess = () => globalThis.__offerAccess();'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, sourceRoot).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
let authorization = 'APPROVED'; let reads = 0;
Reflect.set(globalThis, '__offerAccess', async () => ({ authorization }));
Reflect.set(globalThis, '__offerPrisma', { $transaction: async (fn: (tx: unknown) => Promise<unknown>) => { reads++; return fn({ offer: { count: async () => 0, findMany: async () => [] } }); } });
const { GET, POST } = await import('../../app/api/admin/offers/route.ts');

test('offer route denies anonymous, forbidden and untrusted requests before persistence', async () => {
  reads = 0; authorization = 'ANONYMOUS'; assert.equal((await GET(new Request('https://example.test'))).status, 401);
  authorization = 'NOT_ALLOWLISTED'; assert.equal((await GET(new Request('https://example.test'))).status, 403);
  authorization = 'APPROVED'; assert.equal((await POST(new Request('https://example.test', { method: 'POST', headers: { origin: 'https://untrusted.invalid' }, body: '{}' }))).status, 403);
  assert.equal((await GET(new Request('https://example.test?state=WRONG'))).status, 400);
  assert.equal(reads, 0);
  const response = await GET(new Request('https://example.test?state=ACTIVE')); assert.equal(response.status, 200); assert.equal((await response.json()).data.pagination.total, 0);
});
