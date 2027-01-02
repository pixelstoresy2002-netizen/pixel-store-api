import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const virtual = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === '@/lib/customer-interest') return { url: virtual("export const submitCustomerInterest = (input, request) => globalThis.__interestSubmit(input, request); export const customerInterestFailure = (status) => status === 'rate-limited' ? { httpStatus: 429, code: 'RATE_LIMITED' } : { httpStatus: 503, code: 'REQUEST_UNAVAILABLE' };"), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL(`${specifier.slice(2)}.ts`, root).href, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/iu.test(specifier) && context.parentURL) { const candidate = new URL(`${specifier}.ts`, context.parentURL); if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }; }
  return nextResolve(specifier, context);
} });
let calls = 0; let forwardedRequest: Request | undefined;
Reflect.set(globalThis, '__interestSubmit', async (_input: unknown, request: Request) => { calls++; forwardedRequest = request; return { status: 'rate-limited' }; });
const { POST } = await import('../app/api/customer-interest/route.ts');

test('inquiry route reports rate limiting and retry-after without exposing the request', async () => {
  calls = 0;
  const request = new Request('https://example.test/api/customer-interest', { method: 'POST', headers: { 'x-vercel-forwarded-for': '203.0.113.7' }, body: '{"customerPhone":"private"}' });
  const response = await POST(request);
  assert.equal(response.status, 429); assert.equal(response.headers.get('retry-after'), '900');
  const text = await response.text(); assert.equal(JSON.parse(text).error.code, 'RATE_LIMITED'); assert.equal(text.includes('private'), false); assert.equal(text.includes('203.0.113.7'), false); assert.equal(calls, 1); assert.equal(forwardedRequest, request);
});
test('inquiry route bounds streamed input before invoking persistence', async () => {
  calls = 0;
  const response = await POST(new Request('https://example.test/api/customer-interest', { method: 'POST', body: 'x'.repeat(8193) }));
  assert.equal(response.status, 413); assert.equal((await response.json()).error.code, 'REQUEST_TOO_LARGE'); assert.equal(calls, 0);
});
