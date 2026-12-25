import { adminProductUpdateSchema } from '../src/lib/admin-product-contract.ts';
import { normalizeAttributeIdentity } from '../src/lib/product-attributes.ts';
import { createAdminProductCore, updateAdminProductMetadataCore } from '../src/lib/data/admin-product-mutation-core.ts';
import { saveOffer } from '../src/lib/data/admin-offer-core.ts';
import { uploadManagedMedia } from '../src/lib/media-upload-core.ts';
import { stableId } from './lap102-plan.mjs';
import { inspectLap102, inspectMedia, isComplete, productImageId, validMediaUrl } from './lap102-preflight.mjs';

/** Content-only retries never reserve, upload, or modify media. */
export async function verifyReadyLap102Media(plan, media, verifyDelivery) {
  if (media.size !== plan.uploads.length) throw new Error('Approved media inventory differs.');
  for (const upload of plan.uploads) {
    const row = media.get(upload.idempotencyKey);
    if (!row || row.status !== 'READY' || row.publicId !== upload.cloudPublicId || row.sha256 !== upload.sha256 || row.mimeType !== upload.mimeType || row.sizeBytes !== upload.bytes.length || !validMediaUrl(row.url, upload.cloudPublicId)) throw new Error('Existing media is not ready or differs.');
    if (!await verifyDelivery(row.url)) throw new Error('Existing media delivery could not be verified.');
  }
}

/** Provider calls are outside the content transaction; uncertain uploads remain PENDING. */
export async function ensureLap102Media(db, plan, config, transport, verifyDelivery, record = async () => {}) {
  if (!config || config.cloudName !== 'eg8a5nuc') throw new Error('Cloudinary configuration mismatch.');
  const output = [];
  for (const upload of plan.uploads) {
    await record({ phase: 'media-started', id: upload.idempotencyKey, publicId: upload.cloudPublicId });
    const result = await uploadManagedMedia(upload.bytes, upload.mimeType, config, {
      reserve: async (data) => {
        try { await db.managedMedia.create({ data }); return { kind: 'created' }; }
        catch (error) {
          if (error?.code !== 'P2002') throw error;
          const existing = await db.managedMedia.findUnique({ where: { id: data.id } });
          if (!existing) throw new Error('Media identity conflict.');
          return { kind: 'existing', ...existing };
        }
      },
      complete: async (id, url) => (await db.managedMedia.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'READY', url } })).count === 1,
    }, transport, () => upload.idempotencyKey);
    if (result.kind !== 'created' || result.item.publicId !== upload.cloudPublicId || !validMediaUrl(result.item.url, upload.cloudPublicId)) { await record({ phase: 'media-unconfirmed', id: upload.idempotencyKey, publicId: upload.cloudPublicId }); throw new Error('Media upload is pending or conflicting; reconcile before retry.'); }
    if (!await verifyDelivery(result.item.url)) throw new Error('Media delivery could not be verified.');
    const completed = { id: result.item.id, publicId: result.item.publicId, url: result.item.url, replayed: Boolean(result.replayed) };
    await record({ phase: 'media-ready', ...completed }); output.push(completed);
  }
  return output;
}

export function productAdapter(tx, family) {
  return {
    category: tx.category, brand: tx.brand, offer: tx.offer, productVariant: tx.productVariant,
    managedMedia: tx.managedMedia, useCaseTag: tx.useCaseTag, laptopSpecs: tx.laptopSpecs,
    product: {
      findUnique: (...args) => tx.product.findUnique(...args), updateMany: (...args) => tx.product.updateMany(...args), update: (...args) => tx.product.update(...args),
      create: (args) => tx.product.create({ ...args, data: { ...args.data, id: family.productId, ...(args.data.variants ? { variants: { create: args.data.variants.create.map((entry, index) => ({ ...entry, id: family.variantIds[index] })) } } : {}) } }),
    },
    productImage: {
      findUnique: (...args) => tx.productImage.findUnique(...args), findMany: (...args) => tx.productImage.findMany(...args), update: (...args) => tx.productImage.update(...args), deleteMany: (...args) => tx.productImage.deleteMany(...args),
      create: (args) => tx.productImage.create({ ...args, data: { ...args.data, id: productImageId(args.data.productId, args.data.publicId) } }),
    },
    attributeDefinition: {
      findUnique: (...args) => tx.attributeDefinition.findUnique(...args),
      create: (args) => tx.attributeDefinition.create({ ...args, data: { ...args.data, id: stableId(`definition:${args.data.normalizedName}`) } }),
    },
    attributeValue: {
      findUnique: (...args) => tx.attributeValue.findUnique(...args),
      create: (args) => tx.attributeValue.create({ ...args, data: { ...args.data, id: stableId(`value:${args.data.attributeDefinitionId}:${args.data.normalizedValue}`) } }),
    },
    productAttribute: {
      findUnique: (...args) => tx.productAttribute.findUnique(...args), findMany: (...args) => tx.productAttribute.findMany(...args), update: (...args) => tx.productAttribute.update(...args), deleteMany: (...args) => tx.productAttribute.deleteMany(...args),
      create: (args) => tx.productAttribute.create({ ...args, data: { ...args.data, id: stableId(`association:${args.data.productId}:${args.data.attributeDefinitionId}`) } }),
    },
  };
}

