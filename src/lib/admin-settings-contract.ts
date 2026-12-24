import { z } from 'zod';

const optionalText = (limit: number) => z.string().trim().min(1).max(limit).nullable().optional();
const socialUrl = z.string().trim().url().max(2048).refine((value) => {
  try { return ['https:', 'http:'].includes(new URL(value).protocol); } catch { return false; }
}, 'Only HTTP(S) links are supported.').nullable().optional();

export const adminSettingsUpdateSchema = z.object({
  id: z.uuid(), expectedUpdatedAt: z.string().datetime({ offset: true }),
  storeNameAr: z.string().trim().min(1).max(200).optional(),
  storeNameEn: z.string().trim().min(1).max(200).optional(),
  storeDescriptionAr: optionalText(10000), storeDescriptionEn: optionalText(10000),
  usdToSypRate: z.number().int().min(1).max(2147483647).optional(),
  phone: optionalText(64), whatsapp: optionalText(64),
  email: z.string().trim().email().max(320).nullable().optional(),
  addressAr: optionalText(1000), addressEn: optionalText(1000),
  facebook: socialUrl, instagram: socialUrl,
}).strict().refine((value) => Object.keys(value).some((key) => key !== 'id' && key !== 'expectedUpdatedAt'), 'At least one field is required.');

export type AdminSettingsUpdateInput = z.infer<typeof adminSettingsUpdateSchema>;
