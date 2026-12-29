import type { Prisma } from '../../generated/prisma/client.ts';
import type { AdminDeleteInput } from '../admin-delete-contract.ts';

/** Marking the record prevents new READY attachments while the provider call runs. */
export async function reserveMediaDeletion(tx: Prisma.TransactionClient, input: AdminDeleteInput, cloudName: string) {
  const item = await tx.managedMedia.findUnique({ where: { id: input.id } });
  if (!item) return { kind: 'not-found' } as const;
  if (item.updatedAt.getTime() !== new Date(input.expectedUpdatedAt).getTime()) return { kind: 'conflict' } as const;
  if (!['READY', 'DELETE_PENDING'].includes(item.status)) return { kind: 'pending' } as const;
  if (item.publicId !== `pixel-store/prelaunch/${item.id}` || !item.url) return { kind: 'invalid-owner' } as const;
  let url: URL;
  try { url = new URL(item.url); } catch { return { kind: 'invalid-owner' } as const; }
  const prefix = `/${cloudName}/image/upload/`;
  const asset = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length).replace(/^v\d+\//u, '') : '';
  if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || url.port || url.username || url.password || url.search || url.hash || !['png', 'jpg', 'jpeg', 'webp'].some((ext) => asset === `${item.publicId}.${ext}`)) return { kind: 'invalid-owner' } as const;
  const sameImage = { OR: [{ publicId: item.publicId }, { url: item.url }, { url: { contains: item.publicId } }] };
  const [products, services, categories, brands, banners] = await Promise.all([
    tx.productImage.count({ where: sameImage }),
    tx.serviceImage.count({ where: sameImage }),
    tx.category.count({ where: { OR: [{ imagePublicId: item.publicId }, { imageUrl: item.url }, { imageUrl: { contains: item.publicId } }] } }),
    tx.brand.count({ where: { OR: [{ logoPublicId: item.publicId }, { logoUrl: item.url }, { logoUrl: { contains: item.publicId } }] } }),
    tx.homepageBanner.count({ where: { OR: [{ imagePublicId: item.publicId }, { imageUrl: item.url }, { imageUrl: { contains: item.publicId } }] } }),
  ]);
  if (products || services || categories || brands || banners) return { kind: 'referenced' } as const;
  if (item.status === 'READY') {
    const updated = await tx.managedMedia.updateMany({ where: { id: item.id, status: 'READY', updatedAt: item.updatedAt }, data: { status: 'DELETE_PENDING' } });
    if (updated.count !== 1) return { kind: 'conflict' } as const;
  }
  return { kind: 'reserved', id: item.id, publicId: item.publicId } as const;
}
