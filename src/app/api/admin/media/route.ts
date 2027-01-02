import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getAdminAccess } from '@/lib/admin-auth';
import { handleAdminMediaDelete } from '@/lib/admin-media-delete-handler';
import { adminApiAuthorizationStatus, adminMutationOriginStatus } from '@/lib/admin-api-authorization';
import { adminProductListInputFromSearchParams, adminProductPagination, normalizeAdminProductListInput } from '@/lib/admin-product-contract';
import { cloudinaryTransport, MAX_IMAGE_BYTES, mediaConfig, uploadManagedMedia } from '@/lib/media-upload-core';
import { reserveMediaContent } from '@/lib/data/media-reservation';
import { prisma } from '@/lib/prisma';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';
const MAX_MULTIPART_BYTES = MAX_IMAGE_BYTES + 128 * 1024;

async function limitedBody(request: Request) {
  const length = request.headers.get('content-length');
  if (length && (!/^\d+$/u.test(length) || Number(length) > MAX_MULTIPART_BYTES)) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_MULTIPART_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

async function handle(request: Request, upload: boolean) {
  const requestId = randomUUID();
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'x-request-id': requestId } });
  const fail = (status: number, code: string, message: string) => json(publicApiError(requestId, { code, message }), status);
  try {
    if (upload && adminMutationOriginStatus(request)) return fail(403, 'ADMIN_ORIGIN_DENIED', 'Administrative browser origin is not permitted.');
    const authorization = adminApiAuthorizationStatus((await getAdminAccess()).authorization);
    if (authorization) return fail(authorization, authorization === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED', authorization === 401 ? 'Admin authentication is required.' : 'Admin access is denied.');
    if (!upload) {
      const params = new URL(request.url).searchParams;
      const status = params.get('status');
      if (status && !['PENDING', 'READY', 'DELETE_PENDING'].includes(status)) return fail(400, 'VALIDATION_ERROR', 'Media status is invalid.');
      const where = status ? { status } : {};
      const query = normalizeAdminProductListInput(adminProductListInputFromSearchParams(params));
      const data = await prisma.$transaction(async (tx) => {
        const total = await tx.managedMedia.count({ where });
        const pagination = adminProductPagination(total, query.page, query.limit);
        const items = await tx.managedMedia.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (pagination.page - 1) * pagination.limit, take: pagination.limit, select: { id: true, publicId: true, url: true, mimeType: true, sizeBytes: true, status: true, createdAt: true, updatedAt: true } });
        return { items, pagination };
      }, { isolationLevel: 'RepeatableRead' });
      return json(publicApiSuccess(requestId, data));
    }
    const type = request.headers.get('content-type') ?? '';
    if (!type.toLowerCase().startsWith('multipart/form-data;')) return fail(415, 'UNSUPPORTED_MEDIA_TYPE', 'A multipart image file is required.');
    const suppliedKey = request.headers.get('idempotency-key');
    if (suppliedKey && !z.uuid().safeParse(suppliedKey).success) return fail(400, 'VALIDATION_ERROR', 'Idempotency-Key must be a UUID.');
    const bytes = await limitedBody(request);
    if (!bytes) return fail(413, 'MEDIA_TOO_LARGE', 'Upload body is missing or too large.');
    let form: FormData;
    try { form = await new Request('https://local.invalid', { method: 'POST', headers: { 'content-type': type }, body: bytes }).formData(); } catch { return fail(400, 'VALIDATION_ERROR', 'Multipart image is invalid.'); }
    const fields = [...form.entries()];
    if (fields.length !== 1 || fields[0][0] !== 'file' || !(fields[0][1] instanceof File)) return fail(400, 'VALIDATION_ERROR', 'Provide exactly one image file.');
    const file = fields[0][1];
    const result = await uploadManagedMedia(new Uint8Array(await file.arrayBuffer()), file.type, mediaConfig(process.env), {
      reserve: (data) => reserveMediaContent(prisma, data),
      complete: async (id, url) => (await prisma.managedMedia.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'READY', url } })).count === 1,
    }, cloudinaryTransport, () => suppliedKey?.toLowerCase() ?? randomUUID());
    if (result.kind === 'invalid-image') return fail(400, 'INVALID_IMAGE', 'Image type, signature or size is invalid.');
    if (result.kind === 'unconfigured') return fail(503, 'MEDIA_NOT_CONFIGURED', 'Managed media is not configured.');
    if (result.kind === 'pending') return fail(503, 'MEDIA_UPLOAD_PENDING', 'Upload could not be confirmed; inspect the media ledger before retrying.');
    if (result.kind === 'conflict') return fail(409, 'MEDIA_IDEMPOTENCY_CONFLICT', 'Idempotency-Key was already used for different content.');
    if (result.kind === 'ownership-conflict') return fail(409, 'MEDIA_OWNERSHIP_CONFLICT', 'Media identity or ownership could not be verified.');
    return json(publicApiSuccess(requestId, { item: result.item, reused: 'reused' in result && result.reused, replayed: 'replayed' in result && result.replayed }), 'replayed' in result ? 200 : 201);
  } catch { return fail(503, 'ADMIN_MEDIA_UNAVAILABLE', 'Managed media is temporarily unavailable.'); }
}
export async function GET(request: Request) { return handle(request, false); }
export async function POST(request: Request) { return handle(request, true); }
export async function DELETE(request: Request) { return handleAdminMediaDelete(request); }
