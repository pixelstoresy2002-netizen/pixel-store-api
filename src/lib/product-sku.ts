import { randomUUID } from 'node:crypto';

/**
 * A non-merchant identifier. Database uniqueness remains authoritative; the
 * mutation service retries a generated-SKU collision a bounded number of times.
 */
export function generateInternalSku() {
  return `PXL-${randomUUID().replace(/-/gu, '').toUpperCase()}`;
}
