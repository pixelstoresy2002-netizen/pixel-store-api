import { randomUUID } from 'node:crypto';
import { getAdminAccess } from '@/lib/admin-auth';
import { isOwnedManagedMedia } from '@/lib/managed-media-ownership';
import { handleAdminDelete } from '@/lib/admin-delete-handler';
import { adminApiAuthorizationStatus, adminMutationOriginStatus } from '@/lib/admin-api-authorization';
import { adminBannerCreateSchema, adminBannerUpdateSchema } from '@/lib/admin-banner-contract';
import { adminProductListInputFromSearchParams, adminProductPagination, normalizeAdminProductListInput } from '@/lib/admin-product-contract';
import { prisma } from '@/lib/prisma';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';
export async function DELETE(request: Request) { return handleAdminDelete(request, 'banner'); }
async function handle(request: Request, method: 'GET' | 'POST' | 'PATCH') {
  const requestId = randomUUID();
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'x-request-id': requestId } });
  const fail = (status: number, code: string, message: string) => json(publicApiError(requestId, { code, message }), status);
  try {
    if (method !== 'GET' && adminMutationOriginStatus(request)) return fail(403, 'ADMIN_ORIGIN_DENIED', 'Administrative browser origin is not permitted.');
    const authorization = adminApiAuthorizationStatus((await getAdminAccess()).authorization);
    if (authorization) return fail(authorization, authorization === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED', authorization === 401 ? 'Admin authentication is required.' : 'Admin access is denied.');
    if (method === 'GET') {
      const params = new URL(request.url).searchParams;
      const query = normalizeAdminProductListInput(adminProductListInputFromSearchParams(params));
      const kind = params.get('kind');
      if (kind && kind !== 'HERO' && kind !== 'PROMO') return fail(400, 'VALIDATION_ERROR', 'Banner kind is invalid.');
      const bannerKind: 'HERO' | 'PROMO' | undefined = kind === 'HERO' ? 'HERO' : kind === 'PROMO' ? 'PROMO' : undefined;
      const where = { ...(bannerKind ? { kind: bannerKind } : {}), ...(query.active === undefined ? {} : { isActive: query.active }) };
      const data = await prisma.$transaction(async (tx) => {
        const total = await tx.homepageBanner.count({ where });
        const pagination = adminProductPagination(total, query.page, query.limit);
        const items = await tx.homepageBanner.findMany({ where, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], skip: (pagination.page - 1) * pagination.limit, take: pagination.limit });
        return { items, pagination };
      }, { isolationLevel: 'RepeatableRead' });
      return json(publicApiSuccess(requestId, data));
    }
    let body: unknown;
    try { body = await request.json(); } catch { return fail(400, 'INVALID_JSON', 'Request body must be valid JSON.'); }
    const parsed = method === 'POST' ? adminBannerCreateSchema.safeParse(body) : adminBannerUpdateSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'VALIDATION_ERROR', 'Banner fields are invalid.');
    const result = await prisma.$transaction(async (tx) => {
      const value = parsed.data;
      const updating = 'id' in value;
      const current = updating ? await tx.homepageBanner.findUnique({ where: { id: value.id } }) : null;
      if (updating && !current) return { kind: 'not-found' } as const;
      if (updating && current?.updatedAt.toISOString() !== value.expectedUpdatedAt) return { kind: 'conflict' } as const;
      const targetKind = value.kind ?? current!.kind;
      if (!current || targetKind !== current.kind) {
        const total = await tx.homepageBanner.count({ where: { kind: targetKind } });
        if (total >= (targetKind === 'HERO' ? 5 : 2)) return { kind: 'limit' } as const;
      }
      const media = value.mediaId ? await tx.managedMedia.findUnique({ where: { id: value.mediaId } }) : null;
      if (value.mediaId && (!media || media.status !== 'READY' || !isOwnedManagedMedia(media))) return { kind: 'invalid-media' } as const;
      if (!updating) {
        if (!media?.url) return { kind: 'invalid-media' } as const;
        const { mediaId, ...data } = value; void mediaId;
        return { kind: 'created', item: await tx.homepageBanner.create({ data: { ...data, imageUrl: media.url, imagePublicId: media.publicId, isActive: data.isActive ?? false } }) } as const;
      }
      const { id, expectedUpdatedAt, mediaId, ...data } = value; void expectedUpdatedAt; void mediaId;
      const updated = await tx.homepageBanner.updateMany({ where: { id, updatedAt: current!.updatedAt }, data: { ...data, ...(media?.url ? { imageUrl: media.url, imagePublicId: media.publicId } : {}) } });
      if (!updated.count) return { kind: 'conflict' } as const;
      return { kind: 'updated', item: await tx.homepageBanner.findUniqueOrThrow({ where: { id } }) } as const;
    }, { isolationLevel: 'Serializable' });
    if (result.kind === 'not-found') return fail(404, 'BANNER_NOT_FOUND', 'Banner was not found.');
    if (result.kind === 'invalid-media') return fail(400, 'INVALID_MEDIA', 'Managed image was not found or is not ready.');
    if (result.kind === 'limit') return fail(409, 'BANNER_LIMIT', 'Banner group limit reached.');
    if (result.kind === 'conflict') return fail(409, 'BANNER_CONFLICT', 'Banner changed; refresh before retrying.');
    return json(publicApiSuccess(requestId, { item: result.item }), result.kind === 'created' ? 201 : 200);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && (error.code === 'P2002' || error.code === 'P2034')) return fail(409, 'BANNER_CONFLICT', 'Banner changed or media is already in use.');
    return fail(503, 'ADMIN_BANNERS_UNAVAILABLE', 'Banner data is temporarily unavailable.');
  }
}
export async function GET(request: Request) { return handle(request, 'GET'); }
export async function POST(request: Request) { return handle(request, 'POST'); }
export async function PATCH(request: Request) { return handle(request, 'PATCH'); }
