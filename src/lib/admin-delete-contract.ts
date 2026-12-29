import { z } from 'zod';

/** Destructive operations use the version most recently read by the administrator. */
export const adminDeleteSchema = z.object({
  id: z.uuid(),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
}).strict();
export type AdminDeleteInput = z.infer<typeof adminDeleteSchema>;
export type AdminDeleteKind = 'product' | 'category' | 'brand' | 'tag' | 'offer' | 'banner' | 'service' | 'customer-request';
