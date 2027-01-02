import assert from 'node:assert/strict';
import test from 'node:test';
import { cloudinaryInspector, listPendingCandidates } from './reconcile-managed-media.mjs';

test('candidate discovery is bounded, ordered and read-only', async () => {
  let query;
  const db = { managedMedia: { findMany: async (input) => { query = input; return [{ id: 'test', updatedAt: new Date(0) }]; } } };
  const items = await listPendingCandidates(db, 'a');
  assert.equal(items.length, 1);
  assert.deepEqual(query, { where: { status: 'PENDING', id: { gt: 'a' } }, select: { id: true, updatedAt: true }, orderBy: { id: 'asc' }, take: 100 });
});

test('provider inspector requests original bytes from the owned cloud without provider writes', async () => {
  const calls = [], publicId = 'pixel-store/prelaunch/550e8400-e29b-41d4-a716-446655440000';
  const config = { cloudName: 'demo', apiKey: 'synthetic', apiSecret: 'synthetic' };
  const inspect = cloudinaryInspector(config, async (url, options) => {
    calls.push({ url: String(url), options });
    if (calls.length === 1) return Response.json({ public_id: publicId, resource_type: 'image', type: 'upload', secure_url: `https://res.cloudinary.com/demo/image/upload/v123/${publicId}.png` });
    return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-length': '3' } });
  });
  const result = await inspect({ publicId });
  assert.equal(result.kind, 'found'); assert.deepEqual([...result.originalBytes], [1, 2, 3]);
  assert.match(calls[0].url, /^https:\/\/api\.cloudinary\.com\/v1_1\/demo\/resources\/image\/upload\//u);
  assert.match(calls[1].url, /\/image\/upload\/fl_original\//u);
  assert.ok(calls.every((call) => !call.options.method || call.options.method === 'GET'));
});
test('provider absence and unreliable metadata never trigger a write or re-upload', async () => {
  const config = { cloudName: 'demo', apiKey: 'synthetic', apiSecret: 'synthetic' };
  assert.equal((await cloudinaryInspector(config, async () => new Response(null, { status: 404 }))({ publicId: 'x' })).kind, 'absent');
  assert.equal((await cloudinaryInspector(config, async () => Response.json({ public_id: 'foreign', secure_url: 'https://evil.invalid/' }))({ publicId: 'x' })).kind, 'uncertain');
});
