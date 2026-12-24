import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const sourceRoot = new URL('../../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__taxonomyPrisma;'), shortCircuit: true };
  if (specifier === '@/lib/admin-auth') return { url: virtual('export const getAdminAccess = () => globalThis.__taxonomyAccess();'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, sourceRoot).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
let authorization = 'APPROVED'; let transactions = 0; const calls: unknown[] = [];
const model = { count: async (args: unknown) => { calls.push(args); return 21; }, findMany: async (args: unknown) => { calls.push(args); return [{ id: 'one', slug: 'demo', isActive: false, categories: [{ id: 'category-a' }] }]; } };
Reflect.set(globalThis, '__taxonomyAccess', async () => ({ authorization }));
Reflect.set(globalThis, '__taxonomyPrisma', { $transaction: async (fn: (tx: unknown) => Promise<unknown>, options: unknown) => { transactions++; assert.deepEqual(options, { isolationLevel: 'RepeatableRead' }); return fn({ category: model, brand: model, useCaseTag: model }); } });
const { GET, POST } = await import('../../app/api/admin/taxonomy/[kind]/route.ts');
const context = (kind: string) => ({ params: Promise.resolve({ kind }) });

test('taxonomy lists are protected and unknown kinds fail before database access', async () => {
  transactions = 0; authorization = 'ANONYMOUS';
  assert.equal((await GET(new Request('https://example.test'), context('categories'))).status, 401);
  authorization = 'NOT_ALLOWLISTED'; assert.equal((await GET(new Request('https://example.test'), context('brands'))).status, 403);
  authorization = 'APPROVED'; assert.equal((await GET(new Request('https://example.test'), context('wrong'))).status, 404);
  assert.equal(transactions, 0);
});

test('taxonomy reads include inactive records and stable bounded pages for all three kinds', async () => {
  authorization = 'APPROVED';
  for (const kind of ['categories', 'brands', 'use-case-tags']) {
    calls.length = 0;
    const response = await GET(new Request('https://example.test?page=2&limit=20&active=false&q=demo'), context(kind));
    assert.equal(response.status, 200); const body = await response.json();
    if (kind === 'use-case-tags') assert.deepEqual(body.data.items[0].categoryIds, ['category-a']);
    assert.equal(body.data.kind, kind); assert.deepEqual(body.data.pagination, { page: 2, limit: 20, total: 21, totalPages: 2 });
    const args = calls[1] as { where: { isActive: boolean }; skip: number; take: number; orderBy: unknown };
    assert.equal(args.where.isActive, false); assert.equal(args.skip, 20); assert.equal(args.take, 20);
    assert.deepEqual(args.orderBy, [{ sortOrder: 'asc' }, { id: 'asc' }]);
  }
});

test('taxonomy mutations reject untrusted origins and anonymous users before database access', async () => {
  const previous = process.env.ADMIN_ALLOWED_ORIGINS;
  try {
    process.env.ADMIN_ALLOWED_ORIGINS = 'https://admin.example.test'; transactions = 0;
    authorization = 'APPROVED';
    assert.equal((await POST(new Request('https://example.test', { method: 'POST', headers: { origin: 'https://untrusted.invalid' }, body: '{}' }), context('categories'))).status, 403);
    authorization = 'ANONYMOUS';
    assert.equal((await POST(new Request('https://example.test', { method: 'POST', headers: { origin: 'https://admin.example.test' }, body: '{}' }), context('categories'))).status, 401);
    assert.equal(transactions, 0);
  } finally { if (previous === undefined) delete process.env.ADMIN_ALLOWED_ORIGINS; else process.env.ADMIN_ALLOWED_ORIGINS = previous; }
});
