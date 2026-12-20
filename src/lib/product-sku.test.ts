import assert from 'node:assert/strict';
import test from 'node:test';

import { generateInternalSku } from './product-sku.ts';

test('internal SKU generation is opaque, valid, and independently unique', () => {
  const first = generateInternalSku();
  const second = generateInternalSku();
  assert.match(first, /^PXL-[A-F0-9]{32}$/u);
  assert.match(second, /^PXL-[A-F0-9]{32}$/u);
  assert.notEqual(first, second);
});
