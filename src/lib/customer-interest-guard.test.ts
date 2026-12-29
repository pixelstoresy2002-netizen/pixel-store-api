import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') return { url: virtual('export {};'), shortCircuit: true };
  if (specifier === '@/lib/prisma') return { url: virtual('export const prisma = globalThis.__guardPrisma;'), shortCircuit: true };
  return nextResolve(specifier, context);
} });
const { submitCustomerInterest } = await import('./customer-interest.ts');
const productId = '550e8400-e29b-41d4-a716-446655440000';
const input = { productId, customerName: 'Test', customerPhone: '+999000000001', note: '' };

test('production inquiry guard binds an HMAC, performs bounded cleanup and limits before product reads', async () => {
  const previous = process.env.BETTER_AUTH_SECRET;
  const seen: Array<{ text: string; values: unknown[] }> = []; let productReads = 0;
  try {
    process.env.BETTER_AUTH_SECRET = 'test-secret-for-guard-unit-tests-only-123456';
    const tx = {
      $queryRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => { seen.push({ text: parts.join('?'), values }); return [{ attempts: 11 }]; },
      $executeRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => { seen.push({ text: parts.join('?'), values }); return 0; },
      product: { findFirst: async () => { productReads++; return null; } }, siteSettings: {}, customerRequest: {}, offer: {},
    };
    Reflect.set(globalThis, '__guardPrisma', { $transaction: async (callback: (tx: unknown) => Promise<unknown>, options: unknown) => { assert.deepEqual(options, { isolationLevel: 'RepeatableRead' }); return callback(tx); } });
    assert.deepEqual(await submitCustomerInterest(input), { status: 'rate-limited' });
    assert.equal(productReads, 0); assert.equal(seen.length, 2);
    assert.match(String(seen[0].values[0]), /^[0-9a-f]{64}$/u);
    assert.equal(JSON.stringify(seen).includes(input.customerPhone), false);
    assert.match(seen[0].text, /ON CONFLICT/u); assert.match(seen[0].text, /15 minutes/u);
    assert.match(seen[1].text, /LIMIT 20 FOR UPDATE SKIP LOCKED/u);
  } finally { if (previous === undefined) delete process.env.BETTER_AUTH_SECRET; else process.env.BETTER_AUTH_SECRET = previous; }
});

test('variant inquiries lock the selected identity before the product snapshot read', async () => {
  const previous = process.env.BETTER_AUTH_SECRET;
  const events: string[] = [];
  try {
    process.env.BETTER_AUTH_SECRET = 'test-secret-for-guard-unit-tests-only-123456';
    const tx = {
      $queryRaw: async (parts: TemplateStringsArray) => { const query = parts.join('?'); events.push(query); return query.includes('InquiryAttemptGuard') ? [{ attempts: 1 }] : []; },
      $executeRaw: async () => 0,
      product: { findFirst: async () => { events.push('product-read'); return null; } }, siteSettings: {}, customerRequest: {}, offer: {},
    };
    Reflect.set(Reflect.get(globalThis, '__guardPrisma'), '$transaction', async (callback: (tx: unknown) => Promise<unknown>) => callback(tx));
    const variantId = '550e8400-e29b-41d4-a716-446655440001';
    assert.deepEqual(await submitCustomerInterest({ ...input, variantId }), { status: 'unavailable' });
    assert.match(events[1], /FOR KEY SHARE/u); assert.equal(events[2], 'product-read');
  } finally { if (previous === undefined) delete process.env.BETTER_AUTH_SECRET; else process.env.BETTER_AUTH_SECRET = previous; }
});
