import { randomUUID } from 'node:crypto';
import { getAdminAccess } from '@/lib/admin-auth';
import { adminApiAuthorizationStatus, adminMutationOriginStatus } from '@/lib/admin-api-authorization';
import { adminDeleteSchema, type AdminDeleteKind } from '@/lib/admin-delete-contract';
import { deleteAdminRecord } from '@/lib/data/admin-delete-core';
import { prisma } from '@/lib/prisma';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

/** Shared boundary: authorization and allowed origin precede parsing or database access. */
export async function handleAdminDelete(request: Request, kind: AdminDeleteKind | null) {
  const requestId = randomUUID();
  const reply = (body: unknown, status: number) => Response.json(body, { status, headers: { 'x-request-id': requestId } });
  const fail = (status: number, code: string, message: string) => reply(publicApiError(requestId, { code, message }), status);
  try {
    if (adminMutationOriginStatus(request)) return fail(403, 'ADMIN_ORIGIN_DENIED', 'Administrative browser origin is not permitted.');
    const authorization = adminApiAuthorizationStatus((await getAdminAccess()).authorization);
    if (authorization) return fail(authorization, authorization === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED', authorization === 401 ? 'Admin authentication is required.' : 'Admin access is denied.');
    if (!kind) return fail(404, 'RESOURCE_NOT_FOUND', 'The requested resource was not found.');
    let body: unknown;
    try { body = await request.json(); } catch { return fail(400, 'INVALID_JSON', 'Request body must be valid JSON.'); }
    const parsed = adminDeleteSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'VALIDATION_ERROR', 'Delete fields are invalid.');
    const result = await prisma.$transaction((tx) => deleteAdminRecord(tx, kind, parsed.data), { isolationLevel: 'Serializable' });
    if (result.kind === 'not-found') return fail(404, 'RESOURCE_NOT_FOUND', 'The requested resource was not found.');
    if (result.kind === 'referenced') return fail(409, 'RESOURCE_REFERENCED', 'Remove dependent product or category references first.');
    if (result.kind === 'conflict') return fail(409, 'RESOURCE_CONFLICT', 'The resource changed; refresh before retrying.');
    return reply(publicApiSuccess(requestId, { id: result.id }), 200);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && (error.code === 'P2003' || error.code === 'P2034')) return fail(409, 'RESOURCE_CONFLICT', 'The resource or its references changed; refresh before retrying.');
    return fail(503, 'ADMIN_DELETE_UNAVAILABLE', 'The resource could not be deleted.');
  }
}
