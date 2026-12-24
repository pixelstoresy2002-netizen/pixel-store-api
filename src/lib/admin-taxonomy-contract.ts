import { z } from 'zod';
const slug = z.string().trim().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const localized = z.string().trim().min(1).max(200);
const common = { slug, sortOrder: z.number().int().min(0).max(10000).optional(), isActive: z.boolean().optional() };
const schemas = {
  categories: z.object({ ...common, nameAr: localized, nameEn: localized, parentId: z.uuid().nullable().optional(), mediaId: z.uuid().nullable().optional() }).strict(),
  brands: z.object({ ...common, name: localized }).strict(),
  'use-case-tags': z.object({ ...common, nameAr: localized, nameEn: localized, categoryIds: z.array(z.uuid()).max(100).refine((ids) => new Set(ids).size === ids.length, 'Category IDs must be unique.').optional() }).strict(),
};
export type TaxonomyKind = keyof typeof schemas;
export function isTaxonomyKind(value: string): value is TaxonomyKind { return Object.hasOwn(schemas, value); }
export const taxonomyCreateWithKindSchema = z.discriminatedUnion('kind', [schemas.categories.extend({ kind: z.literal('categories') }), schemas.brands.extend({ kind: z.literal('brands') }), schemas['use-case-tags'].extend({ kind: z.literal('use-case-tags') })]);
const version = { id: z.uuid(), expectedUpdatedAt: z.string().datetime({ offset: true }) };
export const taxonomyUpdateWithKindSchema = z.discriminatedUnion('kind', [schemas.categories.partial().extend({ ...version, kind: z.literal('categories') }), schemas.brands.partial().extend({ ...version, kind: z.literal('brands') }), schemas['use-case-tags'].partial().extend({ ...version, kind: z.literal('use-case-tags') })]).superRefine((value, context) => {
  if (!Object.keys(value).some((key) => !['id', 'expectedUpdatedAt', 'kind'].includes(key))) context.addIssue({ code: 'custom', message: 'At least one editable field is required.' });
});
