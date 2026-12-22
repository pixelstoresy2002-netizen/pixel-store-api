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

type ProductCurrent = { id: string; updatedAt: Date; isActive: boolean; stockStatus: VariantStockStatus; variantAxisName: string | null };
type ProductCurrentInput = { id: string; updatedAt: Date; isActive?: boolean; stockStatus?: VariantStockStatus; variantAxisName?: string | null };
type StoredVariant = { id: string; productId: string; value: string; normalizedValue: string; priceUsdCents: number; stockStatus: VariantStockStatus; imageId: string | null; sortOrder: number; isActive: boolean };
type VariantInput = NonNullable<AdminProductUpdateInput['variantConfiguration']> extends { variants?: infer T } ? T extends Array<infer V> ? V : never : never;
type AttributeInput = NonNullable<AdminProductUpdateInput['attributeConfiguration']>['items'][number];
type StoredAttribute = { id: string; productId: string; attributeDefinitionId: string; attributeValueId: string; sortOrder: number };

export type AdminProductTransactionClient = {
  category: { findUnique(args: unknown): Promise<{ id: string; isActive?: boolean } | null> };
  brand: { findUnique(args: unknown): Promise<{ id: string; isActive?: boolean } | null> };
  offer?: { count(args: unknown): Promise<number> };
  productImage?: { findUnique(args: unknown): Promise<{ id: string; productId: string } | null> };
  productVariant?: { findMany(args: unknown): Promise<StoredVariant[]>; create(args: unknown): Promise<StoredVariant>; update(args: unknown): Promise<StoredVariant> };
  attributeDefinition?: { findUnique(args: unknown): Promise<{ id: string } | null>; create(args: unknown): Promise<{ id: string }> };
  attributeValue?: { findUnique(args: unknown): Promise<{ id: string } | null>; create(args: unknown): Promise<{ id: string }> };
  productAttribute?: { findMany(args: unknown): Promise<StoredAttribute[]>; create(args: unknown): Promise<StoredAttribute>; update(args: unknown): Promise<StoredAttribute>; deleteMany(args: unknown): Promise<{ count: number }> };
  product: { create(args: unknown): Promise<AdminProductRecord>; findUnique(args: unknown): Promise<ProductCurrentInput | AdminProductRecord | null>; updateMany(args: unknown): Promise<{ count: number }> };
};
export type AdminProductTransactionRunner = { transaction<T>(callback: (tx: AdminProductTransactionClient) => Promise<T>): Promise<T> };
export type ProductSkuGenerator = () => string;
export type AdminProductCreateResult = { kind: 'created'; item: ReturnType<typeof mapProductForAdmin> } | { kind: 'invalid-category' } | { kind: 'invalid-brand' } | { kind: 'conflict' };
export type AdminProductUpdateResult = { kind: 'updated'; item: ReturnType<typeof mapProductForAdmin> } | { kind: 'not-found' } | { kind: 'invalid-category' } | { kind: 'invalid-brand' } | { kind: 'invalid-variant' } | { kind: 'invalid-image' } | { kind: 'invalid-attribute' } | { kind: 'variant-public-release-required' } | { kind: 'variant-offer-conflict' } | { kind: 'variant-disable-conflict' } | { kind: 'conflict' };

const productRecordInclude = { category: true, brand: true, images: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], take: 5 }, variants: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: { image: { select: { id: true, url: true } } } }, attributes: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: { attributeDefinition: true, attributeValue: true } } };
const unique = (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
function currentProduct(value: ProductCurrentInput | AdminProductRecord | null): ProductCurrent | null { return value ? { id: value.id, updatedAt: value.updatedAt, isActive: value.isActive ?? false, stockStatus: value.stockStatus ?? 'IN_STOCK', variantAxisName: value.variantAxisName ?? null } : null; }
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

async function existingAttributes(
  tx: AdminProductTransactionClient,
  productId: string,
  inputs: AttributeInput[],
): Promise<StoredAttribute[] | null> {
  if (!tx.productAttribute) throw new Error('Attribute transaction support is unavailable.');
  const existing = await tx.productAttribute.findMany({ where: { productId } });
  const byId = new Map(existing.map((attribute) => [attribute.id, attribute]));
  const submittedIds = new Set<string>();
  for (const input of inputs) {
    if (input.id && (submittedIds.has(input.id) || !byId.has(input.id))) return null;
    if (input.id) submittedIds.add(input.id);
  }
  return existing;
}

async function writeAttributes(
  tx: AdminProductTransactionClient,
  productId: string,
  inputs: AttributeInput[],
) {
  if (!tx.attributeDefinition || !tx.attributeValue || !tx.productAttribute) throw new Error('Attribute transaction support is unavailable.');
  const submittedIds = new Set(inputs.flatMap((input) => input.id ? [input.id] : []));
  await tx.productAttribute.deleteMany({ where: { productId, ...(submittedIds.size ? { id: { notIn: [...submittedIds] } } : {}) } });
  for (const input of inputs) {
    const normalizedName = normalizeAttributeIdentity(input.nameAr);
    let definition = await tx.attributeDefinition.findUnique({ where: { normalizedName } });
    if (!definition) definition = await tx.attributeDefinition.create({ data: { normalizedName, nameAr: normalizeAttributeText(input.nameAr), nameEn: input.nameEn?.trim() || null } });
    const normalizedValue = normalizeAttributeIdentity(input.valueAr);
    let value = await tx.attributeValue.findUnique({ where: { attributeDefinitionId_normalizedValue: { attributeDefinitionId: definition.id, normalizedValue } } });
    if (!value) value = await tx.attributeValue.create({ data: { attributeDefinitionId: definition.id, normalizedValue, valueAr: normalizeAttributeText(input.valueAr), valueEn: input.valueEn?.trim() || null } });
    const data = { attributeDefinitionId: definition.id, attributeValueId: value.id, sortOrder: input.sortOrder };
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
        const product = await tx.product.create({
          data: {
            ...input,
            sku,
            descriptionAr: input.descriptionAr ?? input.nameAr,
            descriptionEn: input.descriptionEn ?? null,
            stockStatus: 'IN_STOCK',
          },
          include: productRecordInclude,
        });
        return { kind: 'created', item: mapProductForAdmin(product) };
      });
    } catch (error) {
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
      if (attributeConfiguration && (!tx.attributeDefinition || !tx.attributeValue || !tx.productAttribute)) throw new Error('Attribute transaction support is unavailable.');
      if (attributeConfiguration) {
        if (!await existingAttributes(tx, input.id, attributeConfiguration.items)) return { kind: 'invalid-attribute' };
      }
      const { id, expectedUpdatedAt, variantConfiguration, attributeConfiguration: ignoredAttributeConfiguration, ...metadata } = input;
      void expectedUpdatedAt; void variantConfiguration; void ignoredAttributeConfiguration;
      const updateData = { ...metadata, ...variantData, ...(configuration || attributeConfiguration ? { updatedAt: new Date() } : {}) };
      const update = await tx.product.updateMany({ where: { id, updatedAt: current.updatedAt }, data: updateData });
      if (!update.count) return { kind: 'conflict' };
      if (variantWrites.length > 0) await writeVariants(tx, id, variantWrites);
      if (attributeConfiguration) await writeAttributes(tx, id, attributeConfiguration.items);
      const product = await productRecord(tx, id);
      return product ? { kind: 'updated', item: mapProductForAdmin(product) } : { kind: 'not-found' };
    });
  } catch (error) { if (unique(error)) return { kind: 'conflict' }; throw error; }
}
