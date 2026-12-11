import { randomUUID } from 'node:crypto';

import { getAdminAccess } from '@/lib/admin-auth';
import { adminApiAuthorizationStatus, adminMutationOriginStatus } from '@/lib/admin-api-authorization';
import { adminProductCreateSchema, adminProductListInputFromSearchParams, adminProductReferencesRequested, adminProductUpdateSchema } from '@/lib/admin-product-contract';
import { createAdminProduct, updateAdminProductMetadata } from '@/lib/data/admin-product-mutations';
import { getAdminProductReferences, getAdminProducts } from '@/lib/data/admin-product-queries';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';

function json(body: unknown, requestId: string, status = 200) {
  return Response.json(body, { status, headers: { 'x-request-id': requestId } });
}

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    const access = await getAdminAccess();
    const authorizationStatus = adminApiAuthorizationStatus(access.authorization);
    if (authorizationStatus) {
      return json(publicApiError(requestId, {
        code: authorizationStatus === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED',
        message: authorizationStatus === 401 ? 'Admin authentication is required.' : 'Admin access is denied.',
      }), requestId, authorizationStatus);
    }

    const params = new URL(request.url).searchParams;
    const result = await getAdminProducts(adminProductListInputFromSearchParams(params));
    const references = adminProductReferencesRequested(params) ? await getAdminProductReferences() : undefined;
    return json(publicApiSuccess(requestId, { ...result, ...(references ? { references } : {}) }), requestId);
  } catch {
    return json(publicApiError(requestId, {
      code: 'ADMIN_PRODUCTS_UNAVAILABLE',
      message: 'Product data is temporarily unavailable.',
    }), requestId, 503);
  }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    if (adminMutationOriginStatus(request)) return json(publicApiError(requestId, {
      code: 'ADMIN_ORIGIN_DENIED', message: 'Administrative browser origin is not permitted.',
    }), requestId, 403);
    const access = await getAdminAccess();
    const authorizationStatus = adminApiAuthorizationStatus(access.authorization);
    if (authorizationStatus) return json(publicApiError(requestId, {
      code: authorizationStatus === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED',
      message: authorizationStatus === 401 ? 'Admin authentication is required.' : 'Admin access is denied.',
    }), requestId, authorizationStatus);
    let body: unknown;
    try { body = await request.json(); } catch {
      return json(publicApiError(requestId, { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' }), requestId, 400);
    }
    const parsed = adminProductCreateSchema.safeParse(body);
    if (!parsed.success) return json(publicApiError(requestId, { code: 'VALIDATION_ERROR', message: 'Product fields are invalid.' }), requestId, 400);
    const result = await createAdminProduct(parsed.data);
    if (result.kind === 'invalid-category' || result.kind === 'invalid-brand') {
      return json(publicApiError(requestId, { code: 'INVALID_REFERENCE', message: 'Category or brand was not found.' }), requestId, 404);
    }
    if (result.kind === 'conflict') return json(publicApiError(requestId, { code: 'PRODUCT_CONFLICT', message: 'SKU or slug already exists.' }), requestId, 409);
    return json(publicApiSuccess(requestId, { item: result.item }), requestId, 201);
  } catch {
    return json(publicApiError(requestId, { code: 'ADMIN_PRODUCT_CREATE_UNAVAILABLE', message: 'Product could not be created.' }), requestId, 503);
  }
}

export async function PATCH(request: Request) {
  const requestId = randomUUID();
  try {
    if (adminMutationOriginStatus(request)) return json(publicApiError(requestId, {
      code: 'ADMIN_ORIGIN_DENIED', message: 'Administrative browser origin is not permitted.',
    }), requestId, 403);
    const access = await getAdminAccess();
    const authorizationStatus = adminApiAuthorizationStatus(access.authorization);
    if (authorizationStatus) return json(publicApiError(requestId, { code: authorizationStatus === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED', message: authorizationStatus === 401 ? 'Admin authentication is required.' : 'Admin access is denied.' }), requestId, authorizationStatus);
    let body: unknown;
    try { body = await request.json(); } catch {
      return json(publicApiError(requestId, { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' }), requestId, 400);
    }
    const parsed = adminProductUpdateSchema.safeParse(body);
    if (!parsed.success) return json(publicApiError(requestId, { code: 'VALIDATION_ERROR', message: 'Product update fields are invalid.' }), requestId, 400);
    const result = await updateAdminProductMetadata(parsed.data);
    if (result.kind === 'not-found') return json(publicApiError(requestId, { code: 'PRODUCT_NOT_FOUND', message: 'Product was not found.' }), requestId, 404);
    if (result.kind === 'invalid-category' || result.kind === 'invalid-brand') return json(publicApiError(requestId, { code: 'INVALID_REFERENCE', message: 'Category or brand was not found or is inactive.' }), requestId, 404);
    if (result.kind === 'conflict') return json(publicApiError(requestId, { code: 'PRODUCT_CONFLICT', message: 'Product changed or SKU/slug already exists.' }), requestId, 409);
    return json(publicApiSuccess(requestId, { item: result.item }), requestId);
  } catch {
    return json(publicApiError(requestId, { code: 'ADMIN_PRODUCT_UPDATE_UNAVAILABLE', message: 'Product could not be updated.' }), requestId, 503);
  }
}