/** Call only inside a single serializable transaction after separate method approval. */
export async function applyLap102Content(tx, plan, setStage = () => {}) {
  setStage('content-preflight');
  const inspection = await inspectLap102(tx, plan);
  if (inspection.mode === 'already-applied') return { mode: 'already-applied' };
  if ([...inspection.media.values()].some((item) => !item)) throw new Error('All approved media must be ready before content writes.');
  if (process.env.PIXEL_STORE_VARIANT_PUBLICATION !== 'enabled') throw new Error('Publication gate is disabled in the operator process.');
  setStage('brand-create');
  await tx.brand.create({ data: { id: plan.brandId, slug: plan.brand.slug, name: plan.brand.name, isActive: true, normalizedName: normalizeAttributeIdentity(plan.brand.name) } });
  const runnerFor = (family = {}) => ({ transaction: (callback) => callback(productAdapter(tx, family)) });
  for (const [index, item] of plan.existing.entries()) {
    setStage(`existing-product:${index}`);
    const result = await updateAdminProductMetadataCore(item.patch, runnerFor());
    if (result.kind !== 'updated') throw new Error(`Existing product mutation failed: ${result.kind}`);
  }
  for (const [index, family] of plan.families.entries()) {
    setStage(`family-create:${index}`);
    const runner = runnerFor(family), created = await createAdminProductCore(family.product, runner);
    if (created.kind !== 'created' || created.item.id !== family.productId || created.item.isActive) throw new Error('Hidden variant creation failed.');
    const gallery = [{ mediaId: family.coverMediaId }, ...(family.variantOverrideMediaId ? [{ mediaId: family.variantOverrideMediaId }] : [])];
    setStage(`family-gallery:${index}`);
    let updated = await updateAdminProductMetadataCore(adminProductUpdateSchema.parse({ id: family.productId, expectedUpdatedAt: created.item.updatedAt, galleryConfiguration: { items: gallery } }), runner);
    if (updated.kind !== 'updated') throw new Error('Variant gallery creation failed.');
    if (family.variantOverrideMediaId) {
      setStage(`family-variant-image:${index}`);
      const override = plan.media.get(family.variantOverrideMediaId), imageId = productImageId(family.productId, override.cloudPublicId);
      const variants = updated.item.variants.items.map((variant, index) => ({ id: variant.id, value: variant.value, priceUsdCents: variant.priceUsdCents, stockStatus: variant.stockStatus, imageId: index === 0 ? imageId : variant.imageId, sortOrder: variant.sortOrder, isActive: variant.isActive }));
      updated = await updateAdminProductMetadataCore(adminProductUpdateSchema.parse({ id: family.productId, expectedUpdatedAt: updated.item.updatedAt, variantConfiguration: { enabled: true, axisName: family.product.variantConfiguration.axisName, variants } }), runner);
      if (updated.kind !== 'updated') throw new Error('Variant image assignment failed.');
    }
    setStage(`family-publish:${index}`);
    const published = await updateAdminProductMetadataCore(adminProductUpdateSchema.parse({ id: family.productId, expectedUpdatedAt: updated.item.updatedAt, isActive: true }), runner);
    if (published.kind !== 'updated' || !published.item.isActive) throw new Error('Variant publication failed.');
  }
  setStage('category-image');
  const categoryAsset = inspection.media.get(plan.category.mediaId);
  const category = await tx.category.updateMany({ where: { id: plan.category.id, updatedAt: new Date(plan.category.expectedUpdatedAt), imageUrl: null, imagePublicId: null }, data: { imageUrl: categoryAsset.url, imagePublicId: categoryAsset.publicId } });
  if (category.count !== 1) throw new Error('Category changed before attachment.');
  for (const [index, entry] of plan.offers.entries()) {
    setStage(`offer:${index}`);
    const delegate = { findUnique: (...args) => tx.offer.findUnique(...args), findFirst: (...args) => tx.offer.findFirst(...args), updateMany: (...args) => tx.offer.updateMany(...args), create: (args) => tx.offer.create({ ...args, data: { ...args.data, id: entry.id } }) };
    const result = await saveOffer({ transaction: (callback) => callback({ product: tx.product, offer: delegate }) }, entry.payload, new Date());
    if (result.kind !== 'created' || result.item.id !== entry.id) throw new Error(`Offer creation failed: ${result.kind}`);
  }
  for (const [index, entry] of plan.banners.entries()) {
    setStage(`banner:${index}`);
    const asset = inspection.media.get(entry.payload.mediaId), { mediaId, ...value } = entry.payload; void mediaId;
    await tx.homepageBanner.create({ data: { ...value, id: entry.id, imageUrl: asset.url, imagePublicId: asset.publicId } });
    const activated = await tx.homepageBanner.updateMany({ where: { id: entry.id, isActive: false }, data: { isActive: true } });
    if (activated.count !== 1) throw new Error('Banner activation failed.');
  }
  setStage('final-verification');
  let mismatch = '';
  if (!await isComplete(tx, plan, await inspectMedia(tx, plan), (value) => { mismatch = value; })) {
    const error = new Error('Final content verification failed; transaction must roll back.');
    error.lap102Mismatch = mismatch;
    throw error;
  }
  return { mode: 'applied', products: plan.families.map((family) => ({ id: family.productId, slug: family.product.slug, variantIds: family.variantIds })), offers: plan.offers.map((entry) => entry.id), banners: plan.banners.map((entry) => entry.id) };
}
