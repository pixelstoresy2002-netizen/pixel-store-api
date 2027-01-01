import { randomUUID } from 'node:crypto';
import { isOwnedManagedMedia } from '../managed-media-ownership.ts';
import type {
  AdminProductCreateInput,
  AdminProductUpdateInput,
} from '../admin-product-contract.ts';
import {
  normalizeVariantValue,
  resolveVariantRepresentativePricing,
  type VariantStockStatus,
} from '../product-variants.ts';
import {
  normalizeAttributeIdentity,
  normalizeAttributeText,
} from '../product-attributes.ts';
import { generateInternalSku } from '../product-sku.ts';
import { isVariantPublicReleaseEnabled } from '../variant-public-release.ts';
import { mapProductForAdmin, type AdminProductRecord } from './admin-product-contract.ts';

type ProductCurrent = { id: string; updatedAt: Date; isActive: boolean; stockStatus: VariantStockStatus; variantAxisName: string | null; categoryId?: string; brandId?: string };
type ProductCurrentInput = { id: string; updatedAt: Date; isActive?: boolean; stockStatus?: VariantStockStatus; variantAxisName?: string | null; categoryId?: string; brandId?: string };
type StoredVariant = { id: string; productId: string; value: string; normalizedValue: string; priceUsdCents: number; stockStatus: VariantStockStatus; imageId: string | null; sortOrder: number; isActive: boolean };
type VariantInput = NonNullable<AdminProductUpdateInput['variantConfiguration']> extends { variants?: infer T } ? T extends Array<infer V> ? V : never : never;
type AttributeInput = NonNullable<AdminProductUpdateInput['attributeConfiguration']>['items'][number];
type GalleryInput = NonNullable<AdminProductUpdateInput['galleryConfiguration']>['items'][number];
type StoredImage = { id: string; productId: string; publicId: string; url: string; altAr: string | null; altEn: string | null; sortOrder: number };
type StoredAttribute = { id: string; productId: string; attributeDefinitionId: string; attributeValueId: string; sortOrder: number };

export type AdminProductTransactionClient = {
  category: { findUnique(args: unknown): Promise<{ id: string; isActive?: boolean } | null> };
  brand: { findUnique(args: unknown): Promise<{ id: string; isActive?: boolean } | null> };
  offer?: { count(args: unknown): Promise<number> };
  productImage?: { findUnique(args: unknown): Promise<{ id: string; productId: string } | null>; findMany?(args: unknown): Promise<StoredImage[]>; update?(args: unknown): Promise<unknown>; deleteMany?(args: unknown): Promise<{ count: number }>; create?(args: unknown): Promise<unknown> };
  managedMedia?: { findMany(args: unknown): Promise<Array<{ id: string; publicId: string; url: string | null }>> };
  laptopSpecs?: { upsert(args: unknown): Promise<unknown>; deleteMany(args: unknown): Promise<{ count: number }> };
  useCaseTag?: { findMany(args: unknown): Promise<Array<{ id: string }>> };
  productVariant?: { findMany(args: unknown): Promise<StoredVariant[]>; create(args: unknown): Promise<StoredVariant>; update(args: unknown): Promise<StoredVariant> };
  attributeDefinition?: { findUnique(args: unknown): Promise<{ id: string; nameEn?: string | null } | null>; create(args: unknown): Promise<{ id: string }> };
  attributeValue?: { findUnique(args: unknown): Promise<{ id: string; attributeDefinitionId?: string } | null>; create(args: unknown): Promise<{ id: string }> };
  productAttribute?: { findMany(args: unknown): Promise<StoredAttribute[]>; create(args: unknown): Promise<StoredAttribute>; update(args: unknown): Promise<StoredAttribute>; deleteMany(args: unknown): Promise<{ count: number }> };
  product: { create(args: unknown): Promise<AdminProductRecord>; findUnique(args: unknown): Promise<ProductCurrentInput | AdminProductRecord | null>; updateMany(args: unknown): Promise<{ count: number }>; update?(args: unknown): Promise<unknown> };
};
export type AdminProductTransactionRunner = { transaction<T>(callback: (tx: AdminProductTransactionClient) => Promise<T>): Promise<T> };
export type ProductSkuGenerator = () => string;
export type AdminProductCreateResult = { kind: 'created'; item: ReturnType<typeof mapProductForAdmin> } | { kind: 'invalid-category' } | { kind: 'invalid-brand' } | { kind: 'invalid-tag' } | { kind: 'invalid-gallery' } | { kind: 'invalid-image' } | { kind: 'invalid-attribute' } | { kind: 'conflict' };
export type AdminProductUpdateResult = { kind: 'updated'; item: ReturnType<typeof mapProductForAdmin> } | { kind: 'not-found' } | { kind: 'invalid-category' } | { kind: 'invalid-brand' } | { kind: 'invalid-tag' } | { kind: 'invalid-gallery' } | { kind: 'gallery-variant-conflict' } | { kind: 'invalid-variant' } | { kind: 'invalid-image' } | { kind: 'invalid-attribute' } | { kind: 'variant-public-release-required' } | { kind: 'variant-offer-conflict' } | { kind: 'product-offer-price-conflict' } | { kind: 'variant-disable-conflict' } | { kind: 'conflict' };

