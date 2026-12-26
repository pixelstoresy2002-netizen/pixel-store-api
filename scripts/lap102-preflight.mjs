import { normalizeAttributeIdentity } from '../src/lib/product-attributes.ts';
import { resolveVariantRepresentativePricing } from '../src/lib/product-variants.ts';
import { stableId } from './lap102-plan.mjs';

export function productImageId(productId, publicId) { return stableId(`image:${productId}:${publicId}`); }
export function validMediaUrl(url, publicId) {
  try {
    const parsed = new URL(url), prefix = '/eg8a5nuc/image/upload/';
    const path = parsed.pathname.startsWith(prefix) ? parsed.pathname.slice(prefix.length).replace(/^v\d+\//u, '') : '';
    return parsed.protocol === 'https:' && parsed.hostname === 'res.cloudinary.com' && !parsed.port && !parsed.username && !parsed.password && !parsed.search && !parsed.hash && path === `${publicId}.png`;
  } catch { return false; }
}

export async function inspectMedia(tx, plan) {
  const result = new Map();
  const rows = await tx.managedMedia.findMany({ where: { OR: [{ id: { in: plan.uploads.map((upload) => upload.idempotencyKey) } }, { publicId: { in: plan.uploads.map((upload) => upload.cloudPublicId) } }] } });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const byPublicId = new Map(rows.map((row) => [row.publicId, row]));
  for (const upload of plan.uploads) {
    const row = byId.get(upload.idempotencyKey), owner = byPublicId.get(upload.cloudPublicId);
    if (!row && !owner) { result.set(upload.idempotencyKey, null); continue; }
    if (!row || owner?.id !== row.id || row.publicId !== upload.cloudPublicId || row.sha256 !== upload.sha256 || row.mimeType !== upload.mimeType || row.sizeBytes !== upload.bytes.length || row.status !== 'READY' || !row.url || !validMediaUrl(row.url, upload.cloudPublicId)) throw new Error('Media is conflicting, pending, or requires reconciliation.');
    result.set(row.id, row);
  }
  return result;
}

const failed = (mismatch, label, checks) => { const fields = Object.entries(checks).filter(([, ok]) => !ok).map(([field]) => field); if (!fields.length) return false; mismatch(`${label}:${fields.join(',')}`); return true; };

/** Compare one product using the exact query and checks used by final verification. */
export async function verifyExistingProduct(tx, item, media, index, mismatch = () => {}, loadedRow) {
    const row = loadedRow === undefined ? await tx.product.findUnique({ where: { id: item.id }, include: { images: true, attributes: { include: { attributeDefinition: true, attributeValue: true } }, variants: true } }) : loadedRow;
    const imageInput = item.patch.galleryConfiguration.items[0], asset = media.get(imageInput.mediaId), attr = item.patch.attributeConfiguration.items[0];
    if (!row) { mismatch(`existing-${index}:missing`); return false; }
    if (failed(mismatch, `existing-${index}-images-${row.images.length}-attributes-${row.attributes.length}-variants-${row.variants.length}`, { slug: row.slug === item.slug, priceUsdCents: row.priceUsdCents === item.observedPriceUsdCents, stockStatus: row.stockStatus === item.observedAvailability, isActive: row.isActive, variants: row.variants.length === 0, images: row.images.length === 1, attributes: row.attributes.length === 1 })) return false;
    const image = row.images[0], association = row.attributes[0];
    if (failed(mismatch, `existing-${index}-image`, { id: image.id === productImageId(row.id, asset.publicId), publicId: image.publicId === asset.publicId, url: image.url === asset.url, sortOrder: image.sortOrder === 0, altAr: image.altAr === imageInput.altAr, altEn: image.altEn === imageInput.altEn })) return false;
    const definitionId = stableId(`definition:${normalizeAttributeIdentity(attr.nameAr)}`), valueId = stableId(`value:${definitionId}:${normalizeAttributeIdentity(attr.valueAr)}`);
    if (failed(mismatch, `existing-${index}-attribute`, { id: association.id === stableId(`association:${row.id}:${definitionId}`), definitionId: association.attributeDefinitionId === definitionId, valueId: association.attributeValueId === valueId, sortOrder: association.sortOrder === attr.sortOrder, normalizedName: association.attributeDefinition.normalizedName === normalizeAttributeIdentity(attr.nameAr), nameAr: association.attributeDefinition.nameAr === attr.nameAr, nameEn: association.attributeDefinition.nameEn === attr.nameEn, normalizedValue: association.attributeValue.normalizedValue === normalizeAttributeIdentity(attr.valueAr), valueAr: association.attributeValue.valueAr === attr.valueAr, valueEn: association.attributeValue.valueEn === attr.valueEn, ownership: association.attributeValue.attributeDefinitionId === association.attributeDefinitionId })) return false;
  return true;
}

/** Returns true only when every owned result already matches the entire approved scope. */
export async function isComplete(tx, plan, media, mismatch = () => {}) {
  if ([...media.values()].some((item) => !item)) return false;
  const brand = await tx.brand.findUnique({ where: { id: plan.brandId } });
  if (!brand || brand.slug !== plan.brand.slug || brand.name !== plan.brand.name || !brand.isActive || brand.normalizedName !== normalizeAttributeIdentity(plan.brand.name)) return false;
  const products = await tx.product.findMany({ where: { id: { in: [...plan.existing.map((item) => item.id), ...plan.families.map((item) => item.productId)] } }, include: { images: true, attributes: { include: { attributeDefinition: true, attributeValue: true } }, variants: true } });
  const productsById = new Map(products.map((row) => [row.id, row]));
  for (const [index, item] of plan.existing.entries()) if (!await verifyExistingProduct(tx, item, media, index, mismatch, productsById.get(item.id) ?? null)) return false;
  for (const [index, family] of plan.families.entries()) {
    const row = productsById.get(family.productId), expected = family.product;
    const cover = media.get(family.coverMediaId), override = family.variantOverrideMediaId ? media.get(family.variantOverrideMediaId) : null;
    if (!row) { mismatch(`family-${index}:missing`); return false; }
    if (failed(mismatch, `family-${index}`, { slug: row.slug === expected.slug, sku: row.sku === expected.sku, nameAr: row.nameAr === expected.nameAr, nameEn: row.nameEn === expected.nameEn, descriptionAr: row.descriptionAr === expected.descriptionAr, descriptionEn: row.descriptionEn === expected.descriptionEn, priceUsdCents: row.priceUsdCents === expected.priceUsdCents, stockStatus: row.stockStatus === resolveVariantRepresentativePricing(expected.variantConfiguration.variants).stockStatus, categoryId: row.categoryId === expected.categoryId, brandId: row.brandId === plan.brandId, variantAxisName: row.variantAxisName === expected.variantConfiguration.axisName, isActive: row.isActive, variants: row.variants.length === 3, images: row.images.length === (override ? 2 : 1), attributes: row.attributes.length === 0 })) return false;
    const coverImage = row.images.find((image) => image.id === productImageId(row.id, cover.publicId));
    const overrideImage = override ? row.images.find((image) => image.id === productImageId(row.id, override.publicId)) : null;
    if (!coverImage || coverImage.publicId !== cover.publicId || coverImage.url !== cover.url || coverImage.sortOrder !== 0 || coverImage.altAr !== null || coverImage.altEn !== null || (override && (!overrideImage || overrideImage.url !== override.url || overrideImage.sortOrder !== 1 || overrideImage.altAr !== null || overrideImage.altEn !== null))) { mismatch(`family-${index}:image`); return false; }
    for (let index = 0; index < expected.variantConfiguration.variants.length; index++) {
      const wanted = expected.variantConfiguration.variants[index], variant = row.variants.find((entry) => entry.id === family.variantIds[index]);
      if (!variant || variant.value !== wanted.value || variant.priceUsdCents !== wanted.priceUsdCents || variant.stockStatus !== wanted.stockStatus || variant.isActive !== wanted.isActive || variant.sortOrder !== wanted.sortOrder || variant.imageId !== (index === 0 && override ? overrideImage.id : null)) { mismatch(`family-variant-${index}:mismatch`); return false; }
    }
  }
  const category = await tx.category.findUnique({ where: { id: plan.category.id } }), categoryMedia = media.get(plan.category.mediaId);
  if (!category || category.slug !== plan.input.category.slug || category.imagePublicId !== categoryMedia.publicId || category.imageUrl !== categoryMedia.url) return false;
  const offers = new Map((await tx.offer.findMany({ where: { id: { in: plan.offers.map((entry) => entry.id) } } })).map((row) => [row.id, row]));
  for (const entry of plan.offers) {
    const row = offers.get(entry.id), value = entry.payload;
    if (!row || row.productId !== value.productId || row.titleAr !== value.titleAr || row.titleEn !== value.titleEn || row.priceUsdCents !== value.priceUsdCents || row.isEnabled !== value.isEnabled || row.isExclusive !== false || row.sortOrder !== 0 || row.descriptionAr !== null || row.descriptionEn !== null || row.startsAt.toISOString() !== new Date(value.startsAt).toISOString() || row.endsAt.toISOString() !== new Date(value.endsAt).toISOString()) return false;
  }
  const banners = new Map((await tx.homepageBanner.findMany({ where: { id: { in: plan.banners.map((entry) => entry.id) } } })).map((row) => [row.id, row]));
  for (const entry of plan.banners) {
    const row = banners.get(entry.id), value = entry.payload, asset = media.get(value.mediaId);
    if (!row || row.kind !== value.kind || row.titleAr !== value.titleAr || row.titleEn !== value.titleEn || row.subtitleAr !== value.subtitleAr || row.subtitleEn !== value.subtitleEn || row.destinationUrl !== value.destinationUrl || row.destinationLabelAr !== null || row.destinationLabelEn !== null || row.sortOrder !== value.sortOrder || !row.isActive || row.imagePublicId !== asset.publicId || row.imageUrl !== asset.url) return false;
  }
  return true;
}

/** Read-only check for fresh execution or a completely matching replay. */
export async function inspectLap102(tx, plan) {
  const media = await inspectMedia(tx, plan);
  const brandBySlug = await tx.brand.findUnique({ where: { slug: plan.brand.slug } });
  const productIds = plan.families.map((item) => item.productId), offerIds = plan.offers.map((item) => item.id), bannerIds = plan.banners.map((item) => item.id);
  const existingMarkers = (brandBySlug ? 1 : 0) + await tx.product.count({ where: { OR: [{ id: { in: productIds } }, { slug: { in: plan.families.map((item) => item.product.slug) } }, { sku: { in: plan.families.map((item) => item.product.sku) } }] } }) + await tx.offer.count({ where: { id: { in: offerIds } } }) + await tx.homepageBanner.count({ where: { id: { in: bannerIds } } });
  if (existingMarkers) {
    if (await isComplete(tx, plan, media)) return { mode: 'already-applied', media };
    throw new Error('Existing planned records are incomplete, modified, or conflict.');
  }
  if (await tx.brand.findUnique({ where: { id: plan.brandId } }) || await tx.brand.findUnique({ where: { normalizedName: normalizeAttributeIdentity(plan.brand.name) } })) throw new Error('Brand identity or name conflicts.');
  const category = await tx.category.findUnique({ where: { id: plan.category.id } });
  if (!category || !category.isActive || category.slug !== plan.input.category.slug || category.updatedAt.toISOString() !== plan.category.expectedUpdatedAt || category.imageUrl !== null || category.imagePublicId !== null) throw new Error('Category changed or already has media.');
  if (await tx.category.findUnique({ where: { imagePublicId: plan.media.get(plan.category.mediaId).cloudPublicId } })) throw new Error('Category media is already associated.');
  const settings = await tx.siteSettings.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 2 });
  if (settings.length !== 1 || settings[0].id !== plan.input.settings.id || settings[0].usdToSypRate !== plan.input.settings.observedUsdToSypRate) throw new Error('Settings changed.');
  const existingProducts = new Map((await tx.product.findMany({ where: { id: { in: plan.existing.map((item) => item.id) } }, include: { images: true, attributes: true, variants: true, category: true, brand: true } })).map((product) => [product.id, product]));
  const identities = plan.existing.map((item) => {
    const attr = item.patch.attributeConfiguration.items[0], definitionId = stableId(`definition:${normalizeAttributeIdentity(attr.nameAr)}`);
    return { item, normalizedName: normalizeAttributeIdentity(attr.nameAr), definitionId, valueId: stableId(`value:${definitionId}:${normalizeAttributeIdentity(attr.valueAr)}`), associationId: stableId(`association:${item.id}:${definitionId}`) };
  });
  const definitions = await tx.attributeDefinition.findMany({ where: { OR: [{ normalizedName: { in: identities.map((entry) => entry.normalizedName) } }, { id: { in: identities.map((entry) => entry.definitionId) } }] }, select: { id: true } });
  if (definitions.length) throw new Error('Attribute definition already exists; review shared identity.');
  const values = await tx.attributeValue.count({ where: { id: { in: identities.map((entry) => entry.valueId) } } });
  const associations = await tx.productAttribute.count({ where: { id: { in: identities.map((entry) => entry.associationId) } } });
  if (values || associations) throw new Error('Attribute identity conflicts.');
  for (const item of plan.existing) {
    const product = existingProducts.get(item.id);
    if (!product || product.slug !== item.slug || product.updatedAt.toISOString() !== item.patch.expectedUpdatedAt || product.priceUsdCents !== item.observedPriceUsdCents || product.stockStatus !== item.observedAvailability || !product.isActive || !product.category.isActive || !product.brand.isActive || product.images.length || product.attributes.length || product.variants.length || product.variantAxisName !== null) throw new Error('Existing product changed or has associations.');
  }
  if (await tx.productVariant.count({ where: { id: { in: plan.families.flatMap((family) => family.variantIds) } } })) throw new Error('Variant ID conflicts.');
  const imagePairs = [
    ...plan.existing.map((item) => ({ productId: item.id, publicId: plan.media.get(item.patch.galleryConfiguration.items[0].mediaId).cloudPublicId })),
    ...plan.families.flatMap((family) => [family.coverMediaId, family.variantOverrideMediaId].filter(Boolean).map((id) => ({ productId: family.productId, publicId: plan.media.get(id).cloudPublicId }))),
  ];
  if (await tx.productImage.count({ where: { OR: [{ id: { in: imagePairs.map(({ productId, publicId }) => productImageId(productId, publicId)) } }, { publicId: { in: imagePairs.map(({ publicId }) => publicId) } }] } })) throw new Error('Product image ID conflicts.');
  if (await tx.offer.count({ where: { isEnabled: true, OR: plan.offers.map((entry) => ({ productId: entry.payload.productId, startsAt: { lt: new Date(entry.payload.endsAt) }, endsAt: { gt: new Date(entry.payload.startsAt) } })) } })) throw new Error('Offer window conflicts.');
  if (await tx.homepageBanner.count({ where: { imagePublicId: { in: plan.banners.map((entry) => plan.media.get(entry.payload.mediaId).cloudPublicId) } } })) throw new Error('Banner media is already associated.');
  const bannerCounts = await tx.homepageBanner.groupBy({ by: ['kind'], _count: { _all: true } });
  for (const [kind, maximum, adding] of [['HERO', 5, 3], ['PROMO', 2, 2]]) if ((bannerCounts.find((row) => row.kind === kind)?._count._all ?? 0) + adding > maximum) throw new Error('Banner capacity changed.');
  return { mode: 'ready', media };
}
