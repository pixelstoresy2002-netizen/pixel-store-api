import assert from 'node:assert/strict';
import test from 'node:test';
import { inquiryTrustedSource } from './inquiry-source.ts';

const request = (headers: Record<string, string>) => new Request('https://api.example.test/', { headers });
test('source guard defaults off and ignores spoofable forwarding headers', () => {
  assert.deepEqual(inquiryTrustedSource(request({ 'x-forwarded-for': '203.0.113.1' }), {}), { kind: 'disabled' });
  const env = { VERCEL: '1', PIXEL_STORE_TRUST_VERCEL_IP: 'enabled' };
  assert.deepEqual(inquiryTrustedSource(request({ 'x-forwarded-for': '203.0.113.1' }), env), { kind: 'invalid' });
  assert.deepEqual(inquiryTrustedSource(request({ 'x-vercel-forwarded-for': '203.0.113.1, 198.51.100.2' }), env), { kind: 'invalid' });
  assert.deepEqual(inquiryTrustedSource(request({ 'x-vercel-forwarded-for': '203.0.113.1' }), { ...env, VERCEL: '0' }), { kind: 'invalid' });
});
test('trusted source guard normalizes IP identities and rejects malformed input', () => {
  const env = { VERCEL: '1', PIXEL_STORE_TRUST_VERCEL_IP: 'enabled' };
  assert.deepEqual(inquiryTrustedSource(request({ 'x-vercel-forwarded-for': '203.0.113.7' }), env), { kind: 'valid', address: '203.0.113.7' });
  assert.deepEqual(inquiryTrustedSource(request({ 'x-vercel-forwarded-for': '2001:0DB8:0000:0000:0000:0000:0000:0001' }), env), { kind: 'valid', address: '2001:db8::1' });
  assert.deepEqual(inquiryTrustedSource(request({ 'x-vercel-forwarded-for': 'not-an-ip' }), env), { kind: 'invalid' });
});