const productRecordInclude = { category: true, brand: true, laptopSpecs: { select: { processor: true, memory: true, storage: true, display: true } }, images: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], take: 5 }, variants: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: { image: { select: { id: true, url: true } } } }, useCaseTags: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }, attributes: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: { attributeDefinition: true, attributeValue: true } } };
const unique = (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
const serializationConflict = (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034';
function currentProduct(value: ProductCurrentInput | AdminProductRecord | null): ProductCurrent | null { return value ? { id: value.id, updatedAt: value.updatedAt, isActive: value.isActive ?? false, stockStatus: value.stockStatus ?? 'IN_STOCK', variantAxisName: value.variantAxisName ?? null, categoryId: 'categoryId' in value ? value.categoryId : undefined, brandId: 'brandId' in value ? value.brandId : undefined } : null; }
async function productRecord(tx: AdminProductTransactionClient, id: string) { return await tx.product.findUnique({ where: { id }, include: productRecordInclude }) as AdminProductRecord | null; }

function effectiveVariants(existing: StoredVariant[], inputs: VariantInput[]) {
  const byId = new Map(existing.map((variant) => [variant.id, variant]));
  const submittedIds = new Set<string>();
  const updates: Array<{ existing?: StoredVariant; next: StoredVariant }> = [];
  for (const input of inputs) {
    if (input.id && submittedIds.has(input.id)) return null;
    if (input.id) submittedIds.add(input.id);
    const prior = input.id ? byId.get(input.id) : undefined;
    if (input.id && !prior) return null;
    updates.push({ existing: prior, next: { id: prior?.id ?? '', productId: prior?.productId ?? '', value: input.value.trim().replace(/\s+/gu, ' '), normalizedValue: normalizeVariantValue(input.value), priceUsdCents: input.priceUsdCents, stockStatus: input.stockStatus, imageId: input.imageId === undefined ? (prior?.imageId ?? null) : input.imageId, sortOrder: input.sortOrder, isActive: input.isActive } });
  }
  const changed = new Map(updates.filter((update) => update.existing).map((update) => [update.existing!.id, update.next]));
  const complete = existing.map((variant) => changed.get(variant.id) ?? variant);
  complete.push(...updates.filter((update) => !update.existing).map((update) => update.next));
  const values = new Set<string>();
  if (complete.some((variant) => values.has(variant.normalizedValue) || !values.add(variant.normalizedValue))) return null;
  return { complete, updates };
}

async function validateImages(tx: AdminProductTransactionClient, productId: string, updates: Array<{ next: StoredVariant }>) {
  for (const update of updates) {
    if (!update.next.imageId) continue;
    const image = await tx.productImage?.findUnique({ where: { id: update.next.imageId } });
    if (!image || image.productId !== productId) return false;
  }
  return true;
}

async function writeVariants(tx: AdminProductTransactionClient, productId: string, updates: Array<{ existing?: StoredVariant; next: StoredVariant }>) {
  if (!tx.productVariant) throw new Error('Variant transaction support is unavailable.');
  for (const { existing, next } of updates) {
    const data = { value: next.value, normalizedValue: next.normalizedValue, priceUsdCents: next.priceUsdCents, stockStatus: next.stockStatus, imageId: next.imageId, sortOrder: next.sortOrder, isActive: next.isActive };
    if (existing) await tx.productVariant.update({ where: { id: existing.id }, data });
    else await tx.productVariant.create({ data: { productId, ...data } });
  }
}

async function prepareGallery(tx: AdminProductTransactionClient, productId: string, items: GalleryInput[]) {
  if (!tx.productImage?.findMany || !tx.productImage.update || !tx.productImage.deleteMany || !tx.productImage.create || !tx.managedMedia || !tx.productVariant) throw new Error('Gallery transaction support is unavailable.');
  const existing = await tx.productImage.findMany({ where: { productId }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
  if (existing.length > 5 || existing.some((image) => image.sortOrder < 0)) return { kind: 'invalid-gallery' } as const;
  const byId = new Map(existing.map((image) => [image.id, image]));
  const kept = new Set(items.flatMap((item) => 'id' in item ? [item.id] : []));
  if ([...kept].some((id) => !byId.has(id))) return { kind: 'invalid-gallery' } as const;
  const removedIds = existing.filter((image) => !kept.has(image.id)).map((image) => image.id);
  const references = removedIds.length ? await tx.productVariant.findMany({ where: { imageId: { in: removedIds } } }) : [];
  if (references.length > 0) return { kind: 'gallery-variant-conflict' } as const;
  const mediaIds = items.flatMap((item) => 'mediaId' in item ? [item.mediaId] : []);
  const media = await tx.managedMedia.findMany({ where: { id: { in: mediaIds }, status: 'READY' }, select: { id: true, publicId: true, url: true } });
  if (media.length !== mediaIds.length || media.some((asset) => !isOwnedManagedMedia(asset))) return { kind: 'invalid-gallery' } as const;
  return { kind: 'prepared', items, existing, media } as const;
}

async function writeGallery(tx: AdminProductTransactionClient, productId: string, prepared: Extract<Awaited<ReturnType<typeof prepareGallery>>, { kind: 'prepared' }>) {
  const images = tx.productImage!;
  const kept = prepared.items.flatMap((item) => 'id' in item ? [item.id] : []);
  await images.deleteMany!({ where: { productId, ...(kept.length ? { id: { notIn: kept } } : {}) } });
  for (const [index, id] of kept.entries()) await images.update!({ where: { id }, data: { sortOrder: -(index + 1) } });
  for (const [index, item] of prepared.items.entries()) {
    if ('id' in item) {
      await images.update!({ where: { id: item.id }, data: { sortOrder: index, ...(item.altAr !== undefined ? { altAr: item.altAr } : {}), ...(item.altEn !== undefined ? { altEn: item.altEn } : {}) } });
    } else {
      const asset = prepared.media.find((entry) => entry.id === item.mediaId)!;
      await images.create!({ data: { productId, publicId: asset.publicId, url: asset.url, altAr: item.altAr ?? null, altEn: item.altEn ?? null, sortOrder: index } });
    }
  }
}

type PreparedAttribute = { input: AttributeInput; definitionId?: string; valueId?: string };

async function prepareAttributes(
  tx: AdminProductTransactionClient,
  productId: string,
  inputs: AttributeInput[],
  createMissing: boolean,
): Promise<PreparedAttribute[] | null> {
  if (!tx.productAttribute || !tx.attributeDefinition || !tx.attributeValue) throw new Error('Attribute transaction support is unavailable.');
  const existing = await tx.productAttribute.findMany({ where: { productId } });
  const byId = new Map(existing.map((attribute) => [attribute.id, attribute]));
  const submittedIds = new Set<string>();
  const definitionIds = new Set<string>();
  const prepared: PreparedAttribute[] = [];
  for (const input of inputs) {
    if (input.id && (submittedIds.has(input.id) || !byId.has(input.id))) return null;
    if (input.id) submittedIds.add(input.id);
    if ('definitionId' in input) {
      const definition = await tx.attributeDefinition.findUnique({ where: { id: input.definitionId } });
      const value = await tx.attributeValue.findUnique({ where: { id: input.valueId } });
      if (!definition || !value || value.attributeDefinitionId !== definition.id || definitionIds.has(definition.id)) return null;
      definitionIds.add(definition.id);
      prepared.push({ input, definitionId: definition.id, valueId: value.id });
    } else {
      const normalizedName = normalizeAttributeIdentity(input.nameAr);
      const definition = await tx.attributeDefinition.findUnique({ where: { normalizedName } });
      if (!definition && !createMissing) return null;
      if (definition && definitionIds.has(definition.id)) return null;
      if (definition) definitionIds.add(definition.id);
      const normalizedValue = normalizeAttributeIdentity(input.valueAr);
      const value = definition ? await tx.attributeValue.findUnique({ where: { attributeDefinitionId_normalizedValue: { attributeDefinitionId: definition.id, normalizedValue } } }) : null;
      if (!value && !createMissing) return null;
      // Do not add a value to a shared definition when the supplied English
      // label contradicts its existing English identity.
      if (!value && definition?.nameEn && input.nameEn && normalizeAttributeIdentity(definition.nameEn) !== normalizeAttributeIdentity(input.nameEn)) return null;
      prepared.push({ input, definitionId: definition?.id, valueId: value?.id });
    }
  }
  return prepared;
}

async function writeAttributes(
  tx: AdminProductTransactionClient,
  productId: string,
  prepared: PreparedAttribute[],
) {
  if (!tx.attributeDefinition || !tx.attributeValue || !tx.productAttribute) throw new Error('Attribute transaction support is unavailable.');
  const submittedIds = new Set(prepared.flatMap(({ input }) => input.id ? [input.id] : []));
  await tx.productAttribute.deleteMany({ where: { productId, ...(submittedIds.size ? { id: { notIn: [...submittedIds] } } : {}) } });
  for (const { input, definitionId: existingDefinitionId, valueId: existingValueId } of prepared) {
    let definitionId = existingDefinitionId;
    let valueId = existingValueId;
    if (!('definitionId' in input)) {
      if (!definitionId) definitionId = (await tx.attributeDefinition.create({ data: { normalizedName: normalizeAttributeIdentity(input.nameAr), nameAr: normalizeAttributeText(input.nameAr), nameEn: input.nameEn?.trim() || null } })).id;
      if (!valueId) valueId = (await tx.attributeValue.create({ data: { attributeDefinitionId: definitionId, normalizedValue: normalizeAttributeIdentity(input.valueAr), valueAr: normalizeAttributeText(input.valueAr), valueEn: input.valueEn?.trim() || null } })).id;
    }
    if (!definitionId || !valueId) throw new Error('Attribute references were not prepared.');
    const data = { attributeDefinitionId: definitionId, attributeValueId: valueId, sortOrder: input.sortOrder };
    if (input.id) await tx.productAttribute.update({ where: { id: input.id }, data });
    else await tx.productAttribute.create({ data: { productId, ...data } });
  }
}

export async function createAdminProductCore(
  input: AdminProductCreateInput,
  runner: AdminProductTransactionRunner,
  generateSku: ProductSkuGenerator = generateInternalSku,
): Promise<AdminProductCreateResult> {
  const attempts = input.sku ? 1 : 3;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const sku = input.sku ?? generateSku();
    try {
      return await runner.transaction(async (tx) => {
        const category = await tx.category.findUnique({ where: { id: input.categoryId } });
        if (!category?.isActive) return { kind: 'invalid-category' };
        const brand = await tx.brand.findUnique({ where: { id: input.brandId } });
        if (!brand?.isActive) return { kind: 'invalid-brand' };
        const { variantConfiguration, galleryConfiguration, attributeConfiguration, useCaseTagIds, laptopSpecs, ...productInput } = input;
        if (useCaseTagIds) {
          if (!tx.useCaseTag) throw new Error('Tag transaction support is unavailable.');
          const tags = await tx.useCaseTag.findMany({ where: { id: { in: useCaseTagIds }, isActive: true }, select: { id: true } });
          if (tags.length !== useCaseTagIds.length) return { kind: 'invalid-tag' };
        }
        const galleryItems = galleryConfiguration?.items ?? [];
        const mediaIds = galleryItems.map((item) => item.mediaId);
        if (variantConfiguration?.variants.some((variant) => variant.imageMediaId && !mediaIds.includes(variant.imageMediaId))) return { kind: 'invalid-image' };
        let media: Array<{ id: string; publicId: string; url: string | null }> = [];
        if (galleryConfiguration) {
          if (!tx.managedMedia || !tx.productImage?.create) throw new Error('Gallery transaction support is unavailable.');
          media = await tx.managedMedia.findMany({ where: { id: { in: mediaIds }, status: 'READY' }, select: { id: true, publicId: true, url: true } });
          if (media.length !== mediaIds.length || media.some((asset) => !isOwnedManagedMedia(asset))) return { kind: 'invalid-gallery' };
        }
        const productId = randomUUID();
        const preparedAttributes = attributeConfiguration ? await prepareAttributes(tx, productId, attributeConfiguration.items, attributeConfiguration.createMissing !== false) : null;
        if (attributeConfiguration && !preparedAttributes) return { kind: 'invalid-attribute' };
        const needsFollowup = Boolean(galleryConfiguration || attributeConfiguration || laptopSpecs);
        const representative = variantConfiguration && resolveVariantRepresentativePricing(variantConfiguration.variants);
        const product = await tx.product.create({
          data: {
            ...productInput,
            ...(needsFollowup ? { id: productId } : {}),
            sku,
            slug: input.slug ?? `product-${sku.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`,
            descriptionAr: input.descriptionAr ?? input.nameAr,
            descriptionEn: input.descriptionEn ?? null,
            stockStatus: representative?.stockStatus ?? input.stockStatus ?? 'IN_STOCK',
            ...(useCaseTagIds ? { useCaseTags: { connect: useCaseTagIds.map((id) => ({ id })) } } : {}),
            ...(variantConfiguration ? {
              isActive: false,
              variantAxisName: variantConfiguration.axisName,
              ...(!galleryConfiguration ? { variants: { create: variantConfiguration.variants.map((variant) => ({
                priceUsdCents: variant.priceUsdCents, stockStatus: variant.stockStatus, sortOrder: variant.sortOrder, isActive: variant.isActive,
                value: variant.value.trim().replace(/\s+/gu, ' '),
                normalizedValue: normalizeVariantValue(variant.value),
              })) } } : {}),
            } : {}),
          },
          include: productRecordInclude,
        });
        if (!needsFollowup) return { kind: 'created', item: mapProductForAdmin(product) };
        const imageIds = new Map<string, string>();
        for (const [sortOrder, image] of galleryItems.entries()) {
          const asset = media.find((entry) => entry.id === image.mediaId)!;
          const created = await tx.productImage!.create!({ data: { productId, publicId: asset.publicId, url: asset.url, altAr: image.altAr ?? null, altEn: image.altEn ?? null, sortOrder } }) as { id: string };
          imageIds.set(image.mediaId, created.id);
        }
        if (variantConfiguration && galleryConfiguration) {
          if (!tx.productVariant) throw new Error('Variant transaction support is unavailable.');
          for (const { imageMediaId, ...variant } of variantConfiguration.variants) {
            await tx.productVariant.create({ data: { productId, ...variant, value: variant.value.trim().replace(/\s+/gu, ' '), normalizedValue: normalizeVariantValue(variant.value), imageId: imageMediaId ? imageIds.get(imageMediaId) : null } });
          }
        }
        if (laptopSpecs) {
          if (!tx.laptopSpecs) throw new Error('Specification transaction support is unavailable.');
          await tx.laptopSpecs.upsert({ where: { productId }, create: { productId, ...laptopSpecs }, update: laptopSpecs });
        }
        if (preparedAttributes) await writeAttributes(tx, productId, preparedAttributes);
        const complete = await productRecord(tx, productId);
        if (!complete) throw new Error('Created product was not found in transaction.');
        return { kind: 'created', item: mapProductForAdmin(complete) };
      });
    } catch (error) {
      if (serializationConflict(error)) return { kind: 'conflict' };
      if (!unique(error)) throw error;
      if (input.sku || attempt === attempts - 1) return { kind: 'conflict' };
    }
  }
  return { kind: 'conflict' };
}

export async function updateAdminProductMetadataCore(input: AdminProductUpdateInput, runner: AdminProductTransactionRunner): Promise<AdminProductUpdateResult> {
  try {
    return await runner.transaction(async (tx) => {
      const current = currentProduct(await tx.product.findUnique({ where: { id: input.id } }));
      if (!current) return { kind: 'not-found' };
      if (current.updatedAt.toISOString() !== input.expectedUpdatedAt) return { kind: 'conflict' };
      if (input.categoryId) { const category = await tx.category.findUnique({ where: { id: input.categoryId } }); if (!category || !category.isActive) return { kind: 'invalid-category' }; }
      if (input.brandId) { const brand = await tx.brand.findUnique({ where: { id: input.brandId } }); if (!brand || !brand.isActive) return { kind: 'invalid-brand' }; }
      if (input.useCaseTagIds) {
        if (!tx.useCaseTag || !tx.product.update) throw new Error('Tag transaction support is unavailable.');
        const tags = await tx.useCaseTag.findMany({ where: { id: { in: input.useCaseTagIds }, isActive: true }, select: { id: true } });
        if (tags.length !== input.useCaseTagIds.length) return { kind: 'invalid-tag' };
      }
      if (input.priceUsdCents !== undefined) {
        if (!tx.offer) throw new Error('Offer transaction support is unavailable.');
        if (await tx.offer.count({ where: { productId: input.id, isEnabled: true, priceUsdCents: { gte: input.priceUsdCents } } })) return { kind: 'product-offer-price-conflict' };
      }
      const configuration = input.variantConfiguration;
      const attributeConfiguration = input.attributeConfiguration;
      let variantWrites: Array<{ existing?: StoredVariant; next: StoredVariant }> = [];
      let variantData: Record<string, unknown> = {};
      if (configuration) {
        if (!tx.productVariant || !tx.productImage || !tx.offer) throw new Error('Variant transaction support is unavailable.');
        const existing = await tx.productVariant.findMany({ where: { productId: input.id } });
        const prepared = effectiveVariants(existing, configuration.variants ?? []);
        if (!prepared) return { kind: 'invalid-variant' };
        if (!await validateImages(tx, input.id, prepared.updates)) return { kind: 'invalid-image' };
        if (configuration.enabled) {
          if (current.isActive && !isVariantPublicReleaseEnabled()) return { kind: 'variant-public-release-required' };
          if (await tx.offer.count({ where: { productId: input.id, isEnabled: true } })) return { kind: 'variant-offer-conflict' };
          const representative = resolveVariantRepresentativePricing(prepared.complete);
          variantData = { variantAxisName: configuration.axisName, stockStatus: representative.stockStatus };
        } else {
          if (prepared.complete.some((variant) => variant.isActive)) return { kind: 'variant-disable-conflict' };
          variantData = { variantAxisName: null };
        }
        variantWrites = prepared.updates;
      }
      if (input.isActive === true && (current.variantAxisName !== null || configuration?.enabled) && !isVariantPublicReleaseEnabled()) return { kind: 'variant-public-release-required' };
      if (input.isActive === true) {
        const categoryId = input.categoryId ?? current.categoryId;
        const brandId = input.brandId ?? current.brandId;
        if (!categoryId || !(await tx.category.findUnique({ where: { id: categoryId } }))?.isActive) return { kind: 'invalid-category' };
        if (!brandId || !(await tx.brand.findUnique({ where: { id: brandId } }))?.isActive) return { kind: 'invalid-brand' };
      }
      const preparedGallery = input.galleryConfiguration ? await prepareGallery(tx, input.id, input.galleryConfiguration.items) : null;
      if (preparedGallery && preparedGallery.kind !== 'prepared') return preparedGallery;
      if (preparedGallery?.kind === 'prepared') {
        const kept = new Set(preparedGallery.items.flatMap((item) => 'id' in item ? [item.id] : []));
        if (variantWrites.some(({ next }) => next.imageId && !kept.has(next.imageId))) return { kind: 'gallery-variant-conflict' };
      }
      if (attributeConfiguration && (!tx.attributeDefinition || !tx.attributeValue || !tx.productAttribute)) throw new Error('Attribute transaction support is unavailable.');
      const preparedAttributes = attributeConfiguration ? await prepareAttributes(tx, input.id, attributeConfiguration.items, attributeConfiguration.createMissing !== false) : null;
      if (attributeConfiguration && !preparedAttributes) return { kind: 'invalid-attribute' };
      const { id, expectedUpdatedAt, variantConfiguration, attributeConfiguration: ignoredAttributeConfiguration, useCaseTagIds, galleryConfiguration, laptopSpecs, ...metadata } = input;
      void expectedUpdatedAt; void variantConfiguration; void ignoredAttributeConfiguration;
      if (laptopSpecs !== undefined && !tx.laptopSpecs) throw new Error('Laptop specification transaction support is unavailable.');
      const updateData = { ...metadata, ...variantData, ...(configuration || attributeConfiguration || useCaseTagIds || galleryConfiguration || laptopSpecs !== undefined ? { updatedAt: new Date(Math.max(Date.now(), current.updatedAt.getTime() + 1)) } : {}) };
      const update = await tx.product.updateMany({ where: { id, updatedAt: current.updatedAt }, data: updateData });
      if (!update.count) return { kind: 'conflict' };
      if (useCaseTagIds) await tx.product.update!({ where: { id }, data: { useCaseTags: { set: useCaseTagIds.map((tagId) => ({ id: tagId })) } } });
      if (preparedGallery?.kind === 'prepared') await writeGallery(tx, id, preparedGallery);
      if (laptopSpecs === null) await tx.laptopSpecs!.deleteMany({ where: { productId: id } });
      else if (laptopSpecs !== undefined) await tx.laptopSpecs!.upsert({ where: { productId: id }, create: { productId: id, ...laptopSpecs }, update: laptopSpecs });
      if (variantWrites.length > 0) await writeVariants(tx, id, variantWrites);
      if (preparedAttributes) await writeAttributes(tx, id, preparedAttributes);
      const product = await productRecord(tx, id);
      return product ? { kind: 'updated', item: mapProductForAdmin(product) } : { kind: 'not-found' };
    });
  } catch (error) { if (unique(error) || serializationConflict(error)) return { kind: 'conflict' }; throw error; }
}
