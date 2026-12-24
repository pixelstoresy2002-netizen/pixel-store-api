import { randomUUID } from 'node:crypto';
import { getAdminAccess } from '@/lib/admin-auth';
import { adminApiAuthorizationStatus, adminMutationOriginStatus } from '@/lib/admin-api-authorization';
import { adminSettingsUpdateSchema, type AdminSettingsUpdateInput } from '@/lib/admin-settings-contract';
import { readSettings, updateSettings, type SettingsReader } from '@/lib/data/admin-settings-core';
import { prisma } from '@/lib/prisma';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';

async function handle(request: Request, mutation: boolean) {
  const requestId = randomUUID();
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'x-request-id': requestId } });
  const fail = (status: number, code: string, message: string) => json(publicApiError(requestId, { code, message }), status);
  try {
    if (mutation && adminMutationOriginStatus(request)) return fail(403, 'ADMIN_ORIGIN_DENIED', 'Administrative browser origin is not permitted.');
    const authorization = adminApiAuthorizationStatus((await getAdminAccess()).authorization);
    if (authorization) return fail(authorization, authorization === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED', authorization === 401 ? 'Admin authentication is required.' : 'Admin access is denied.');
    let input: AdminSettingsUpdateInput | undefined;
    if (mutation) {
      let body: unknown;
      try { body = await request.json(); } catch { return fail(400, 'INVALID_JSON', 'Request body must be valid JSON.'); }
      const parsed = adminSettingsUpdateSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'VALIDATION_ERROR', 'Settings fields are invalid.');
      input = parsed.data;
    }
    const result = await prisma.$transaction((tx) => input ? updateSettings(tx as unknown as SettingsReader, input) : readSettings(tx as unknown as SettingsReader), { isolationLevel: 'Serializable' });
    if (result.kind === 'not-found') return fail(404, 'SETTINGS_NOT_FOUND', 'Store settings are not configured.');
    if (result.kind === 'conflict') return fail(409, 'SETTINGS_CONFLICT', 'Settings changed or multiple settings records exist.');
    return json(publicApiSuccess(requestId, { item: result.item }));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') return fail(409, 'SETTINGS_CONFLICT', 'Settings changed; refresh and retry.');
    return fail(503, 'ADMIN_SETTINGS_UNAVAILABLE', 'Store settings are temporarily unavailable.');
  }
}
export async function GET(request: Request) { return handle(request, false); }
export async function PATCH(request: Request) { return handle(request, true); }
