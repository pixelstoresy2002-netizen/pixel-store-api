import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const root = new URL('../../', import.meta.url);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__taxonomyMutationPrisma;'), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, root).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
const id = '550e8400-e29b-41d4-a716-446655440000', parent = '550e8400-e29b-41d4-a716-446655440001';
const updatedAt = new Date('2026-12-24T10:00:00.000Z');
let parents = new Map<string, { parentId: string | null; isActive: boolean }>(); let references = { children: 0, products: 0 }; const writes: unknown[] = [];
let otherReferences = { products: 0, categories: 0 };
let assetReady = true;
let activeCategoryCount = 0;
const category = {
  findUnique: async (args: unknown) => { const q = args as { where: { id: string }; select: { _count?: unknown } }; return q.select._count ? { id, updatedAt, parentId: null, isActive: true, _count: references } : parents.get(q.where.id) ?? null; },
  create: async (args: unknown) => { writes.push(args); return { id }; },
  updateMany: async (args: unknown) => { writes.push(args); return { count: 1 }; },
  findUniqueOrThrow: async () => ({ id }),
  count: async () => activeCategoryCount,
};
const brand = { findUnique: async () => ({ updatedAt, _count: otherReferences }), updateMany: async (args: unknown) => { writes.push(args); return { count: 1 }; }, findUniqueOrThrow: async () => ({ id }), create: async (args: unknown) => { writes.push(args); return { id }; } };
const useCaseTag = { ...brand, update: async (args: unknown) => { writes.push(args); return { id }; } };
process.env.CLOUDINARY_CLOUD_NAME = 'demo';
const mediaPublicId = `pixel-store/prelaunch/${parent}`, mediaUrl = `https://res.cloudinary.com/demo/image/upload/v1/${mediaPublicId}.png`;
const managedMedia = { findUnique: async () => assetReady ? { id: parent, status: 'READY', url: mediaUrl, publicId: mediaPublicId } : null };
Reflect.set(globalThis, '__taxonomyMutationPrisma', { $transaction: async (fn: (tx: unknown) => Promise<unknown>, options: unknown) => { assert.deepEqual(options, { isolationLevel: 'Serializable' }); return fn({ category, brand, useCaseTag, managedMedia }); } });
const { mutateTaxonomy } = await import('./admin-taxonomy-mutations.ts');
const base = { id, expectedUpdatedAt: updatedAt.toISOString() };

