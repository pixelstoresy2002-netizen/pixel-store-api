import assert from 'node:assert/strict';
import test from 'node:test';
import { adminProductUpdateSchema } from '../admin-product-contract.ts';
import { updateAdminProductMetadataCore, type AdminProductTransactionClient, type AdminProductTransactionRunner } from './admin-product-mutation-core.ts';
import { isOwnedManagedMedia } from '../managed-media-ownership.ts';
const id = '550e8400-e29b-41d4-a716-446655440000', img1 = '550e8400-e29b-41d4-a716-446655440001', img2 = '550e8400-e29b-41d4-a716-446655440002', mediaId = '550e8400-e29b-41d4-a716-446655440003';
process.env.CLOUDINARY_CLOUD_NAME = 'demo';
const time = new Date('2026-12-24T10:00:00.000Z');
test('managed media identity and delivery URL must belong to the configured cloud and ledger ID', () => {
  const publicId = `pixel-store/prelaunch/${mediaId}`, url = `https://res.cloudinary.com/demo/image/upload/v1/${publicId}.png`;
  assert.equal(isOwnedManagedMedia({ id: mediaId, publicId, url }), true);
  assert.equal(isOwnedManagedMedia({ id: mediaId, publicId: 'unrelated', url }), false);
  assert.equal(isOwnedManagedMedia({ id: mediaId, publicId, url: url.replace('/demo/', '/foreign/') }), false);
  assert.equal(isOwnedManagedMedia({ id: mediaId, publicId, url: url.replace('res.cloudinary.com', 'evil.example') }), false);
});
const record = { id, sku: 'P', slug: 'p', nameAr: 'منتج', nameEn: null, descriptionAr: 'وصف', descriptionEn: null, condition: 'NEW' as const, isActive: false, stockStatus: 'IN_STOCK' as const, priceUsdCents: 1000, isBestSeller: false, isNewArrival: false, isFeatured: false, sortOrder: 0, createdAt: time, updatedAt: time, category: { id, slug: 'c', nameAr: 'فئة', nameEn: 'Category' }, brand: { id, slug: 'b', name: 'Brand' }, images: [] };
const image = (imageId: string, sortOrder: number) => ({ id: imageId, productId: id, publicId: imageId, url: 'https://example.test/image', altAr: null, altEn: null, sortOrder });
const input = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: time.toISOString(), galleryConfiguration: { items: [{ id: img2, altAr: 'صورة' }, { mediaId }] } });
function runner(tx: AdminProductTransactionClient): AdminProductTransactionRunner { return { transaction: async (fn) => fn(tx) }; }
function mock(variantImage: string | null, hasMedia: boolean) {
  const calls: Array<{ kind: string; args: unknown }> = []; let reads = 0;
  const tx: AdminProductTransactionClient = {
    category: { findUnique: async () => null }, brand: { findUnique: async () => null },
    productImage: { findUnique: async () => null, findMany: async () => [image(img1, 0), image(img2, 1)], deleteMany: async (args) => { calls.push({ kind: 'delete', args }); return { count: 1 }; }, update: async (args) => { calls.push({ kind: 'update', args }); }, create: async (args) => { calls.push({ kind: 'create', args }); } },
    managedMedia: { findMany: async () => hasMedia ? [{ id: mediaId, publicId: `pixel-store/prelaunch/${mediaId}`, url: `https://res.cloudinary.com/demo/image/upload/v1/pixel-store/prelaunch/${mediaId}.png` }] : [] },
    productVariant: { findMany: async () => variantImage ? [{ id, productId: id, value: 'v', normalizedValue: 'v', priceUsdCents: 1, stockStatus: 'IN_STOCK', imageId: variantImage, sortOrder: 0, isActive: true }] : [], create: async () => { throw new Error('unexpected'); }, update: async () => { throw new Error('unexpected'); } },
    product: { create: async () => record, findUnique: async () => reads++ === 0 ? { id, updatedAt: time } : record, updateMany: async (args) => { calls.push({ kind: 'product', args }); return { count: 1 }; } },
  }; return { tx, calls };
}
test('gallery rejects foreign media and images referenced by any variant without writes', async () => {
  for (const [variant, media, expected] of [[img1, true, 'gallery-variant-conflict'], [null, false, 'invalid-gallery']] as const) {
    const { tx, calls } = mock(variant, media); assert.equal((await updateAdminProductMetadataCore(input, runner(tx))).kind, expected); assert.equal(calls.length, 0);
  }
  const { tx, calls } = mock(null, true);
  const foreign = adminProductUpdateSchema.parse({ id, expectedUpdatedAt: time.toISOString(), galleryConfiguration: { items: [{ id: mediaId }] } });
  assert.equal((await updateAdminProductMetadataCore(foreign, runner(tx))).kind, 'invalid-gallery');
  assert.equal(calls.length, 0);
});
test('gallery replacement preserves kept IDs, reorders safely and attaches only READY media', async () => {
  const { tx, calls } = mock(null, true);
  assert.equal((await updateAdminProductMetadataCore(input, runner(tx))).kind, 'updated');
  assert.deepEqual(calls.map((call) => call.kind), ['product', 'delete', 'update', 'update', 'create']);
  assert.deepEqual((calls[1].args as { where: unknown }).where, { productId: id, id: { notIn: [img2] } });
  assert.deepEqual((calls[2].args as { data: unknown }).data, { sortOrder: -1 });
  assert.deepEqual((calls[3].args as { data: unknown }).data, { sortOrder: 0, altAr: 'صورة' });
  assert.equal((calls[4].args as { data: { sortOrder: number } }).data.sortOrder, 1);
});
