import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizedFailure, traceTransaction } from './lap102-diagnostics.mjs';

test('captures nested Prisma, SQLSTATE and safe constraint fields without values', () => {
  const error = { code: 'P2002', message: 'secret customer payload', meta: { driverAdapterError: { cause: { originalCode: '23505', constraint: { fields: ['publicId', 'private value here'] }, message: 'secret' } } } };
  assert.deepEqual(sanitizedFailure(error, 'family-create:1', 'product:create'), { phase: 'content-transaction-failed', stage: 'family-create:1', operation: 'product:create', mismatch: null, prismaCodes: ['P2002'], sqlstates: ['23505'], constraintFields: ['publicId'], categories: [] });
  assert.equal(JSON.stringify(sanitizedFailure(error, 'unsafe email@example.com')).includes('secret'), false);
  assert.equal(sanitizedFailure(error, 'unsafe email@example.com').stage, 'unknown');
});

test('safely handles cyclic and unclassified errors', () => {
  const error = new Error('contains private values'); error.cause = error;
  assert.deepEqual(sanitizedFailure(error, 'content-preflight'), { phase: 'content-transaction-failed', stage: 'content-preflight', operation: 'unknown', mismatch: null, prismaCodes: [], sqlstates: [], constraintFields: [], categories: [] });
});

test('classifies expired transactions without recording their message', () => {
  const result = sanitizedFailure(new Error('Transaction already closed; secret value'), 'final-verification', 'product:findUnique');
  assert.deepEqual(result.categories, ['transaction-expired']); assert.equal(JSON.stringify(result).includes('secret'), false);
});

test('records the delegate and method without recording query arguments', async () => {
  let operation; const original = { product: { findUnique: async (arg) => arg } };
  const result = await traceTransaction(original, (value) => { operation = value; }).product.findUnique({ secret: 'never logged' });
  assert.deepEqual(result, { secret: 'never logged' }); assert.equal(operation, 'product:findUnique');
});
