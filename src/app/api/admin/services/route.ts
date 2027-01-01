import { randomUUID } from 'node:crypto';
import { getAdminAccess } from '@/lib/admin-auth';
import { isOwnedManagedMedia } from '@/lib/managed-media-ownership';
import { handleAdminDelete } from '@/lib/admin-delete-handler';
import { adminApiAuthorizationStatus, adminMutationOriginStatus } from '@/lib/admin-api-authorization';
import { adminProductListInputFromSearchParams, adminProductPagination, normalizeAdminProductListInput } from '@/lib/admin-product-contract';
import { adminServiceCreateSchema, adminServiceUpdateSchema } from '@/lib/admin-service-contract';
import { prisma } from '@/lib/prisma';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';
export async function DELETE(request: Request) { return handleAdminDelete(request, 'service'); }
const select = { id: true, slug: true, nameAr: true, nameEn: true, descriptionAr: true, descriptionEn: true, shortDescriptionAr: true, shortDescriptionEn: true, highlights: true, workflowSteps: true, isActive: true, isFeatured: true, sortOrder: true, createdAt: true, updatedAt: true, images: { orderBy: [{ sortOrder: 'asc' as const }, { id: 'asc' as const }], select: { id: true, url: true, altAr: true, altEn: true, sortOrder: true } } };

