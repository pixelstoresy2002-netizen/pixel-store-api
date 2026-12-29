import type { Prisma } from '../../generated/prisma/client.ts';
import type { AdminVariantDeleteInput } from '../admin-variant-delete-contract.ts';

/** Archive first; historical snapshots retain the archived variant identity. */
export async function deleteAdminVariant(tx: Prisma.TransactionClient, input: AdminVariantDeleteInput) {
  await tx.$queryRaw`SELECT id FROM "ProductVariant" WHERE id = ${input.id}::uuid AND "productId" = ${input.productId}::uuid FOR UPDATE`;
  const product = await tx.product.findUnique({ where: { id: input.productId }, select: { id: true, updatedAt: true } });
  if (!product) return { kind: 'not-found' } as const;
  if (product.updatedAt.getTime() !== new Date(input.expectedUpdatedAt).getTime()) return { kind: 'conflict' } as const;
  const variant = await tx.productVariant.findUnique({ where: { id: input.id }, select: { id: true, productId: true, isActive: true } });
  if (!variant || variant.productId !== input.productId) return { kind: 'not-found' } as const;
  if (variant.isActive) return { kind: 'active' } as const;
  if (await tx.customerRequest.count({ where: { variantIdSnapshot: input.id } })) return { kind: 'historical' } as const;
  const nextVersion = new Date(Math.max(Date.now(), product.updatedAt.getTime() + 1));
  const updated = await tx.product.updateMany({ where: { id: product.id, updatedAt: product.updatedAt }, data: { updatedAt: nextVersion } });
  if (updated.count !== 1) return { kind: 'conflict' } as const;
  const removed = await tx.productVariant.deleteMany({ where: { id: input.id, productId: input.productId, isActive: false } });
  if (removed.count !== 1) throw new Error('VARIANT_DELETE_CONFLICT');
  return { kind: 'deleted', id: input.id } as const;
}
