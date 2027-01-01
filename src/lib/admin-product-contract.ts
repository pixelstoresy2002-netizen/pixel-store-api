import { z } from 'zod';

import { normalizeVariantValue } from './product-variants.ts';
import { normalizeAttributeIdentity } from './product-attributes.ts';

export const ADMIN_PRODUCT_PAGE_SIZE = 20;
export const ADMIN_PRODUCT_MAX_PAGE_SIZE = 50;

const sortFields = ['updatedAt', 'createdAt', 'priceUsd', 'name', 'sku'] as const;
const sortOrders = ['asc', 'desc'] as const;
const skuSchema = z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
const optionalText = (maximum: number) => z.preprocess(
  (value) => typeof value === 'string' && value.trim() === '' ? null : value,
  z.string().trim().min(1).max(maximum).nullable().optional(),
);

export const adminProductListInputSchema = z.object({
  page: z.number().int().min(1).max(10_000).default(1),
  limit: z.number().int().min(1).max(ADMIN_PRODUCT_MAX_PAGE_SIZE).default(ADMIN_PRODUCT_PAGE_SIZE),
  q: z.string().trim().max(120).optional(),
  categoryId: z.uuid().optional(),
  brandId: z.uuid().optional(),
  condition: z.enum(['NEW', 'USED']).optional(),
  active: z.boolean().optional(),
  sort: z.enum(sortFields).default('updatedAt'),
  order: z.enum(sortOrders).default('desc'),
});

const adminProductVariantValueSchema = z.object({
  id: z.uuid().optional(),
  value: z.string().trim().min(1).max(120),
  priceUsdCents: z.number().int().min(0).max(100_000_000),
  stockStatus: z.enum(['IN_STOCK', 'OUT_OF_STOCK', 'ON_REQUEST']),
  imageId: z.uuid().nullable().optional(),
  sortOrder: z.number().int().min(0).max(10_000),
  isActive: z.boolean(),
}).strict();

function uniqueVariantValues(
  configuration: { variants?: Array<{ value: string }> },
  context: z.RefinementCtx,
) {
  const values = new Set<string>();
  for (const [index, variant] of (configuration.variants ?? []).entries()) {
    const normalized = normalizeVariantValue(variant.value);
    if (values.has(normalized)) {
      context.addIssue({
        code: 'custom',
        message: 'Variant values must be unique after normalization.',
        path: ['variants', index, 'value'],
      });
    }
    values.add(normalized);
  }
}

export const adminProductVariantConfigurationSchema = z.discriminatedUnion('enabled', [
  z.object({
    enabled: z.literal(true),
    axisName: z.string().trim().min(1).max(80),
    variants: z.array(adminProductVariantValueSchema).min(1).max(100),
  }).strict().superRefine((configuration, context) => {
    uniqueVariantValues(configuration, context);
    if (!configuration.variants.some((variant) => variant.isActive)) {
      context.addIssue({ code: 'custom', message: 'An enabled configuration needs one active variant.', path: ['variants'] });
    }
  }),
  z.object({
    enabled: z.literal(false),
    variants: z.array(adminProductVariantValueSchema).max(100).optional(),
  }).strict().superRefine(uniqueVariantValues),
]);

export type AdminProductVariantConfigurationInput = z.infer<typeof adminProductVariantConfigurationSchema>;

// A new product has no owned images or existing variant IDs to reference.
const initialVariantValueSchema = adminProductVariantValueSchema.omit({ id: true, imageId: true }).extend({ imageMediaId: z.uuid().nullable().optional() });
const initialVariantConfigurationSchema = z.object({
  enabled: z.literal(true),
  axisName: z.string().trim().min(1).max(80),
  variants: z.array(initialVariantValueSchema).min(1).max(100),
}).strict().superRefine((configuration, context) => {
  uniqueVariantValues(configuration, context);
  if (!configuration.variants.some((variant) => variant.isActive)) {
    context.addIssue({ code: 'custom', message: 'An enabled configuration needs one active variant.', path: ['variants'] });
  }
});

const adminProductAttributeSchema = z.object({
  id: z.uuid().optional(),
  nameAr: z.string().trim().min(1).max(80),
  nameEn: z.string().trim().min(1).max(80).nullable().optional(),
  valueAr: z.string().trim().min(1).max(160),
  valueEn: z.string().trim().min(1).max(160).nullable().optional(),
  sortOrder: z.number().int().min(0).max(10_000),
}).strict();

