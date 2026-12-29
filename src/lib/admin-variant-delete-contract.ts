import { z } from 'zod';

export const adminVariantDeleteSchema = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
}).strict();
export type AdminVariantDeleteInput = z.infer<typeof adminVariantDeleteSchema>;
