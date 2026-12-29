import { randomUUID } from 'node:crypto';
import { getAdminAccess } from '@/lib/admin-auth';
import { adminApiAuthorizationStatus, adminMutationOriginStatus } from '@/lib/admin-api-authorization';
import { adminVariantDeleteSchema } from '@/lib/admin-variant-delete-contract';
import { deleteAdminVariant } from '@/lib/data/admin-variant-delete-core';
import { prisma } from '@/lib/prisma';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';
export async function DELETE(request: Request) {
  const requestId = randomUUID();
  const reply = (value: unknown, status: number) => Response.json(value, { status, headers: { 'x-request-id': requestId } });
  const fail = (status: number, code: string, message: string) => reply(publicApiError(requestId, { code, message }), status);
  try {
    if (adminMutationOriginStatus(request)) return fail(403, 'ADMIN_ORIGIN_DENIED', 'Administrative browser origin is not permitted.');
    const authorization = adminApiAuthorizationStatus((await getAdminAccess()).authorization);
    if (authorization) return fail(authorization, authorization === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED', authorization === 401 ? 'Admin authentication is required.' : 'Admin access is denied.');
    let body: unknown; try { body = await request.json(); } catch { return fail(400, 'INVALID_JSON', 'Request body must be valid JSON.'); }
    const parsed = adminVariantDeleteSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'VALIDATION_ERROR', 'Variant delete fields are invalid.');
    // ReadCommitted gives the reference count a fresh snapshot after FOR UPDATE
    // waits for in-flight inquiry transactions holding FOR KEY SHARE.
    const result = await prisma.$transaction((tx) => deleteAdminVariant(tx, parsed.data), { isolationLevel: 'ReadCommitted' });
    if (result.kind === 'not-found') return fail(404, 'RESOURCE_NOT_FOUND', 'Product or variant was not found.');
    if (result.kind === 'active') return fail(409, 'VARIANT_ACTIVE', 'Archive the variant before deleting it.');
    if (result.kind === 'historical') return fail(409, 'VARIANT_HISTORICAL_REFERENCE', 'Retain this archived variant because it is referenced by a historical inquiry.');
    if (result.kind === 'conflict') return fail(409, 'RESOURCE_CONFLICT', 'Product changed; refresh before retrying.');
    return reply(publicApiSuccess(requestId, { id: result.id }), 200);
  } catch (error) {
    if ((typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') || (error instanceof Error && error.message === 'VARIANT_DELETE_CONFLICT')) return fail(409, 'RESOURCE_CONFLICT', 'Variant or product changed; refresh before retrying.');
    return fail(503, 'ADMIN_DELETE_UNAVAILABLE', 'Variant could not be deleted.');
  }
}
