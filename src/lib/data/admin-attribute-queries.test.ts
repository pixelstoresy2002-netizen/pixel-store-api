import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const virtualModule = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const sourceRoot = new URL('../../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtualModule('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtualModule('export const prisma = globalThis.__adminAttributePrisma;'), shortCircuit: true };
  if (specifier === '@/lib/admin-auth') return { url: virtualModule('export const getAdminAccess = () => globalThis.__adminAttributeAccess();'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, sourceRoot).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) {
    const candidate = new URL(`${specifier}.ts`, context.parentURL);
    if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
} });
let authorization: 'APPROVED' | 'ANONYMOUS' | 'NOT_ALLOWLISTED' = 'APPROVED';
let calls = 0;
const queries: unknown[] = [];
Reflect.set(globalThis, '__adminAttributeAccess', async () => ({ authorization }));
Reflect.set(globalThis, '__adminAttributePrisma', { attributeValue: {
  count: async () => { calls++; return 22; },
  findMany: async (args: unknown) => { calls++; queries.push(args); return [{ id: 'value', valueAr: 'لاسلكي', valueEn: null, attributeDefinition: { id: 'definition', nameAr: 'الاتصال', nameEn: 'Connectivity' } }]; },
} });
const { GET } = await import('../../app/api/admin/attributes/route.ts');

test('attribute reference GET authorizes first and returns paginated canonical pairs in the standard envelope', async () => {
  authorization = 'ANONYMOUS'; calls = 0;
  const denied = await GET(new Request('https://example.test/api/admin/attributes'));
  assert.equal(denied.status, 401); assert.equal((await denied.json()).error.code, 'ADMIN_AUTH_REQUIRED'); assert.equal(calls, 0);
  authorization = 'NOT_ALLOWLISTED';
  assert.equal((await GET(new Request('https://example.test/api/admin/attributes'))).status, 403); assert.equal(calls, 0);
  authorization = 'APPROVED';
  const response = await GET(new Request('https://example.test/api/admin/attributes?page=2&limit=20'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(body.requestId);
  assert.deepEqual(body.data, { items: [{ definitionId: 'definition', valueId: 'value', name: { ar: 'الاتصال', en: 'Connectivity' }, value: { ar: 'لاسلكي', en: null } }], pagination: { page: 2, limit: 20, total: 22, totalPages: 2 } });
  assert.equal((queries[0] as { skip: number }).skip, 20);
});
