import { z } from 'zod';
const text = (max: number) => z.string().trim().min(1).max(max);
const optional = (max: number) => text(max).nullable().optional();
const fields = {
  kind: z.enum(['HERO', 'PROMO']), titleAr: text(200), titleEn: text(200), subtitleAr: optional(1000), subtitleEn: optional(1000),
  destinationUrl: z.enum(['/', '/catalog', '/offers', '/services', '/contact']).nullable().optional(),
  destinationLabelAr: optional(100), destinationLabelEn: optional(100), isActive: z.boolean().optional(), sortOrder: z.number().int().min(0).max(10000).optional(),
};
export const adminBannerCreateSchema = z.object({ ...fields, mediaId: z.uuid() }).strict();
export const adminBannerUpdateSchema = z.object(fields).partial().extend({ id: z.uuid(), expectedUpdatedAt: z.string().datetime({ offset: true }), mediaId: z.uuid().optional() }).strict().refine((value) => Object.keys(value).some((key) => key !== 'id' && key !== 'expectedUpdatedAt'), 'At least one editable field is required.');
