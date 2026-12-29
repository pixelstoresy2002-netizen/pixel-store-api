import { randomUUID } from 'node:crypto';
import { getAdminAccess } from '@/lib/admin-auth';
import { handleAdminDelete } from '@/lib/admin-delete-handler';
import { adminApiAuthorizationStatus, adminMutationOriginStatus } from '@/lib/admin-api-authorization';
import { adminProductListInputFromSearchParams, adminProductPagination, normalizeAdminProductListInput } from '@/lib/admin-product-contract';
import { adminOfferCreateSchema, adminOfferUpdateSchema } from '@/lib/admin-offer-contract';
import { mapOffer, saveOffer, type OfferTransaction } from '@/lib/data/admin-offer-core';
import { prisma } from '@/lib/prisma';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';
export async function DELETE(request: Request) { return handleAdminDelete(request, 'offer'); }
async function handle(request: Request, method: 'GET' | 'POST' | 'PATCH') {
  const requestId = randomUUID();
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'x-request-id': requestId } });
  const fail = (status: number, code: string, message: string) => json(publicApiError(requestId, { code, message }), status);
  try {
    if (method !== 'GET' && adminMutationOriginStatus(request)) return fail(403, 'ADMIN_ORIGIN_DENIED', 'Administrative browser origin is not permitted.');
    const authorization = adminApiAuthorizationStatus((await getAdminAccess()).authorization);
    if (authorization) return fail(authorization, authorization === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED', authorization === 401 ? 'Admin authentication is required.' : 'Admin access is denied.');
    const now = new Date();
    if (method === 'GET') {
      const params = new URL(request.url).searchParams;
      const query = normalizeAdminProductListInput(adminProductListInputFromSearchParams(params));
      const state = params.get('state');
      if (state && !['ACTIVE', 'SCHEDULED', 'EXPIRED', 'DISABLED'].includes(state)) return fail(400, 'VALIDATION_ERROR', 'Offer state is invalid.');
      const stateFilter = state === 'DISABLED' ? { isEnabled: false } : state === 'SCHEDULED' ? { isEnabled: true, startsAt: { gt: now } } : state === 'EXPIRED' ? { isEnabled: true, endsAt: { lte: now } } : state === 'ACTIVE' ? { isEnabled: true, startsAt: { lte: now }, endsAt: { gt: now } } : {};
      const where = { ...stateFilter, ...(query.q ? { OR: [{ titleAr: { contains: query.q, mode: 'insensitive' as const } }, { titleEn: { contains: query.q, mode: 'insensitive' as const } }] } : {}) };
      const data = await prisma.$transaction(async (tx) => {
        const total = await tx.offer.count({ where });
        const pagination = adminProductPagination(total, query.page, query.limit);
        const items = await tx.offer.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (pagination.page - 1) * pagination.limit, take: pagination.limit });
        return { items: items.map((item) => mapOffer(item, now)), pagination, asOf: now.toISOString() };
      }, { isolationLevel: 'RepeatableRead' });
      return json(publicApiSuccess(requestId, data));
    }
    let body: unknown;
    try { body = await request.json(); } catch { return fail(400, 'INVALID_JSON', 'Request body must be valid JSON.'); }
    const parsed = method === 'POST' ? adminOfferCreateSchema.safeParse(body) : adminOfferUpdateSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'VALIDATION_ERROR', 'Offer fields are invalid.');
    const result = await saveOffer({ transaction: (fn) => prisma.$transaction((tx) => fn(tx as unknown as OfferTransaction), { isolationLevel: 'Serializable' }) }, parsed.data, now);
    if (result.kind === 'not-found') return fail(404, 'OFFER_NOT_FOUND', 'Offer was not found.');
    if (result.kind === 'invalid-product') return fail(404, 'PRODUCT_NOT_FOUND', 'Product was not found.');
    if (result.kind === 'invalid-offer') return fail(400, 'INVALID_OFFER', 'Offer window or price is invalid.');
    if (result.kind === 'variant-conflict') return fail(409, 'VARIANT_OFFER_CONFLICT', 'Product-level offers are unavailable for variant products.');
    if (result.kind === 'overlap') return fail(409, 'OFFER_OVERLAP', 'Enabled offer windows may not overlap.');
    if (result.kind === 'conflict') return fail(409, 'OFFER_CONFLICT', 'Offer changed or transaction conflicted; refresh before retrying.');
    return json(publicApiSuccess(requestId, { item: result.item }), result.kind === 'created' ? 201 : 200);
  } catch {
    return fail(503, 'ADMIN_OFFERS_UNAVAILABLE', 'Offer data is temporarily unavailable.');
  }
}
export async function GET(request: Request) { return handle(request, 'GET'); }
export async function POST(request: Request) { return handle(request, 'POST'); }
export async function PATCH(request: Request) { return handle(request, 'PATCH'); }
