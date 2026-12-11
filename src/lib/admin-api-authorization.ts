import type { AdminAuthorizationResult } from './admin-authorization';
import { isAllowedAdminOrigin } from './cors.ts';

export function adminApiAuthorizationStatus(
  authorization: AdminAuthorizationResult,
): 401 | 403 | null {
  if (authorization === 'APPROVED') return null;
  return authorization === 'NOT_ALLOWLISTED' ? 403 : 401;
}

/**
 * State-changing Admin requests must come from an explicit Admin browser
 * origin. Missing and `null` Origin headers are denied before session or
 * business logic runs; server-to-server mutations require a future dedicated
 * authentication contract rather than sharing browser cookies.
 */
export function adminMutationOriginStatus(request: Request) {
  return isAllowedAdminOrigin(request.headers.get('origin')) ? null : 403;
}
