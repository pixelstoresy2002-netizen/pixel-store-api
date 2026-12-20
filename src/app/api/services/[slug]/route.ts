import { randomUUID } from 'node:crypto';

import { mapPublicService } from '@/lib/data/public-content-contract';
import { getPublicServiceBySlug } from '@/lib/data/public-content-queries';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';

function json(body: unknown, requestId: string, status = 200) {
  return Response.json(body, { status, headers: { 'x-request-id': requestId } });
}

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  const requestId = randomUUID();
  try {
    const { slug } = await context.params;
    const service = await getPublicServiceBySlug(slug);
    if (!service) {
      return json(publicApiError(requestId, {
        code: 'SERVICE_NOT_FOUND', message: 'Service was not found.',
      }), requestId, 404);
    }
    return json(publicApiSuccess(requestId, { item: mapPublicService(service) }), requestId);
  } catch {
    return json(publicApiError(requestId, {
      code: 'SERVICE_UNAVAILABLE', message: 'Service data is temporarily unavailable.',
    }), requestId, 503);
  }
}
