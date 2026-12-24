import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const root = new URL('../../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__mediaPrisma;'), shortCircuit: true };
  if (specifier === '@/lib/admin-auth') return { url: virtual('export const getAdminAccess = () => globalThis.__mediaAccess();'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, root).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
let authorization = 'ANONYMOUS'; let databaseCalls = 0;
Reflect.set(globalThis, '__mediaAccess', async () => ({ authorization }));
Reflect.set(globalThis, '__mediaPrisma', { managedMedia: { create: async () => { databaseCalls++; }, updateMany: async () => { databaseCalls++; return { count: 1 }; } }, $transaction: async () => { databaseCalls++; } });
const { GET, POST } = await import('../../app/api/admin/media/route.ts');
test('media route denies unauthorized access and rejects untrusted origin before DB or upload', async () => {
  const previous = process.env.ADMIN_ALLOWED_ORIGINS;
  try {
    process.env.ADMIN_ALLOWED_ORIGINS = 'https://admin.example.test'; databaseCalls = 0;
    assert.equal((await GET(new Request('https://example.test'))).status, 401);
    authorization = 'NOT_ALLOWLISTED'; assert.equal((await GET(new Request('https://example.test'))).status, 403);
    authorization = 'APPROVED'; assert.equal((await POST(new Request('https://example.test', { method: 'POST', headers: { origin: 'https://untrusted.invalid' }, body: '{}' }))).status, 403);
    assert.equal(databaseCalls, 0);
  } finally { if (previous === undefined) delete process.env.ADMIN_ALLOWED_ORIGINS; else process.env.ADMIN_ALLOWED_ORIGINS = previous; }
});
test('media route fails before ledger writes when Cloudinary is unconfigured', async () => {
  const keys = ['ADMIN_ALLOWED_ORIGINS', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const;
  const before = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    process.env.ADMIN_ALLOWED_ORIGINS = 'https://admin.example.test';
    for (const key of keys.slice(1)) delete process.env[key];
    authorization = 'APPROVED'; databaseCalls = 0;
    const form = new FormData();
    form.set('file', new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])], { type: 'image/png' }), 'sample.png');
    const response = await POST(new Request('https://example.test', { method: 'POST', headers: { origin: 'https://admin.example.test' }, body: form }));
    assert.equal(response.status, 503); assert.equal((await response.json()).error.code, 'MEDIA_NOT_CONFIGURED'); assert.equal(databaseCalls, 0);
  } finally {
    for (const key of keys) { if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key]; }
  }
});
test('media route reserves and completes an authenticated multipart upload using a mocked provider', async () => {
  const keys = ['ADMIN_ALLOWED_ORIGINS', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const;
  const before = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  try {
    Object.assign(process.env, { ADMIN_ALLOWED_ORIGINS: 'https://admin.example.test', CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'example-key', CLOUDINARY_API_SECRET: 'example-secret' });
    authorization = 'APPROVED'; databaseCalls = 0;
    globalThis.fetch = async (_input, init) => {
      const publicId = (init?.body as FormData).get('public_id');
      assert.equal(typeof publicId, 'string');
      return Response.json({ public_id: publicId, secure_url: `https://res.cloudinary.com/demo/image/upload/v1/${publicId}.png` });
    };
    const form = new FormData();
    form.set('file', new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])], { type: 'image/png' }), 'sample.png');
    const response = await POST(new Request('https://example.test', { method: 'POST', headers: { origin: 'https://admin.example.test' }, body: form }));
    assert.equal(response.status, 201); assert.equal(databaseCalls, 2);
    const body = await response.json(); assert.match(body.data.item.publicId, /^pixel-store\/prelaunch\//u);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of keys) { if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key]; }
  }
});
