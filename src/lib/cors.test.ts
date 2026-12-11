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
  assert.equal(allowed.headers.get('Access-Control-Allow-Methods'), 'GET, POST, PATCH, OPTIONS');
  assert.equal(allowed.headers.get('Access-Control-Allow-Headers'), 'Content-Type, Authorization');
  assert.equal(allowed.headers.get('Vary'), 'Origin');

  const denied = applyCors(new Request('https://api.example/api/catalog', { headers: { Origin: 'https://evil.example' } }), new Response('{}'), environment);
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);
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
