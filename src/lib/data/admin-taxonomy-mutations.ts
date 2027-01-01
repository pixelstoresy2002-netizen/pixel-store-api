import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { taxonomyCreateWithKindSchema, taxonomyUpdateWithKindSchema, type TaxonomyKind } from '../admin-taxonomy-contract';
import { normalizeAttributeIdentity } from '../product-attributes';
import { isOwnedManagedMedia } from '../managed-media-ownership';

async function validParent(tx: Prisma.TransactionClient, parentId: string | null | undefined, self?: string) {
  const visited = new Set<string>();
  let next = parentId;
  while (next) {
    if (next === self || visited.has(next) || visited.size >= 200) return false;
    visited.add(next);
    const node = await tx.category.findUnique({ where: { id: next }, select: { parentId: true, isActive: true } });
    if (!node?.isActive) return false;
    next = node.parentId;
  }
  return true;
}

export async function mutateTaxonomy(kind: TaxonomyKind, body: unknown, update: boolean) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { kind: 'invalid' } as const;
  const raw = { ...body, kind };
  const parsed = update ? taxonomyUpdateWithKindSchema.safeParse(raw) : taxonomyCreateWithKindSchema.safeParse(raw);
  if (!parsed.success) return { kind: 'invalid' } as const;
  try {
    return await prisma.$transaction(async (tx) => {
      const value = parsed.data;
      if (!('id' in value)) {
        if (value.kind === 'categories') {
          if (!await validParent(tx, value.parentId)) return { kind: 'invalid-parent' } as const;
          const { kind: ignored, mediaId, ...data } = value; void ignored;
          const media = mediaId ? await tx.managedMedia.findUnique({ where: { id: mediaId } }) : null;
          if (mediaId && (!media || media.status !== 'READY' || !isOwnedManagedMedia(media))) return { kind: 'invalid-media' } as const;
          return { kind: 'created', item: await tx.category.create({ data: { ...data, ...(media ? { imageUrl: media.url, imagePublicId: media.publicId } : {}) } }) } as const;
        }
        if (value.kind === 'brands') {
          const { kind: ignored, ...data } = value; void ignored;
          return { kind: 'created', item: await tx.brand.create({ data: { ...data, normalizedName: normalizeAttributeIdentity(data.name) } }) } as const;
        }
        const { kind: ignored, categoryIds, ...data } = value; void ignored;
        if (categoryIds && await tx.category.count({ where: { id: { in: categoryIds }, isActive: true } }) !== categoryIds.length) return { kind: 'invalid-categories' } as const;
        return { kind: 'created', item: await tx.useCaseTag.create({ data: { ...data, ...(categoryIds ? { categories: { connect: categoryIds.map((id) => ({ id })) } } : {}) } }) } as const;
      }
      const { id, expectedUpdatedAt } = value;
      if (value.kind === 'categories') {
        const current = await tx.category.findUnique({ where: { id }, select: { id: true, updatedAt: true, parentId: true, isActive: true, _count: { select: { children: true, products: true, useCaseTags: true } } } });
        if (!current) return { kind: 'not-found' } as const;
        if (current.updatedAt.toISOString() !== expectedUpdatedAt) return { kind: 'conflict' } as const;
        if (value.isActive === false && (current._count.products || current._count.children || current._count.useCaseTags)) return { kind: 'referenced' } as const;
        if ((value.parentId !== undefined || value.isActive === true) && !await validParent(tx, value.parentId === undefined ? current.parentId : value.parentId, id)) return { kind: 'invalid-parent' } as const;
        const { kind: ignored, id: ignoredId, expectedUpdatedAt: ignoredVersion, mediaId, ...data } = value; void ignored; void ignoredId; void ignoredVersion;
        const media = mediaId ? await tx.managedMedia.findUnique({ where: { id: mediaId } }) : null;
        if (mediaId && (!media || media.status !== 'READY' || !isOwnedManagedMedia(media))) return { kind: 'invalid-media' } as const;
        const mediaData = mediaId === undefined ? {} : mediaId === null ? { imageUrl: null, imagePublicId: null } : { imageUrl: media!.url, imagePublicId: media!.publicId };
        const changed = await tx.category.updateMany({ where: { id, updatedAt: current.updatedAt }, data: { ...data, ...mediaData } });
        if (!changed.count) return { kind: 'conflict' } as const;
        return { kind: 'updated', item: await tx.category.findUniqueOrThrow({ where: { id } }) } as const;
      }
      if (value.kind === 'brands') {
        const current = await tx.brand.findUnique({ where: { id }, select: { updatedAt: true, _count: { select: { products: true } } } });
        if (!current) return { kind: 'not-found' } as const;
        if (current.updatedAt.toISOString() !== expectedUpdatedAt) return { kind: 'conflict' } as const;
        if (value.isActive === false && current._count.products) return { kind: 'referenced' } as const;
        const { kind: ignored, id: ignoredId, expectedUpdatedAt: ignoredVersion, ...data } = value; void ignored; void ignoredId; void ignoredVersion;
        const changed = await tx.brand.updateMany({ where: { id, updatedAt: current.updatedAt }, data: { ...data, ...(data.name ? { normalizedName: normalizeAttributeIdentity(data.name) } : {}) } });
        if (!changed.count) return { kind: 'conflict' } as const;
        return { kind: 'updated', item: await tx.brand.findUniqueOrThrow({ where: { id } }) } as const;
      }
      const current = await tx.useCaseTag.findUnique({ where: { id }, select: { updatedAt: true, _count: { select: { products: true, categories: true } } } });
      if (!current) return { kind: 'not-found' } as const;
      if (current.updatedAt.toISOString() !== expectedUpdatedAt) return { kind: 'conflict' } as const;
      if (value.isActive === false && (current._count.products || current._count.categories)) return { kind: 'referenced' } as const;
      const { kind: ignored, id: ignoredId, expectedUpdatedAt: ignoredVersion, categoryIds, ...data } = value; void ignored; void ignoredId; void ignoredVersion;
      if (categoryIds && await tx.category.count({ where: { id: { in: categoryIds }, isActive: true } }) !== categoryIds.length) return { kind: 'invalid-categories' } as const;
      const nextVersion = categoryIds ? new Date(Math.max(Date.now(), current.updatedAt.getTime() + 1)) : undefined;
      const changed = await tx.useCaseTag.updateMany({ where: { id, updatedAt: current.updatedAt }, data: { ...data, ...(nextVersion ? { updatedAt: nextVersion } : {}) } });
      if (!changed.count) return { kind: 'conflict' } as const;
      if (categoryIds) await tx.useCaseTag.update({ where: { id }, data: { updatedAt: nextVersion, categories: { set: categoryIds.map((categoryId) => ({ id: categoryId })) } } });
      return { kind: 'updated', item: await tx.useCaseTag.findUniqueOrThrow({ where: { id } }) } as const;
    }, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && (error.code === 'P2002' || error.code === 'P2034')) return { kind: 'conflict' } as const;
    throw error;
  }
}
