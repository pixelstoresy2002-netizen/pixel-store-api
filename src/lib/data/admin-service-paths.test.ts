import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { adminServiceCreateSchema, adminServiceUpdateSchema } from '../admin-service-contract.ts';
const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const sourceRoot = new URL('../../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__servicePrisma;'), shortCircuit: true };
  if (specifier === '@/lib/admin-auth') return { url: virtual('export const getAdminAccess = () => globalThis.__serviceAccess();'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, sourceRoot).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
const id = '550e8400-e29b-41d4-a716-446655440000';
const time = new Date('2026-12-24T10:00:00.000Z');
const imageId = '550e8400-e29b-41d4-a716-446655440001', mediaId = '550e8400-e29b-41d4-a716-446655440002';
const item = { id, slug: 'sample-service', nameAr: 'خدمة', nameEn: 'Service', descriptionAr: 'وصف', descriptionEn: 'Description', shortDescriptionAr: null, shortDescriptionEn: null, highlights: null, workflowSteps: null, isActive: false, isFeatured: false, sortOrder: 0, createdAt: time, updatedAt: time, images: [] };
let authorization = 'APPROVED'; const writes: unknown[] = [];
const service = { count: async () => 1, findMany: async () => [item], create: async (args: unknown) => { writes.push(args); return item; }, findUnique: async () => item, updateMany: async (args: unknown) => { writes.push(args); return { count: 1 }; } };
const galleryOps: unknown[] = [];
const serviceImage = { findMany: async () => [{ id: imageId, serviceId: id, sortOrder: 0 }], deleteMany: async (args: unknown) => { galleryOps.push(args); return { count: 0 }; }, update: async (args: unknown) => { galleryOps.push(args); }, create: async (args: unknown) => { galleryOps.push(args); } };
let readyMedia = true;
process.env.CLOUDINARY_CLOUD_NAME = 'demo';
const mediaPublicId = `pixel-store/prelaunch/${mediaId}`, mediaUrl = `https://res.cloudinary.com/demo/image/upload/v1/${mediaPublicId}.png`;
const managedMedia = { findMany: async () => readyMedia ? [{ id: mediaId, publicId: mediaPublicId, url: mediaUrl }] : [] };
Reflect.set(globalThis, '__serviceAccess', async () => ({ authorization }));
Reflect.set(globalThis, '__servicePrisma', { storeService: service, $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({ storeService: service, serviceImage, managedMedia }) });
const { GET, POST, PATCH } = await import('../../app/api/admin/services/route.ts');
const body = { slug: 'sample-service', nameAr: 'خدمة', nameEn: 'Service', descriptionAr: 'وصف', descriptionEn: 'Description' };
const req = (method: string, value: unknown) => new Request('https://example.test/api/admin/services', { method, headers: { origin: 'https://admin.example.test', 'content-type': 'application/json' }, body: JSON.stringify(value) });
process.env.ADMIN_ALLOWED_ORIGINS = 'https://admin.example.test';

test('service schemas enforce structured content and optimistic concurrency', () => {
  assert.equal(adminServiceCreateSchema.safeParse({ ...body, highlights: [{ titleAr: 'س', titleEn: 'T', descriptionAr: '', descriptionEn: '' }] }).success, true);
  assert.equal(adminServiceCreateSchema.safeParse({ ...body, workflowSteps: [{ titleAr: 'س' }] }).success, false);
  assert.equal(adminServiceCreateSchema.safeParse({ ...body, highlights: new Array(21).fill({ titleAr: 'س', titleEn: 'T', descriptionAr: '', descriptionEn: '' }) }).success, false);
  assert.equal(adminServiceUpdateSchema.safeParse({ id, isActive: false }).success, false);
});

test('service routes guard access, create inactive by default, and archive without touching gallery', async () => {
  writes.length = 0; authorization = 'ANONYMOUS'; assert.equal((await GET(new Request('https://example.test'))).status, 401);
  authorization = 'NOT_ALLOWLISTED'; assert.equal((await GET(new Request('https://example.test'))).status, 403);
  authorization = 'APPROVED'; assert.equal((await POST(new Request('https://example.test', { method: 'POST', headers: { origin: 'https://untrusted.invalid' }, body: '{}' }))).status, 403);
  assert.equal(writes.length, 0);
  const created = await POST(req('POST', body)); assert.equal(created.status, 201);
  assert.equal((writes[0] as { data: { isActive: boolean } }).data.isActive, false);
  const stale = await PATCH(req('PATCH', { id, expectedUpdatedAt: '2020-01-01T00:00:00.000Z', isActive: false })); assert.equal(stale.status, 409);
  const updated = await PATCH(req('PATCH', { id, expectedUpdatedAt: time.toISOString(), isActive: false })); assert.equal(updated.status, 200);
  assert.deepEqual((writes[1] as { data: unknown }).data, { isActive: false });
  const response = await GET(new Request('https://example.test?page=1&limit=20')); assert.equal(response.status, 200);
  assert.equal((await response.json()).data.pagination.total, 1);
});
test('service gallery rejects foreign image IDs and preserves IDs while attaching managed media', async () => {
  authorization = 'APPROVED'; galleryOps.length = 0;
  const foreign = await PATCH(req('PATCH', { id, expectedUpdatedAt: time.toISOString(), galleryConfiguration: { items: [{ id: mediaId }] } }));
  assert.equal(foreign.status, 400); assert.equal(galleryOps.length, 0);
  const updated = await PATCH(req('PATCH', { id, expectedUpdatedAt: time.toISOString(), galleryConfiguration: { items: [{ id: imageId }, { mediaId }] } }));
  assert.equal(updated.status, 200); assert.equal(galleryOps.length, 4);
  assert.deepEqual((galleryOps[1] as { data: unknown }).data, { sortOrder: -1 });
  assert.equal((galleryOps[3] as { data: { publicId: string } }).data.publicId, mediaPublicId);
});
test('service creation attaches only READY managed media in the initial transaction', async () => {
  authorization = 'APPROVED'; writes.length = 0;
  const created = await POST(req('POST', { ...body, galleryConfiguration: { items: [{ mediaId, altAr: 'صورة' }] } }));
  assert.equal(created.status, 201);
  assert.deepEqual((writes[0] as { data: { images: unknown } }).data.images, { create: [{ publicId: mediaPublicId, url: mediaUrl, altAr: 'صورة', altEn: null, sortOrder: 0 }] });
  const foreign = await POST(req('POST', { ...body, galleryConfiguration: { items: [{ id: imageId }] } }));
  assert.equal(foreign.status, 400);
  readyMedia = false;
  const pending = await POST(req('POST', { ...body, galleryConfiguration: { items: [{ mediaId }] } }));
  assert.equal(pending.status, 400);
  assert.equal((await pending.json()).error.code, 'INVALID_GALLERY');
  assert.equal(writes.length, 1);
  readyMedia = true;
});