async function handle(request: Request, method: 'GET' | 'POST' | 'PATCH') {
  const requestId = randomUUID();
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'x-request-id': requestId } });
  const fail = (status: number, code: string, message: string) => json(publicApiError(requestId, { code, message }), status);
  try {
    if (method !== 'GET' && adminMutationOriginStatus(request)) return fail(403, 'ADMIN_ORIGIN_DENIED', 'Administrative browser origin is not permitted.');
    const authorization = adminApiAuthorizationStatus((await getAdminAccess()).authorization);
    if (authorization) return fail(authorization, authorization === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED', authorization === 401 ? 'Admin authentication is required.' : 'Admin access is denied.');
    if (method === 'GET') {
      const query = normalizeAdminProductListInput(adminProductListInputFromSearchParams(new URL(request.url).searchParams));
      const where = { ...(query.active === undefined ? {} : { isActive: query.active }), ...(query.q ? { OR: [{ nameAr: { contains: query.q, mode: 'insensitive' as const } }, { nameEn: { contains: query.q, mode: 'insensitive' as const } }, { slug: { contains: query.q, mode: 'insensitive' as const } }] } : {}) };
      const result = await prisma.$transaction(async (tx) => {
        const total = await tx.storeService.count({ where });
        const pagination = adminProductPagination(total, query.page, query.limit);
        const items = await tx.storeService.findMany({ where, select, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], skip: (pagination.page - 1) * pagination.limit, take: pagination.limit });
        return { items, pagination };
      }, { isolationLevel: 'RepeatableRead' });
      return json(publicApiSuccess(requestId, result));
    }
    let body: unknown;
    try { body = await request.json(); } catch { return fail(400, 'INVALID_JSON', 'Request body must be valid JSON.'); }
    if (method === 'POST') {
      const parsed = adminServiceCreateSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'VALIDATION_ERROR', 'Service fields are invalid.');
      const { galleryConfiguration, ...data } = parsed.data;
      const result = await prisma.$transaction(async (tx) => {
        const items = galleryConfiguration?.items ?? [];
        const ids = items.map((image) => image.mediaId);
        const media = ids.length ? await tx.managedMedia.findMany({ where: { id: { in: ids }, status: 'READY' }, select: { id: true, publicId: true, url: true } }) : [];
        if (media.length !== ids.length || media.some((asset) => !isOwnedManagedMedia(asset))) return { kind: 'invalid-gallery' } as const;
        const item = await tx.storeService.create({ data: { ...data, isActive: data.isActive ?? false, ...(items.length ? { images: { create: items.map((image, sortOrder) => { const asset = media.find((entry) => entry.id === image.mediaId)!; return { publicId: asset.publicId, url: asset.url!, altAr: image.altAr ?? null, altEn: image.altEn ?? null, sortOrder }; }) } } : {}) }, select });
        return { kind: 'created', item } as const;
      }, { isolationLevel: 'Serializable' });
      if (result.kind === 'invalid-gallery') return fail(400, 'INVALID_GALLERY', 'Gallery image or managed media reference is invalid.');
      const { item } = result;
      return json(publicApiSuccess(requestId, { item }), 201);
    }
    const parsed = adminServiceUpdateSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'VALIDATION_ERROR', 'Service fields are invalid.');
    const { id, expectedUpdatedAt, galleryConfiguration, ...data } = parsed.data;
    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.storeService.findUnique({ where: { id }, select: { updatedAt: true } });
      if (!current) return { kind: 'not-found' } as const;
      if (current.updatedAt.toISOString() !== expectedUpdatedAt) return { kind: 'conflict' } as const;
      const existing = galleryConfiguration ? await tx.serviceImage.findMany({ where: { serviceId: id } }) : [];
      if (existing.length > 5 || existing.some((image) => image.sortOrder < 0)) return { kind: 'invalid-gallery' } as const;
      const kept = galleryConfiguration?.items.flatMap((item) => 'id' in item ? [item.id] : []) ?? [];
      if (kept.some((imageId) => !existing.some((image) => image.id === imageId))) return { kind: 'invalid-gallery' } as const;
      const mediaIds = galleryConfiguration?.items.flatMap((item) => 'mediaId' in item ? [item.mediaId] : []) ?? [];
      const media = galleryConfiguration ? await tx.managedMedia.findMany({ where: { id: { in: mediaIds }, status: 'READY' }, select: { id: true, publicId: true, url: true } }) : [];
      if (media.length !== mediaIds.length || media.some((asset) => !isOwnedManagedMedia(asset))) return { kind: 'invalid-gallery' } as const;
      const update = await tx.storeService.updateMany({ where: { id, updatedAt: current.updatedAt }, data: { ...data, ...(galleryConfiguration ? { updatedAt: new Date() } : {}) } });
      if (!update.count) return { kind: 'conflict' } as const;
      if (galleryConfiguration) {
        await tx.serviceImage.deleteMany({ where: { serviceId: id, ...(kept.length ? { id: { notIn: kept } } : {}) } });
        for (const [index, imageId] of kept.entries()) await tx.serviceImage.update({ where: { id: imageId }, data: { sortOrder: -(index + 1) } });
        for (const [index, image] of galleryConfiguration.items.entries()) {
          if ('id' in image) await tx.serviceImage.update({ where: { id: image.id }, data: { sortOrder: index, ...(image.altAr !== undefined ? { altAr: image.altAr } : {}), ...(image.altEn !== undefined ? { altEn: image.altEn } : {}) } });
          else {
            const asset = media.find((entry) => entry.id === image.mediaId)!;
            await tx.serviceImage.create({ data: { serviceId: id, publicId: asset.publicId, url: asset.url!, altAr: image.altAr ?? null, altEn: image.altEn ?? null, sortOrder: index } });
          }
        }
      }
      const item = await tx.storeService.findUnique({ where: { id }, select });
      return item ? { kind: 'updated', item } as const : { kind: 'not-found' } as const;
    }, { isolationLevel: 'Serializable' });
    if (result.kind === 'not-found') return fail(404, 'SERVICE_NOT_FOUND', 'Service was not found.');
    if (result.kind === 'invalid-gallery') return fail(400, 'INVALID_GALLERY', 'Gallery image or managed media reference is invalid.');
    if (result.kind === 'conflict') return fail(409, 'SERVICE_CONFLICT', 'Service changed; refresh before retrying.');
    return json(publicApiSuccess(requestId, { item: result.item }));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && (error.code === 'P2002' || error.code === 'P2034')) return fail(409, 'SERVICE_CONFLICT', 'Service slug or concurrent update conflicts.');
    return fail(503, 'ADMIN_SERVICES_UNAVAILABLE', 'Service data is temporarily unavailable.');
  }
}
export async function GET(request: Request) { return handle(request, 'GET'); }
export async function POST(request: Request) { return handle(request, 'POST'); }
export async function PATCH(request: Request) { return handle(request, 'PATCH'); }
