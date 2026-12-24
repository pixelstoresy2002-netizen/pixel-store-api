import { z } from 'zod';

const fields = {
  titleAr: z.string().trim().min(1).max(200), titleEn: z.string().trim().min(1).max(200),
  descriptionAr: z.string().trim().min(1).max(10000).nullable().optional(), descriptionEn: z.string().trim().min(1).max(10000).nullable().optional(),
  priceUsdCents: z.number().int().min(0).max(100000000), startsAt: z.string().datetime({ offset: true }), endsAt: z.string().datetime({ offset: true }),
  isEnabled: z.boolean().optional(), isExclusive: z.boolean().optional(), sortOrder: z.number().int().min(0).max(10000).optional(),
};
export const adminOfferCreateSchema = z.object({ productId: z.uuid(), ...fields }).strict().refine((value) => Date.parse(value.startsAt) < Date.parse(value.endsAt), { message: 'Start must precede end.', path: ['endsAt'] });
export const adminOfferUpdateSchema = z.object(fields).partial().extend({ id: z.uuid(), expectedUpdatedAt: z.string().datetime({ offset: true }) }).strict().refine((value) => Object.keys(value).some((key) => key !== 'id' && key !== 'expectedUpdatedAt'), 'At least one editable field is required.');
export type AdminOfferCreateInput = z.infer<typeof adminOfferCreateSchema>;
export type AdminOfferUpdateInput = z.infer<typeof adminOfferUpdateSchema>;

export function offerState(offer: { isEnabled: boolean; startsAt: Date; endsAt: Date }, now: Date) {
  if (!offer.isEnabled) return 'DISABLED' as const;
  if (now < offer.startsAt) return 'SCHEDULED' as const;
  if (now >= offer.endsAt) return 'EXPIRED' as const;
  return 'ACTIVE' as const;
}
