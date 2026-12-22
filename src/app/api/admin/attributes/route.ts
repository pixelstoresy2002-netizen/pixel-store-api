import { randomUUID } from 'node:crypto';

import { getAdminAccess } from '@/lib/admin-auth';
import { adminApiAuthorizationStatus } from '@/lib/admin-api-authorization';
import { adminProductListInputFromSearchParams } from '@/lib/admin-product-contract';
import { getAdminAttributeReferences } from '@/lib/data/admin-attribute-queries';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const requestId = randomUUID();
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'x-request-id': requestId } });
  try {
    const access = await getAdminAccess();
    const status = adminApiAuthorizationStatus(access.authorization);
    if (status) return json(publicApiError(requestId, {
      code: status === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED',
      message: status === 401 ? 'Admin authentication is required.' : 'Admin access is denied.',
    }), status);
    const query = adminProductListInputFromSearchParams(new URL(request.url).searchParams);
    const data = await getAdminAttributeReferences(query.page ?? 1, query.limit ?? 20);
    return json(publicApiSuccess(requestId, data));
  } catch {
    return json(publicApiError(requestId, { code: 'ADMIN_ATTRIBUTES_UNAVAILABLE', message: 'Attribute data is temporarily unavailable.' }), 503);
  }
}