const adminProductAttributeReferenceSchema = z.object({
  id: z.uuid().optional(),
  definitionId: z.uuid(),
  valueId: z.uuid(),
  sortOrder: z.number().int().min(0).max(10_000),
}).strict();

export const adminProductAttributeConfigurationSchema = z.object({
  items: z.array(z.union([adminProductAttributeSchema, adminProductAttributeReferenceSchema])).max(40),
  createMissing: z.boolean().optional(),
}).strict().superRefine((configuration, context) => {
  const names = new Set<string>();
  const definitions = new Set<string>();
  for (const [index, attribute] of configuration.items.entries()) {
    if ('definitionId' in attribute) {
      if (definitions.has(attribute.definitionId)) context.addIssue({ code: 'custom', message: 'Definitions must be unique.', path: ['items', index, 'definitionId'] });
      definitions.add(attribute.definitionId);
      continue;
    }
    const normalized = normalizeAttributeIdentity(attribute.nameAr);
    if (names.has(normalized)) {
      context.addIssue({ code: 'custom', message: 'Attribute names must be unique after normalization.', path: ['items', index, 'nameAr'] });
    }
    names.add(normalized);
  }
});

const galleryText = optionalText(500);
const existingGalleryItemSchema = z.object({ id: z.uuid(), altAr: galleryText, altEn: galleryText }).strict();
const newGalleryItemSchema = z.object({ mediaId: z.uuid(), altAr: galleryText, altEn: galleryText }).strict();
export const adminProductGalleryConfigurationSchema = z.object({
  items: z.array(z.union([existingGalleryItemSchema, newGalleryItemSchema])).max(5),
}).strict().superRefine((configuration, context) => {
  const ids = new Set<string>();
  for (const [index, item] of configuration.items.entries()) {
    const key = 'id' in item ? `image:${item.id}` : `media:${item.mediaId}`;
    if (ids.has(key)) context.addIssue({ code: 'custom', message: 'Image references must be unique.', path: ['items', index] });
    ids.add(key);
  }
});

export const adminProductInitialGalleryConfigurationSchema = z.object({
  items: z.array(newGalleryItemSchema).max(5),
}).strict().superRefine(({ items }, context) => {
  const ids = new Set<string>();
  for (const [index, item] of items.entries()) {
    if (ids.has(item.mediaId)) context.addIssue({ code: 'custom', message: 'Image references must be unique.', path: ['items', index] });
    ids.add(item.mediaId);
  }
});

export const adminProductCreateSchema = z.object({
  sku: z.preprocess((value) => typeof value === 'string' && value.trim() === '' ? undefined : value, skuSchema.optional()),
  slug: z.string().trim().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  nameAr: z.string().trim().min(1).max(200), nameEn: optionalText(200),
  descriptionAr: z.string().trim().min(1).max(10_000).optional(), descriptionEn: optionalText(10_000),
  priceUsdCents: z.number().int().min(0).max(100_000_000), categoryId: z.uuid(), brandId: z.uuid(),
  condition: z.enum(['NEW', 'USED']).optional(), stockStatus: z.enum(['IN_STOCK', 'OUT_OF_STOCK', 'ON_REQUEST']).optional(),
  isFeatured: z.boolean().optional(), isBestSeller: z.boolean().optional(), isNewArrival: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(), isActive: z.boolean().optional(),
  useCaseTagIds: z.array(z.uuid()).max(20).refine((ids) => new Set(ids).size === ids.length, 'Tag IDs must be unique.').optional(),
  galleryConfiguration: adminProductInitialGalleryConfigurationSchema.optional(),
  laptopSpecs: z.object({ processor: optionalText(200), memory: optionalText(200), storage: optionalText(200), display: optionalText(200) }).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one specification.').nullable().optional(),
  variantConfiguration: initialVariantConfigurationSchema.optional(),
  attributeConfiguration: adminProductAttributeConfigurationSchema.optional(),
}).strict().superRefine((input, context) => {
  if (input.variantConfiguration && input.isActive === true) context.addIssue({ code: 'custom', message: 'New variant products must be hidden.', path: ['isActive'] });
  input.attributeConfiguration?.items.forEach((item, index) => {
    if (item.id) context.addIssue({ code: 'custom', message: 'Existing product association IDs cannot be used when creating a product.', path: ['attributeConfiguration', 'items', index, 'id'] });
  });
});

export type AdminProductCreateInput = z.infer<typeof adminProductCreateSchema>;

export type AdminProductAttributeConfigurationInput = z.infer<typeof adminProductAttributeConfigurationSchema>;

