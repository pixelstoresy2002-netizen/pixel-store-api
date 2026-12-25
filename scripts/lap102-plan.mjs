import { createHash } from 'node:crypto';
import { adminProductCreateSchema, adminProductUpdateSchema } from '../src/lib/admin-product-contract.ts';
import { adminOfferCreateSchema } from '../src/lib/admin-offer-contract.ts';
import { adminBannerCreateSchema } from '../src/lib/admin-banner-contract.ts';
import { taxonomyCreateWithKindSchema, taxonomyUpdateWithKindSchema } from '../src/lib/admin-taxonomy-contract.ts';
import { validImage } from '../src/lib/media-upload-core.ts';

export const APPROVED_DIGEST = 'b34cb35851486cf5e5c63796175a038b4be0c00b093dcd176342526846f144df';
export const EXPECTED_RELEASE = 'edc2b33f3c6a5fc1aba0eabfcf91429aacb9a005';
export const TARGET = { project: 'billowing-salad-56258743', branch: 'br-fancy-glitter-bbmo607e', endpoint: 'ep-ancient-wave-bbbzve00', database: 'neondb' };
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export function stableId(value) {
  const bytes = Buffer.from(sha256(`pixel-store-lap102-v1:${value}`).slice(0, 32), 'hex');
  bytes[6] = (bytes[6] & 15) | 0x40; bytes[8] = (bytes[8] & 63) | 0x80;
  const h = bytes.toString('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Accept only the already-authorized exact bytes and actual production validators. */
export function compileLap102(raw, assetBytes, now = new Date()) {
  if (sha256(raw) !== APPROVED_DIGEST) throw new Error('Approved manifest hash mismatch.');
  const input = JSON.parse(Buffer.from(raw).toString('utf8').replace(/^\uFEFF/u, ''));
  if (input.release !== EXPECTED_RELEASE || input.target !== 'Pixel-Store / main / neondb') throw new Error('Release or target mismatch.');
  if (input.sources.length !== 2 || input.uploads.length !== 15 || input.existingProducts.length !== 5 || input.variantFamilies.length !== 3 || input.offers.length !== 4 || input.banners.length !== 5) throw new Error('Scope mismatch.');
  const sources = new Map(input.sources.map((source) => {
    const bytes = assetBytes.get(source.id);
    if (!bytes || sha256(bytes) !== source.sha256 || !validImage(bytes, source.mimeType)) throw new Error('Asset integrity mismatch.');
    return [source.id, { ...source, bytes }];
  }));
  const uploads = input.uploads.map((upload) => {
    const source = sources.get(upload.source);
    if (!source || upload.sha256 !== source.sha256 || upload.mimeType !== source.mimeType || upload.cloudPublicId !== `pixel-store/prelaunch/${upload.idempotencyKey}`) throw new Error('Media scope mismatch.');
    return { ...upload, bytes: source.bytes };
  });
  if (new Set(uploads.map((entry) => entry.idempotencyKey)).size !== 15 || new Set(uploads.map((entry) => entry.purpose)).size !== 15) throw new Error('Duplicate media identity.');
  const media = new Map(uploads.map((entry) => [entry.idempotencyKey, entry]));
  const brandId = stableId(`brand:${input.brand.payload.slug}`);
  const brand = taxonomyCreateWithKindSchema.parse({ kind: 'brands', ...input.brand.payload });
  const existing = input.existingProducts.map((item) => {
    const patch = adminProductUpdateSchema.parse(item.patch);
    if (patch.id !== item.id || patch.galleryConfiguration?.items.length !== 1 || patch.attributeConfiguration?.items.length !== 1 || !patch.attributeConfiguration.createMissing || !media.has(patch.galleryConfiguration.items[0].mediaId)) throw new Error('Existing product scope mismatch.');
    return { ...item, patch };
  });
  const families = input.variantFamilies.map((entry) => {
    if (entry.payload.brandId !== '$brand.id' || !entry.createsHidden || !media.has(entry.coverMediaId) || (entry.variantOverrideMediaId && !media.has(entry.variantOverrideMediaId))) throw new Error('Variant scope mismatch.');
    const product = adminProductCreateSchema.parse({ ...entry.payload, brandId });
    return { ...entry, product, productId: stableId(`product:${product.slug}`), variantIds: product.variantConfiguration.variants.map((variant) => stableId(`variant:${product.slug}:${variant.value}`)) };
  });
  const offers = input.offers.map((entry) => {
    const payload = adminOfferCreateSchema.parse(entry.payload), price = existing.find((item) => item.id === payload.productId)?.observedPriceUsdCents;
    if (price === undefined || payload.priceUsdCents >= price) throw new Error('Offer product or price mismatch.');
    const state = now < new Date(payload.startsAt) ? 'SCHEDULED' : now >= new Date(payload.endsAt) ? 'EXPIRED' : 'ACTIVE';
    const expected = entry.key.startsWith('active-') ? 'ACTIVE' : entry.key.startsWith('expired-') ? 'EXPIRED' : 'SCHEDULED';
    if (state !== expected) throw new Error('Offer window no longer matches the approved scope.');
    return { ...entry, payload, id: stableId(`offer:${entry.key}`), state };
  });
  const banners = input.banners.map((entry) => {
    const payload = adminBannerCreateSchema.parse(entry.payload);
    if (!media.has(payload.mediaId) || payload.isActive !== false) throw new Error('Banner media or visibility mismatch.');
    return { ...entry, payload, id: stableId(`banner:${entry.key}`) };
  });
  if (banners.filter((entry) => entry.payload.kind === 'HERO').length !== 3 || banners.filter((entry) => entry.payload.kind === 'PROMO').length !== 2) throw new Error('Banner count mismatch.');
  const category = taxonomyUpdateWithKindSchema.parse({ kind: 'categories', id: input.category.id, expectedUpdatedAt: input.category.expectedUpdatedAt, mediaId: input.category.mediaId });
  if (!media.has(category.mediaId)) throw new Error('Category media mismatch.');
  return { digest: APPROVED_DIGEST, input, sources, uploads, media, brand, brandId, existing, families, offers, banners, category };
}
