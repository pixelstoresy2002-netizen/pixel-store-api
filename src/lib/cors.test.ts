import assert from 'node:assert/strict';
import test from 'node:test';

import { allowedOrigins, applyCors, isAllowedOrigin, preflightResponse } from './cors.ts';

const environment = {
  CORS_ALLOWED_ORIGINS: 'https://store.example, http://localhost:3000, https://admin.store.example, https://path.example/path, *, invalid',
};

test('CORS accepts only configured exact origins and ignores malformed entries', () => {
  assert.deepEqual([...allowedOrigins(environment)].sort(), [
    'http://localhost:3000', 'https://admin.store.example', 'https://store.example',
  ]);
  assert.equal(isAllowedOrigin('https://store.example', environment), true);
  assert.equal(isAllowedOrigin('https://evil.example', environment), false);
  assert.equal(isAllowedOrigin('https://store.example.evil', environment), false);
});

test('CORS emits credentialed headers only for allowed origins and varies by origin', () => {
  const allowed = applyCors(new Request('https://api.example/api/catalog', { headers: { Origin: 'https://store.example' } }), new Response('{}'), environment);
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), 'https://store.example');
  assert.equal(allowed.headers.get('Access-Control-Allow-Credentials'), 'true');
  assert.equal(allowed.headers.get('Access-Control-Allow-Methods'), 'GET, POST, PATCH, DELETE, OPTIONS');
  assert.equal(allowed.headers.get('Access-Control-Allow-Headers'), 'Content-Type, Authorization, Idempotency-Key');
  assert.equal(allowed.headers.get('Access-Control-Expose-Headers'), 'X-Request-Id, Retry-After');
  assert.equal(allowed.headers.get('Vary'), 'Origin');

  const denied = applyCors(new Request('https://api.example/api/catalog', { headers: { Origin: 'https://evil.example' } }), new Response('{}'), environment);
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(denied.headers.get('Access-Control-Expose-Headers'), null);
  assert.equal(denied.headers.get('Vary'), 'Origin');
});

test('CORS preflight rejects untrusted origins without reflecting them', () => {
  const allowed = preflightResponse(new Request('https://api.example/api/admin/products', { method: 'OPTIONS', headers: { Origin: 'https://store.example' } }), environment);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), 'https://store.example');

  const denied = preflightResponse(new Request('https://api.example/api/admin/products', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), environment);
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(denied.headers.get('Vary'), 'Origin');
});

test('DELETE preflight allows only configured origins without granting Admin authorization', async () => {
  const headers = { Origin: 'https://store.example', 'Access-Control-Request-Method': 'DELETE', 'Access-Control-Request-Headers': 'content-type' };
  const allowed = preflightResponse(new Request('https://api.example/api/admin/products', { method: 'OPTIONS', headers }), environment);
  assert.equal(allowed.status, 204);
  assert.match(allowed.headers.get('Access-Control-Allow-Methods') ?? '', /\bDELETE\b/u);
  const denied = preflightResponse(new Request('https://api.example/api/admin/products', { method: 'OPTIONS', headers: { ...headers, Origin: 'https://evil.example' } }), environment);
  assert.equal(denied.status, 403);
  const { isAllowedAdminOrigin } = await import('./cors.ts');
  assert.equal(isAllowedAdminOrigin('https://store.example', { ...environment, ADMIN_ALLOWED_ORIGINS: 'https://admin.store.example' }), false);
});

test('localhost Admin CORS and Admin mutation authorization use independent exact allowlists', async () => {
  const { isAllowedAdminOrigin } = await import('./cors.ts');
  const env = { CORS_ALLOWED_ORIGINS: 'http://localhost:3001,https://admin.example', ADMIN_ALLOWED_ORIGINS: 'https://admin.example' };
  const response = applyCors(new Request('https://api.example/api/auth/get-session', { headers: { Origin: 'http://localhost:3001' } }), new Response('{}'), env);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'http://localhost:3001');
  assert.equal(response.headers.get('Access-Control-Allow-Credentials'), 'true');
  assert.equal(isAllowedAdminOrigin('http://localhost:3001', env), false);
  assert.equal(isAllowedAdminOrigin('http://localhost:3001', { ...env, ADMIN_ALLOWED_ORIGINS: 'https://admin.example,http://localhost:3001' }), true);
  assert.equal(isAllowedAdminOrigin('http://localhost:3002', { ...env, ADMIN_ALLOWED_ORIGINS: 'https://admin.example,http://localhost:3001' }), false);
});
