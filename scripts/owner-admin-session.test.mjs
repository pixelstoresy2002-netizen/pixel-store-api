import assert from 'node:assert/strict';
import test from 'node:test';
import { readAdminStatus, verifyManifest } from './owner-admin-session.mjs';

test('owner session runner validates the exact approved manifest and local media hashes', async () => {
  const manifest = await verifyManifest();
  assert.equal(manifest.uploads.length, 15);
  assert.equal(manifest.variantFamilies.length, 3);
});

test('owner session runner checks only a protected read and rejects an unexpected origin', async () => {
  let calls = 0;
  const page = { url: () => 'https://admin.pixelstoreonline.com/dashboard', evaluate: async (fn, args) => {
    calls++; assert.equal(args.api, 'https://api.pixelstoreonline.com');
    const code = fn.toString(); assert.match(code, /method:\s*'GET'/u); assert.doesNotMatch(code, /headers\s*:\s*\{[^}]*origin|method:\s*'(?:POST|PATCH|DELETE)'/iu);
    return 200;
  } };
  assert.deepEqual(await readAdminStatus(page), { kind: 'authenticated', status: 200 });
  assert.deepEqual(await readAdminStatus({ ...page, url: () => 'https://other.example/' }), { kind: 'wrong-origin' });
  assert.equal(calls, 1);
  assert.deepEqual(await readAdminStatus({ ...page, evaluate: async () => 401 }), { kind: 'denied', status: 401 });
});
