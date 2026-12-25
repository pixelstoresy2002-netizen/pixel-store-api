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
  for (const upload of plan.uploads) {
    const row = await tx.managedMedia.findUnique({ where: { id: upload.idempotencyKey } });
    const byPublicId = await tx.managedMedia.findUnique({ where: { publicId: upload.cloudPublicId } });
    if (!row && !byPublicId) { result.set(upload.idempotencyKey, null); continue; }
    if (!row || byPublicId?.id !== row.id || row.publicId !== upload.cloudPublicId || row.sha256 !== upload.sha256 || row.mimeType !== upload.mimeType || row.sizeBytes !== upload.bytes.length || row.status !== 'READY' || !row.url || !validMediaUrl(row.url, upload.cloudPublicId)) throw new Error('Media is conflicting, pending, or requires reconciliation.');
    result.set(row.id, row);
  }
  return result;
}

/** Returns true only when every owned result already matches the entire approved scope. */
export async function isComplete(tx, plan, media) {
  if ([...media.values()].some((item) => !item)) return false;
  const brand = await tx.brand.findUnique({ where: { id: plan.brandId } });
  if (!brand || brand.slug !== plan.brand.slug || brand.name !== plan.brand.name || !brand.isActive || brand.normalizedName !== normalizeAttributeIdentity(plan.brand.name)) return false;
  for (const item of plan.existing) {
    const row = await tx.product.findUnique({ where: { id: item.id }, include: { images: true, attributes: { include: { attributeDefinition: true, attributeValue: true } }, variants: true } });
    const imageInput = item.patch.galleryConfiguration.items[0], asset = media.get(imageInput.mediaId), attr = item.patch.attributeConfiguration.items[0];
    if (!row || row.slug !== item.slug || row.priceUsdCents !== item.observedPriceUsdCents || row.stockStatus !== item.observedAvailability || !row.isActive || row.variants.length || row.images.length !== 1 || row.attributes.length !== 1) return false;
    const image = row.images[0], association = row.attributes[0];
    if (image.id !== productImageId(row.id, asset.publicId) || image.publicId !== asset.publicId || image.url !== asset.url || image.sortOrder !== 0 || image.altAr !== imageInput.altAr || image.altEn !== imageInput.altEn) return false;
    const definitionId = stableId(`definition:${normalizeAttributeIdentity(attr.nameAr)}`), valueId = stableId(`value:${definitionId}:${normalizeAttributeIdentity(attr.valueAr)}`);
    if (association.id !== stableId(`association:${row.id}:${definitionId}`) || association.attributeDefinitionId !== definitionId || association.attributeValueId !== valueId || association.sortOrder !== attr.sortOrder || association.attributeDefinition.normalizedName !== normalizeAttributeIdentity(attr.nameAr) || association.attributeDefinition.nameAr !== attr.nameAr || association.attributeDefinition.nameEn !== attr.nameEn || association.attributeValue.normalizedValue !== normalizeAttributeIdentity(attr.valueAr) || association.attributeValue.valueAr !== attr.valueAr || association.attributeValue.valueEn !== attr.valueEn || association.attributeValue.attributeDefinitionId !== association.attributeDefinitionId) return false;
  }
  for (const family of plan.families) {
    const row = await tx.product.findUnique({ where: { id: family.productId }, include: { variants: true, images: true, attributes: true } }), expected = family.product;
    const cover = media.get(family.coverMediaId), override = family.variantOverrideMediaId ? media.get(family.variantOverrideMediaId) : null;
    if (!row || row.slug !== expected.slug || row.sku !== expected.sku || row.nameAr !== expected.nameAr || row.nameEn !== expected.nameEn || row.descriptionAr !== expected.descriptionAr || row.descriptionEn !== expected.descriptionEn || row.priceUsdCents !== expected.priceUsdCents || row.stockStatus !== resolveVariantRepresentativePricing(expected.variantConfiguration.variants).stockStatus || row.categoryId !== expected.categoryId || row.brandId !== plan.brandId || row.variantAxisName !== expected.variantConfiguration.axisName || !row.isActive || row.variants.length !== 3 || row.images.length !== (override ? 2 : 1) || row.attributes.length) return false;
    const coverImage = row.images.find((image) => image.id === productImageId(row.id, cover.publicId));
    const overrideImage = override ? row.images.find((image) => image.id === productImageId(row.id, override.publicId)) : null;
    if (!coverImage || coverImage.publicId !== cover.publicId || coverImage.url !== cover.url || coverImage.sortOrder !== 0 || coverImage.altAr !== null || coverImage.altEn !== null || (override && (!overrideImage || overrideImage.url !== override.url || overrideImage.sortOrder !== 1 || overrideImage.altAr !== null || overrideImage.altEn !== null))) return false;
    for (let index = 0; index < expected.variantConfiguration.variants.length; index++) {
      const wanted = expected.variantConfiguration.variants[index], variant = row.variants.find((entry) => entry.id === family.variantIds[index]);
      if (!variant || variant.value !== wanted.value || variant.priceUsdCents !== wanted.priceUsdCents || variant.stockStatus !== wanted.stockStatus || variant.isActive !== wanted.isActive || variant.sortOrder !== wanted.sortOrder || variant.imageId !== (index === 0 && override ? overrideImage.id : null)) return false;
    }
  }
  const category = await tx.category.findUnique({ where: { id: plan.category.id } }), categoryMedia = media.get(plan.category.mediaId);
  if (!category || category.slug !== plan.input.category.slug || category.imagePublicId !== categoryMedia.publicId || category.imageUrl !== categoryMedia.url) return false;
  for (const entry of plan.offers) {
    const row = await tx.offer.findUnique({ where: { id: entry.id } }), value = entry.payload;
    if (!row || row.productId !== value.productId || row.titleAr !== value.titleAr || row.titleEn !== value.titleEn || row.priceUsdCents !== value.priceUsdCents || row.isEnabled !== value.isEnabled || row.isExclusive !== false || row.sortOrder !== 0 || row.descriptionAr !== null || row.descriptionEn !== null || row.startsAt.toISOString() !== new Date(value.startsAt).toISOString() || row.endsAt.toISOString() !== new Date(value.endsAt).toISOString()) return false;
  }
  for (const entry of plan.banners) {
    const row = await tx.homepageBanner.findUnique({ where: { id: entry.id } }), value = entry.payload, asset = media.get(value.mediaId);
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
  for (const item of plan.existing) {
    const product = await tx.product.findUnique({ where: { id: item.id }, include: { images: true, attributes: true, variants: true, category: true, brand: true } });
    if (!product || product.slug !== item.slug || product.updatedAt.toISOString() !== item.patch.expectedUpdatedAt || product.priceUsdCents !== item.observedPriceUsdCents || product.stockStatus !== item.observedAvailability || !product.isActive || !product.category.isActive || !product.brand.isActive || product.images.length || product.attributes.length || product.variants.length || product.variantAxisName !== null) throw new Error('Existing product changed or has associations.');
    const attr = item.patch.attributeConfiguration.items[0], definition = await tx.attributeDefinition.findUnique({ where: { normalizedName: normalizeAttributeIdentity(attr.nameAr) } });
    if (definition) throw new Error('Attribute definition already exists; review shared identity.');
    const mediaEntry = plan.media.get(item.patch.galleryConfiguration.items[0].mediaId);
    const definitionId = stableId(`definition:${normalizeAttributeIdentity(attr.nameAr)}`);
    if (await tx.attributeDefinition.findUnique({ where: { id: definitionId } }) || await tx.attributeValue.findUnique({ where: { id: stableId(`value:${definitionId}:${normalizeAttributeIdentity(attr.valueAr)}`) } }) || await tx.productAttribute.findUnique({ where: { id: stableId(`association:${item.id}:${definitionId}`) } })) throw new Error('Attribute identity conflicts.');
    if (await tx.productImage.findUnique({ where: { id: productImageId(item.id, mediaEntry.cloudPublicId) } }) || await tx.productImage.findUnique({ where: { publicId: mediaEntry.cloudPublicId } })) throw new Error('Product image ID conflicts.');
  }
  for (const family of plan.families) {
    if (await tx.productVariant.count({ where: { id: { in: family.variantIds } } })) throw new Error('Variant ID conflicts.');
    for (const id of [family.coverMediaId, family.variantOverrideMediaId].filter(Boolean)) {
      const publicId = plan.media.get(id).cloudPublicId;
      if (await tx.productImage.findUnique({ where: { id: productImageId(family.productId, publicId) } }) || await tx.productImage.findUnique({ where: { publicId } })) throw new Error('Product image ID conflicts.');
    }
  }
  for (const entry of plan.offers) if (await tx.offer.findFirst({ where: { productId: entry.payload.productId, isEnabled: true, startsAt: { lt: new Date(entry.payload.endsAt) }, endsAt: { gt: new Date(entry.payload.startsAt) } }, select: { id: true } })) throw new Error('Offer window conflicts.');
  for (const entry of plan.banners) if (await tx.homepageBanner.findUnique({ where: { imagePublicId: plan.media.get(entry.payload.mediaId).cloudPublicId } })) throw new Error('Banner media is already associated.');
  for (const [kind, maximum, adding] of [['HERO', 5, 3], ['PROMO', 2, 2]]) if (await tx.homepageBanner.count({ where: { kind } }) + adding > maximum) throw new Error('Banner capacity changed.');
  return { mode: 'ready', media };
}
