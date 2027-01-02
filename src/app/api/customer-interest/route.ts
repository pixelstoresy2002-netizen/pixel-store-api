import { randomUUID } from 'node:crypto';

import { customerInterestFailure, submitCustomerInterest, type CustomerInterestInput } from '@/lib/customer-interest';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';
const MAX_INQUIRY_BYTES = 8192;

function json(body: unknown, requestId: string, status = 200) {
  return Response.json(body, { status, headers: { 'x-request-id': requestId, ...(status === 429 ? { 'retry-after': '900' } : {}) } });
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  let input: CustomerInterestInput;
  try {
    const length = request.headers.get('content-length');
    if (length && (!/^\d+$/u.test(length) || Number(length) > MAX_INQUIRY_BYTES)) return json(publicApiError(requestId, { code: 'REQUEST_TOO_LARGE', message: 'Request body is too large.' }), requestId, 413);
    if (!request.body) throw new Error('Missing body');
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_INQUIRY_BYTES) { await reader.cancel().catch(() => undefined); return json(publicApiError(requestId, { code: 'REQUEST_TOO_LARGE', message: 'Request body is too large.' }), requestId, 413); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as CustomerInterestInput;
  } catch {
    return json(publicApiError(requestId, { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' }), requestId, 400);
  }

  const result = await submitCustomerInterest(input, request);
  if (result.status === 'success') {
    return json(publicApiSuccess(requestId, { status: 'success', priceUsdCents: result.priceUsdCents, ...(result.variantId ? { variantId: result.variantId } : {}) }), requestId, 201);
  }

  const response = customerInterestFailure(result.status);
  const message =
    result.status === 'validation-error'
      ? 'Request fields are invalid.'
      : result.status === 'duplicate'
        ? 'A matching request was received recently.'
        : result.status === 'rate-limited'
          ? 'Too many requests; try again later.'
        : result.status === 'variant-required'
          ? 'Select a product variant.'
          : result.status === 'variant-invalid'
            ? 'The selected variant is invalid for this product.'
            : result.status === 'variant-unavailable'
              ? 'The selected variant is no longer requestable.'
        : result.status === 'unavailable'
          ? 'This product is not available.'
          : 'Request submission is temporarily unavailable.';
  return json(publicApiError(requestId, { code: response.code, message }), requestId, response.httpStatus);
}
