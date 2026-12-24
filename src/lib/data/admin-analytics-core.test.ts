import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readAdminAnalytics, type AdminAnalyticsReader } from './admin-analytics-core.ts';

const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const sourceRoot = new URL('../../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__analyticsPrisma;'), shortCircuit: true };
  if (specifier === '@/lib/admin-auth') return { url: virtual('export const getAdminAccess = () => globalThis.__analyticsAccess();'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, sourceRoot).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) {
    const candidate = new URL(`${specifier}.ts`, context.parentURL);
    if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
} });
const now = new Date('2026-12-24T12:00:00.000Z');
const args: unknown[] = [];
const reader: AdminAnalyticsReader = {
  product: { count: async (query) => query ? 3 : 5 },
  customerRequest: { count: async () => 4, groupBy: async () => [{ status: 'NEW', _count: { _all: 3 } }, { status: 'COMPLETED', _count: { _all: 1 } }] },
  offer: { count: async (query) => { args.push(query); return 2; } },
  storeService: { count: async () => 1 },
};
let authorization = 'APPROVED'; let transactions = 0;
Reflect.set(globalThis, '__analyticsAccess', async () => ({ authorization }));
Reflect.set(globalThis, '__analyticsPrisma', { $transaction: async (callback: (tx: AdminAnalyticsReader) => Promise<unknown>, options: unknown) => { transactions++; assert.deepEqual(options, { isolationLevel: 'RepeatableRead' }); return callback(reader); } });
const { GET } = await import('../../app/api/admin/analytics/route.ts');

test('aggregate counts use actual query results, include zero statuses and time boundaries', async () => {
  args.length = 0;
  const data = await readAdminAnalytics(reader, now);
  assert.deepEqual(data, { products: { total: 5, active: 3 }, customerRequests: { total: 4, byStatus: { NEW: 3, CONTACTED: 0, IN_PROGRESS: 0, COMPLETED: 1, CANCELLED: 0 } }, offers: { active: 2 }, services: { active: 1 }, asOf: now.toISOString() });
  assert.deepEqual(args[0], { where: { isEnabled: true, startsAt: { lte: now }, endsAt: { gt: now } } });
});

test('Admin analytics denies unauthorized users before any database read', async () => {
  transactions = 0; authorization = 'ANONYMOUS';
  assert.equal((await GET()).status, 401);
  authorization = 'NOT_ALLOWLISTED'; assert.equal((await GET()).status, 403); assert.equal(transactions, 0);
  authorization = 'APPROVED'; const response = await GET(); assert.equal(response.status, 200); assert.equal(transactions, 1);
  const body = await response.json(); assert.equal(body.data.customerRequests.byStatus.NEW, 3); assert.ok(body.requestId);
});