test('category parent validation rejects self, descendants, inactive parents and missing ancestors', async () => {
  writes.length = 0; references = { children: 0, products: 0 };
  assert.equal((await mutateTaxonomy('categories', { ...base, parentId: id }, true)).kind, 'invalid-parent');
  parents = new Map([[parent, { parentId: id, isActive: true }]]);
  assert.equal((await mutateTaxonomy('categories', { ...base, parentId: parent }, true)).kind, 'invalid-parent');
  parents = new Map([[parent, { parentId: null, isActive: false }]]);
  assert.equal((await mutateTaxonomy('categories', { slug: 'test', nameAr: 'فئة', nameEn: 'Category', parentId: parent }, false)).kind, 'invalid-parent');
  parents = new Map(); assert.equal((await mutateTaxonomy('categories', { ...base, parentId: parent }, true)).kind, 'invalid-parent');
  assert.equal(writes.length, 0);
});
test('category updates reject linked records and stale versions, and create safely with active parent', async () => {
  writes.length = 0; references = { children: 1, products: 0 };
  assert.equal((await mutateTaxonomy('categories', { ...base, isActive: false }, true)).kind, 'referenced');
  assert.equal((await mutateTaxonomy('categories', { ...base, expectedUpdatedAt: '2020-01-01T00:00:00.000Z', nameAr: 'جديد' }, true)).kind, 'conflict');
  references = { children: 0, products: 0 }; parents = new Map([[parent, { parentId: null, isActive: true }]]);
  assert.equal((await mutateTaxonomy('categories', { slug: 'test', nameAr: 'فئة', nameEn: 'Category', parentId: parent }, false)).kind, 'created');
  assert.equal(writes.length, 1);
});
test('brands and tags cannot be archived while linked and normalize new brand names', async () => {
  writes.length = 0; otherReferences = { products: 1, categories: 0 };
  assert.equal((await mutateTaxonomy('brands', { ...base, isActive: false }, true)).kind, 'referenced');
  otherReferences = { products: 0, categories: 1 };
  assert.equal((await mutateTaxonomy('use-case-tags', { ...base, isActive: false }, true)).kind, 'referenced');
  assert.equal(writes.length, 0);
  assert.equal((await mutateTaxonomy('brands', { slug: 'demo', name: '  Demo   Brand ' }, false)).kind, 'created');
  assert.equal((writes[0] as { data: { normalizedName: string } }).data.normalizedName, 'demo brand');
});
test('category image updates accept only READY managed assets and can detach without remote deletion', async () => {
  references = { children: 0, products: 0 }; writes.length = 0; assetReady = false;
  assert.equal((await mutateTaxonomy('categories', { ...base, mediaId: parent }, true)).kind, 'invalid-media');
  assert.equal(writes.length, 0); assetReady = true;
  assert.equal((await mutateTaxonomy('categories', { ...base, mediaId: parent }, true)).kind, 'updated');
  assert.deepEqual((writes[0] as { data: unknown }).data, { imageUrl: mediaUrl, imagePublicId: mediaPublicId });
  assert.equal((await mutateTaxonomy('categories', { ...base, mediaId: null }, true)).kind, 'updated');
  assert.deepEqual((writes[1] as { data: unknown }).data, { imageUrl: null, imagePublicId: null });
});
test('tag category associations validate active IDs, replace or clear atomically, and preserve omission', async () => {
  writes.length = 0; otherReferences = { products: 0, categories: 0 }; activeCategoryCount = 0;
  assert.equal((await mutateTaxonomy('use-case-tags', { ...base, categoryIds: [parent] }, true)).kind, 'invalid-categories');
  assert.equal((await mutateTaxonomy('use-case-tags', { ...base, categoryIds: [parent, parent] }, true)).kind, 'invalid');
  assert.equal(writes.length, 0);
  activeCategoryCount = 1;
  assert.equal((await mutateTaxonomy('use-case-tags', { ...base, categoryIds: [parent] }, true)).kind, 'updated');
  assert.deepEqual((writes[1] as { data: { categories: unknown } }).data.categories, { set: [{ id: parent }] });
  assert.ok((writes[1] as { data: { updatedAt: Date } }).data.updatedAt > updatedAt);
  writes.length = 0; activeCategoryCount = 0;
  assert.equal((await mutateTaxonomy('use-case-tags', { ...base, categoryIds: [] }, true)).kind, 'updated');
  assert.deepEqual((writes[1] as { data: { categories: unknown } }).data.categories, { set: [] });
  writes.length = 0;
  assert.equal((await mutateTaxonomy('use-case-tags', { ...base, nameAr: 'تجربة' }, true)).kind, 'updated');
  assert.equal(writes.length, 1);
  assert.equal((await mutateTaxonomy('use-case-tags', { ...base, expectedUpdatedAt: '2020-01-01T00:00:00.000Z', categoryIds: [] }, true)).kind, 'conflict');
  assert.equal(writes.length, 1);
});
test('tag creation connects only validated active category IDs', async () => {
  writes.length = 0; activeCategoryCount = 0;
  const input = { slug: 'demo-tag', nameAr: 'تجربة', nameEn: 'Demo', categoryIds: [parent] };
  assert.equal((await mutateTaxonomy('use-case-tags', input, false)).kind, 'invalid-categories');
  assert.equal(writes.length, 0);
  activeCategoryCount = 1;
  assert.equal((await mutateTaxonomy('use-case-tags', input, false)).kind, 'created');
  assert.deepEqual((writes[0] as { data: { categories: unknown } }).data.categories, { connect: [{ id: parent }] });
});
