import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { adminSettingsUpdateSchema } from '../admin-settings-contract.ts';
import { readSettings, updateSettings, type SettingsReader, type SettingsRecord } from './admin-settings-core.ts';

const id = '550e8400-e29b-41d4-a716-446655440000';
const updatedAt = new Date('2026-12-24T12:00:00.000Z');
const base: SettingsRecord = { id, storeNameAr: 'متجر', storeNameEn: 'Store', storeDescriptionAr: null, storeDescriptionEn: null, usdToSypRate: 10000, phone: null, whatsapp: null, email: null, addressAr: null, addressEn: null, facebook: null, instagram: null, createdAt: updatedAt, updatedAt };

test('settings validate rates, URLs, nullability and nonempty updates', () => {
  const input = { id, expectedUpdatedAt: updatedAt.toISOString() };
  for (const body of [{ ...input }, { ...input, usdToSypRate: 0 }, { ...input, usdToSypRate: 1.5 }, { ...input, facebook: 'javascript:alert(1)' }, { ...input, instagram: 'not-a-url' }, { ...input, whatsapp: '' }]) assert.equal(adminSettingsUpdateSchema.safeParse(body).success, false);
  assert.equal(adminSettingsUpdateSchema.safeParse({ ...input, usdToSypRate: 42, instagram: 'https://example.test/store', phone: null }).success, true);
});

test('singleton update is conditional, preserves omitted fields, and refuses multiple rows or stale versions', async () => {
  const writes: unknown[] = []; let rows = [base];
  const db: SettingsReader = { siteSettings: { findMany: async () => rows, updateMany: async (args) => { writes.push(args); return { count: 1 }; } } };
  const input = adminSettingsUpdateSchema.parse({ id, expectedUpdatedAt: updatedAt.toISOString(), usdToSypRate: 20000 });
  assert.equal((await updateSettings(db, input)).kind, 'found');
  assert.deepEqual(writes[0], { where: { id, updatedAt }, data: { usdToSypRate: 20000 } });
  assert.deepEqual(await updateSettings(db, { ...input, expectedUpdatedAt: '2020-01-01T00:00:00.000Z' }), { kind: 'conflict' });
  rows = [base, { ...base, id: 'another' }]; assert.deepEqual(await readSettings(db), { kind: 'conflict' });
  assert.deepEqual(await updateSettings(db, input), { kind: 'conflict' });
  rows = []; assert.deepEqual(await readSettings(db), { kind: 'not-found' });
  assert.equal(writes.length, 1);
});

const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const sourceRoot = new URL('../../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__settingsPrisma;'), shortCircuit: true };
  if (specifier === '@/lib/admin-auth') return { url: virtual('export const getAdminAccess = () => globalThis.__settingsAccess();'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, sourceRoot).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
let authorization = 'ANONYMOUS'; let reads = 0;
Reflect.set(globalThis, '__settingsAccess', async () => ({ authorization }));
Reflect.set(globalThis, '__settingsPrisma', { $transaction: async (fn: (db: SettingsReader) => Promise<unknown>, options: unknown) => { reads++; assert.deepEqual(options, { isolationLevel: 'Serializable' }); return fn({ siteSettings: { findMany: async () => [base], updateMany: async () => ({ count: 1 }) } }); } });
const { GET, PATCH } = await import('../../app/api/admin/settings/route.ts');

test('settings route denies anonymous and forbidden users and untrusted mutation origins before DB access', async () => {
  reads = 0; authorization = 'ANONYMOUS';
  assert.equal((await GET(new Request('https://example.test/api/admin/settings'))).status, 401);
  authorization = 'NOT_ALLOWLISTED'; assert.equal((await GET(new Request('https://example.test/api/admin/settings'))).status, 403);
  authorization = 'APPROVED'; assert.equal((await PATCH(new Request('https://example.test/api/admin/settings', { method: 'PATCH', headers: { origin: 'https://untrusted.invalid' }, body: '{}' }))).status, 403);
  assert.equal(reads, 0);
  const result = await GET(new Request('https://example.test/api/admin/settings')); assert.equal(result.status, 200);
  const body = await result.json(); assert.equal(body.data.item.usdToSypRate, 10000); assert.ok(body.requestId);
});
