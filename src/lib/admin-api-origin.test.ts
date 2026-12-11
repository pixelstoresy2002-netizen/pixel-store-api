import assert from 'node:assert/strict';
import test from 'node:test';

import { adminMutationOriginStatus } from './admin-api-authorization.ts';

const original = process.env.ADMIN_ALLOWED_ORIGINS;

test('actual Admin mutation requests require an exact configured Admin origin', () => {
  process.env.ADMIN_ALLOWED_ORIGINS = 'https://admin.example, http://localhost:3001';
  try {
    assert.equal(adminMutationOriginStatus(new Request('https://api.example/api/admin/products', {
      method: 'POST', headers: { Origin: 'https://admin.example' },
    })), null);
    assert.equal(adminMutationOriginStatus(new Request('https://api.example/api/admin/products', {
      method: 'PATCH', headers: { Origin: 'https://store.example' },
    })), 403);
    assert.equal(adminMutationOriginStatus(new Request('https://api.example/api/admin/products', { method: 'POST' })), 403);
    assert.equal(adminMutationOriginStatus(new Request('https://api.example/api/admin/products', {
      method: 'POST', headers: { Origin: 'null' },
    })), 403);
  } finally {
    if (original === undefined) delete process.env.ADMIN_ALLOWED_ORIGINS;
    else process.env.ADMIN_ALLOWED_ORIGINS = original;
  }
});
