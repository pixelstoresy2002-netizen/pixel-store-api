import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const root = new URL('../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__mediaDeletePrisma;'), shortCircuit: true };
  if (specifier === '@/lib/admin-auth') return { url: virtual('export const getAdminAccess = () => globalThis.__mediaDeleteAccess();'), shortCircuit: true };
  if (specifier === '@/lib/media-delete-transport') return { url: virtual('export const destroyManagedImage = (...args) => globalThis.__mediaDestroy(...args);'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, root).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
const id = '550e8400-e29b-41d4-a716-446655440000';
const originalTime = new Date('2026-12-24T10:00:00.000Z');
const pendingTime = new Date('2026-12-24T10:01:00.000Z');
const original = { id, updatedAt: originalTime, status: 'READY', publicId: `pixel-store/prelaunch/${id}`, url: `https://res.cloudinary.com/demo/image/upload/v1/pixel-store/prelaunch/${id}.png` };
let item: typeof original | null = { ...original }, authorization = 'APPROVED', reference = false, providerOk = true, providerCalls = 0, ledgerDeleteOk = true;
const managedMedia = {
  findUnique: async () => item,
  updateMany: async () => { if (!item || item.status !== 'READY') return { count: 0 }; item = { ...item, status: 'DELETE_PENDING', updatedAt: pendingTime }; return { count: 1 }; },
  deleteMany: async () => { if (!item || item.status !== 'DELETE_PENDING' || !ledgerDeleteOk) return { count: 0 }; item = null; return { count: 1 }; },
};
const count = { count: async () => reference ? 1 : 0 };
const tx = { managedMedia, productImage: count, serviceImage: count, category: count, brand: count, homepageBanner: count };
Reflect.set(globalThis, '__mediaDeletePrisma', { managedMedia, $transaction: async (fn: (tx: unknown) => Promise<unknown>, options: unknown) => { assert.deepEqual(options, { isolationLevel: 'Serializable' }); return fn(tx); } });
Reflect.set(globalThis, '__mediaDeleteAccess', async () => ({ authorization }));
Reflect.set(globalThis, '__mediaDestroy', async () => { providerCalls++; return providerOk; });
Object.assign(process.env, { ADMIN_ALLOWED_ORIGINS: 'https://admin.example.test', CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'test-key', CLOUDINARY_API_SECRET: 'test-secret' });
const { DELETE } = await import('../app/api/admin/media/route.ts');
const request = (timestamp = originalTime, origin = 'https://admin.example.test') => new Request('https://api.example.test', { method: 'DELETE', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ id, expectedUpdatedAt: timestamp.toISOString() }) });

test('media deletion rejects untrusted origins, missing session, references and foreign ownership', async () => {
  item = { ...original }; providerCalls = 0; reference = false; authorization = 'APPROVED';
  assert.equal((await DELETE(request(originalTime, 'https://evil.example'))).status, 403);
  authorization = 'ANONYMOUS'; assert.equal((await DELETE(request())).status, 401);
  authorization = 'NOT_ALLOWLISTED'; assert.equal((await DELETE(request())).status, 403);
  authorization = 'APPROVED'; reference = true; assert.equal((await DELETE(request())).status, 409);
  reference = false; item = { ...original, publicId: 'unowned' }; assert.equal((await DELETE(request())).status, 409);
  assert.equal(providerCalls, 0);
});

test('provider failure leaves DELETE_PENDING for an explicit versioned retry', async () => {
  item = { ...original }; providerCalls = 0; reference = false; providerOk = false; ledgerDeleteOk = true; authorization = 'APPROVED';
  let response = await DELETE(request()); assert.equal(response.status, 503); assert.equal((await response.json()).error.code, 'MEDIA_DELETE_PENDING');
  assert.equal(item?.status, 'DELETE_PENDING');
  providerOk = true; assert.equal((await DELETE(request())).status, 409);
  response = await DELETE(request(pendingTime)); assert.equal(response.status, 200); assert.equal((await response.json()).data.id, id);
  assert.equal(item, null); assert.equal(providerCalls, 2); assert.equal((await DELETE(request())).status, 404);
});

test('ledger failure after provider deletion keeps a retryable pending record', async () => {
  item = { ...original }; providerCalls = 0; reference = false; providerOk = true; ledgerDeleteOk = false; authorization = 'APPROVED';
  let response = await DELETE(request()); assert.equal(response.status, 503); assert.equal((await response.json()).error.code, 'MEDIA_DELETE_PENDING');
  assert.equal(item?.status, 'DELETE_PENDING');
  ledgerDeleteOk = true; response = await DELETE(request(pendingTime)); assert.equal(response.status, 200); assert.equal(providerCalls, 2);
});
