import { randomUUID } from 'node:crypto';

import { getProductDetailBySlug } from '@/lib/data/catalog-queries';
import { mapPublicProductDetail } from '@/lib/data/public-content-contract';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';

function json(body: unknown, requestId: string, status = 200) {
  return Response.json(body, { status, headers: { 'x-request-id': requestId } });
}

/** The product slug is the canonical, stable public product identifier. */
export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  const requestId = randomUUID();
  try {
    const { slug } = await context.params;
    const product = await getProductDetailBySlug(slug);
    if (!product) {
      return json(publicApiError(requestId, {
        code: 'PRODUCT_NOT_FOUND', message: 'Product was not found.',
      }), requestId, 404);
    }
    return json(publicApiSuccess(requestId, { item: mapPublicProductDetail(product) }), requestId);
  } catch {
    return json(publicApiError(requestId, {
      code: 'PRODUCT_UNAVAILABLE', message: 'Product data is temporarily unavailable.',
    }), requestId, 503);
  }
}
