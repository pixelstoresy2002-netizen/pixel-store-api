import { randomUUID } from 'node:crypto';

import { customerInterestFailure, submitCustomerInterest, type CustomerInterestInput } from '@/lib/customer-interest';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';

function json(body: unknown, requestId: string, status = 200) {
  return Response.json(body, { status, headers: { 'x-request-id': requestId } });
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  let input: CustomerInterestInput;
  try {
    input = await request.json() as CustomerInterestInput;
  } catch {
    return json(publicApiError(requestId, { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' }), requestId, 400);
  }

  const result = await submitCustomerInterest(input);
  if (result.status === 'success') {
    return json(publicApiSuccess(requestId, { status: 'success', priceUsdCents: result.priceUsdCents, ...(result.variantId ? { variantId: result.variantId } : {}) }), requestId, 201);
  }

  const response = customerInterestFailure(result.status);
  const message =
    result.status === 'validation-error'
      ? 'Request fields are invalid.'
      : result.status === 'duplicate'
        ? 'A matching request was received recently.'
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
