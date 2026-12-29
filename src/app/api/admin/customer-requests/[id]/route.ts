import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getAdminAccess } from '@/lib/admin-auth';
import { adminApiAuthorizationStatus } from '@/lib/admin-api-authorization';
import { mapCustomerRequestForAdmin } from '@/lib/data/admin-contract';
import { prisma } from '@/lib/prisma';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = randomUUID();
  const reply = (value: unknown, status: number) => Response.json(value, { status, headers: { 'x-request-id': requestId } });
  const fail = (status: number, code: string, message: string) => reply(publicApiError(requestId, { code, message }), status);
  try {
    const authorization = adminApiAuthorizationStatus((await getAdminAccess()).authorization);
    if (authorization) return fail(authorization, authorization === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED', authorization === 401 ? 'Admin authentication is required.' : 'Admin access is denied.');
    const parsed = z.uuid().safeParse((await context.params).id);
    if (!parsed.success) return fail(400, 'VALIDATION_ERROR', 'Request identifier is invalid.');
    const record = await prisma.customerRequest.findUnique({ where: { id: parsed.data } });
    if (!record) return fail(404, 'REQUEST_NOT_FOUND', 'Customer request was not found.');
    return reply(publicApiSuccess(requestId, { item: mapCustomerRequestForAdmin(record) }), 200);
  } catch { return fail(503, 'ADMIN_REQUESTS_UNAVAILABLE', 'Customer request is temporarily unavailable.'); }
}
