import type { Prisma } from '../../generated/prisma/client.ts';
import type { AdminDeleteInput, AdminDeleteKind } from '../admin-delete-contract.ts';

/** Run inside a serializable transaction; database foreign keys remain authoritative. */
export async function deleteAdminRecord(tx: Prisma.TransactionClient, kind: AdminDeleteKind, input: AdminDeleteInput) {
  const { id, expectedUpdatedAt } = input;
  const select = { id: true, updatedAt: true } as const;
  const record = kind === 'product' ? await tx.product.findUnique({ where: { id }, select })
    : kind === 'category' ? await tx.category.findUnique({ where: { id }, select })
      : kind === 'brand' ? await tx.brand.findUnique({ where: { id }, select })
        : kind === 'tag' ? await tx.useCaseTag.findUnique({ where: { id }, select })
          : kind === 'offer' ? await tx.offer.findUnique({ where: { id }, select })
            : kind === 'banner' ? await tx.homepageBanner.findUnique({ where: { id }, select })
              : kind === 'service' ? await tx.storeService.findUnique({ where: { id }, select })
                : await tx.customerRequest.findUnique({ where: { id }, select });
  if (!record) return { kind: 'not-found' } as const;
  if (record.updatedAt.getTime() !== new Date(expectedUpdatedAt).getTime()) return { kind: 'conflict' } as const;
  if (kind === 'category') {
    const [products, children] = await Promise.all([
      tx.product.count({ where: { categoryId: id } }), tx.category.count({ where: { parentId: id } }),
    ]);
    if (products || children) return { kind: 'referenced' } as const;
  }
  if (kind === 'brand' && await tx.product.count({ where: { brandId: id } })) return { kind: 'referenced' } as const;
  const where = { id, updatedAt: record.updatedAt };
  const deleted = kind === 'product' ? await tx.product.deleteMany({ where })
    : kind === 'category' ? await tx.category.deleteMany({ where })
      : kind === 'brand' ? await tx.brand.deleteMany({ where })
        : kind === 'tag' ? await tx.useCaseTag.deleteMany({ where })
          : kind === 'offer' ? await tx.offer.deleteMany({ where })
            : kind === 'banner' ? await tx.homepageBanner.deleteMany({ where })
              : kind === 'service' ? await tx.storeService.deleteMany({ where })
                : await tx.customerRequest.deleteMany({ where });
  return deleted.count === 1 ? { kind: 'deleted', id } as const : { kind: 'conflict' } as const;
}
