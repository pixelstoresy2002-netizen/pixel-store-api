import { randomUUID } from 'node:crypto';
import { getAdminAccess } from '@/lib/admin-auth';
import { adminApiAuthorizationStatus, adminMutationOriginStatus } from '@/lib/admin-api-authorization';
import { adminDeleteSchema } from '@/lib/admin-delete-contract';
import { reserveMediaDeletion } from '@/lib/data/admin-media-delete-core';
import { mediaConfig } from '@/lib/media-upload-core';
import { destroyManagedImage } from '@/lib/media-delete-transport';
import { prisma } from '@/lib/prisma';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export async function handleAdminMediaDelete(request: Request) {
  const requestId = randomUUID();
  const reply = (value: unknown, status: number) => Response.json(value, { status, headers: { 'x-request-id': requestId } });
  const fail = (status: number, code: string, message: string) => reply(publicApiError(requestId, { code, message }), status);
  try {
    if (adminMutationOriginStatus(request)) return fail(403, 'ADMIN_ORIGIN_DENIED', 'Administrative browser origin is not permitted.');
    const authorization = adminApiAuthorizationStatus((await getAdminAccess()).authorization);
    if (authorization) return fail(authorization, authorization === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED', authorization === 401 ? 'Admin authentication is required.' : 'Admin access is denied.');
    let body: unknown; try { body = await request.json(); } catch { return fail(400, 'INVALID_JSON', 'Request body must be valid JSON.'); }
    const parsed = adminDeleteSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'VALIDATION_ERROR', 'Delete fields are invalid.');
    const config = mediaConfig(process.env);
    if (!config) return fail(503, 'MEDIA_NOT_CONFIGURED', 'Managed media is not configured.');
    const result = await prisma.$transaction((tx) => reserveMediaDeletion(tx, parsed.data, config.cloudName), { isolationLevel: 'Serializable' });
    if (result.kind === 'not-found') return fail(404, 'RESOURCE_NOT_FOUND', 'The requested media was not found.');
    if (result.kind === 'referenced') return fail(409, 'MEDIA_REFERENCED', 'Detach this media from every resource first.');
    if (result.kind === 'invalid-owner') return fail(409, 'MEDIA_OWNERSHIP_CONFLICT', 'Media identity or ownership could not be verified.');
    if (result.kind === 'pending') return fail(409, 'MEDIA_UPLOAD_PENDING', 'The media upload requires reconciliation first.');
    if (result.kind === 'conflict') return fail(409, 'RESOURCE_CONFLICT', 'Media changed; refresh before retrying.');
    let destroyed = false;
    try { destroyed = await destroyManagedImage(config, result.publicId); } catch { /* keep DELETE_PENDING for reconciliation */ }
    if (!destroyed) return fail(503, 'MEDIA_DELETE_PENDING', 'Provider deletion is unconfirmed; refresh and retry.');
    const deleted = await prisma.managedMedia.deleteMany({ where: { id: result.id, status: 'DELETE_PENDING' } });
    if (!deleted.count) return fail(503, 'MEDIA_DELETE_PENDING', 'Provider deletion succeeded; refresh and reconcile the media record.');
    return reply(publicApiSuccess(requestId, { id: result.id }), 200);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && (error.code === 'P2003' || error.code === 'P2034')) return fail(409, 'RESOURCE_CONFLICT', 'Media or its references changed; refresh before retrying.');
    return fail(503, 'ADMIN_MEDIA_UNAVAILABLE', 'Media could not be deleted.');
  }
}