export const adminProductUpdateSchema = z.object({
  id: z.uuid(),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
  sku: skuSchema.optional(),
  slug: z.string().trim().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  nameAr: z.string().trim().min(1).max(200).optional(),
  nameEn: optionalText(200),
  descriptionAr: z.string().trim().min(1).max(10_000).optional(),
  descriptionEn: optionalText(10_000),
  condition: z.enum(['NEW', 'USED']).optional(),
  stockStatus: z.enum(['IN_STOCK', 'OUT_OF_STOCK', 'ON_REQUEST']).optional(),
  priceUsdCents: z.number().int().min(0).max(100_000_000).optional(),
  isFeatured: z.boolean().optional(),
  isBestSeller: z.boolean().optional(),
  isNewArrival: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
  useCaseTagIds: z.array(z.uuid()).max(20).refine((ids) => new Set(ids).size === ids.length, 'Tag IDs must be unique.').optional(),
  galleryConfiguration: adminProductGalleryConfigurationSchema.optional(),
  laptopSpecs: z.object({ processor: optionalText(200), memory: optionalText(200), storage: optionalText(200), display: optionalText(200) }).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one specification.').nullable().optional(),
  isActive: z.boolean().optional(),
  categoryId: z.uuid().optional(),
  brandId: z.uuid().optional(),
  variantConfiguration: adminProductVariantConfigurationSchema.optional(),
  attributeConfiguration: adminProductAttributeConfigurationSchema.optional(),
}).strict().refine((input) => Object.keys(input).some((key) => !['id', 'expectedUpdatedAt'].includes(key)), {
  message: 'At least one editable field is required.',
});

export type AdminProductUpdateInput = z.infer<typeof adminProductUpdateSchema>;

export type AdminProductListInput = z.input<typeof adminProductListInputSchema>;
export type NormalizedAdminProductListInput = z.output<typeof adminProductListInputSchema> & {
  skip: number;
};

function finiteNumber(value: string | null) {
  if (!value?.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function boundedInteger(value: string | null, fallback: number, maximum: number) {
  const parsed = finiteNumber(value);
  if (parsed === undefined || parsed < 1) return fallback;
  return Math.min(Math.trunc(parsed), maximum);
}

function parsedValue<T>(schema: z.ZodType<T>, value: string | null): T | undefined {
  if (!value?.trim()) return undefined;
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** Invalid optional filters are ignored; pagination and sorting fall back safely. */
export function adminProductListInputFromSearchParams(params: URLSearchParams): AdminProductListInput {
  const q = params.get('q')?.trim().replace(/\s+/gu, ' ');
  const active = parsedValue(z.enum(['true', 'false']), params.get('active'));
  return {
    page: boundedInteger(params.get('page'), 1, 10_000),
    limit: boundedInteger(params.get('limit'), ADMIN_PRODUCT_PAGE_SIZE, ADMIN_PRODUCT_MAX_PAGE_SIZE),
    ...(q ? { q } : {}),
    ...(parsedValue(z.uuid(), params.get('categoryId')) ? { categoryId: parsedValue(z.uuid(), params.get('categoryId')) } : {}),
    ...(parsedValue(z.uuid(), params.get('brandId')) ? { brandId: parsedValue(z.uuid(), params.get('brandId')) } : {}),
    ...(parsedValue(z.enum(['NEW', 'USED']), params.get('condition')) ? { condition: parsedValue(z.enum(['NEW', 'USED']), params.get('condition')) } : {}),
    ...(active !== undefined ? { active: active === 'true' } : {}),
    ...(parsedValue(z.enum(sortFields), params.get('sort')) ? { sort: parsedValue(z.enum(sortFields), params.get('sort')) } : {}),
    ...(parsedValue(z.enum(sortOrders), params.get('order')) ? { order: parsedValue(z.enum(sortOrders), params.get('order')) } : {}),
  };
}

export function adminProductReferencesRequested(params: URLSearchParams) {
  return params.get('includeReferences') === 'true';
}

export function normalizeAdminProductListInput(
  input: AdminProductListInput = {},
): NormalizedAdminProductListInput {
  const parsed = adminProductListInputSchema.parse(input);
  return { ...parsed, skip: (parsed.page - 1) * parsed.limit };
}

export function adminProductPagination(total: number, page: number, limit: number) {
  const totalPages = Math.ceil(total / limit);
  return {
    page: totalPages > 0 ? Math.min(page, totalPages) : 1,
    limit,
    total,
    totalPages,
  };
}
