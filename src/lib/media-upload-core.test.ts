import assert from 'node:assert/strict';
import test from 'node:test';
import { cloudinaryTransport, MAX_IMAGE_BYTES, mediaConfig, uploadManagedMedia, validImage, type MediaLedger, type MediaTransport } from './media-upload-core.ts';
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const id = '550e8400-e29b-41d4-a716-446655440000';
const config = { cloudName: 'demo', apiKey: 'example-key', apiSecret: 'example-secret' };

test('managed upload accepts only bounded matching JPEG PNG or WebP signatures', () => {
  assert.equal(validImage(png, 'image/png'), true);
  assert.equal(validImage(png, 'image/jpeg'), false);
  assert.equal(validImage(new Uint8Array([0xff,0xd8,0xff]), 'image/jpeg'), true);
  assert.equal(validImage(new Uint8Array([0x52,0x49,0x46,0x46,0,0,0,0,0x57,0x45,0x42,0x50]), 'image/webp'), true);
  assert.equal(validImage(new Uint8Array(MAX_IMAGE_BYTES + 1), 'image/png'), false);
  assert.equal(validImage(png, 'image/svg+xml'), false);
  assert.equal(mediaConfig({ CLOUDINARY_CLOUD_NAME: 'evil/url', CLOUDINARY_API_KEY: 'x', CLOUDINARY_API_SECRET: 'x' }), null);
});
test('server-generated upload reserves ownership and completes only the exact Cloudinary asset', async () => {
  const calls: string[] = [];
  const ledger: MediaLedger = { reserve: async (data) => { calls.push(`reserve:${data.publicId}`); return { kind: 'created' }; }, complete: async (savedId) => { calls.push(`complete:${savedId}`); return true; } };
  const transport: MediaTransport = async ({ publicId }) => ({ publicId, url: `https://res.cloudinary.com/demo/image/upload/v123/${publicId}.png` });
  const result = await uploadManagedMedia(png, 'image/png', config, ledger, transport, () => id);
  assert.equal(result.kind, 'created'); assert.deepEqual(calls, [`reserve:pixel-store/prelaunch/${id}`, `complete:${id}`]);
});
test('missing configuration never writes; provider failures and unrelated URLs remain pending without deletion', async () => {
  let reserves = 0, completes = 0;
  const ledger: MediaLedger = { reserve: async () => { reserves++; return { kind: 'created' }; }, complete: async () => { completes++; return true; } };
  const fake: MediaTransport = async ({ publicId }) => ({ publicId, url: 'https://res.cloudinary.com/demo/image/upload/v123/other.png' });
  assert.equal((await uploadManagedMedia(png, 'image/png', null, ledger, fake, () => id)).kind, 'unconfigured');
  assert.equal(reserves, 0);
  assert.equal((await uploadManagedMedia(png, 'image/png', config, ledger, fake, () => id)).kind, 'pending');
  assert.equal((await uploadManagedMedia(png, 'image/png', config, ledger, async () => { throw new Error('provider failure'); }, () => id)).kind, 'pending');
  assert.equal(reserves, 2); assert.equal(completes, 0);
});
test('replaying an idempotency key reuses confirmed content and never repeats a pending upload', async () => {
  let stored: Parameters<MediaLedger['reserve']>[0] | undefined;
  let completed = false, uploads = 0;
  const ledger: MediaLedger = {
    reserve: async (data) => { if (!stored) { stored = data; return { kind: 'created' }; } return { kind: 'existing', ...stored, status: completed ? 'READY' : 'PENDING', url: completed ? `https://res.cloudinary.com/demo/image/upload/v123/${stored.publicId}.png` : null }; },
    complete: async () => { completed = true; return true; },
  };
  const transport: MediaTransport = async ({ publicId }) => { uploads++; return { publicId, url: `https://res.cloudinary.com/demo/image/upload/v123/${publicId}.png` }; };
  assert.equal((await uploadManagedMedia(png, 'image/png', config, ledger, transport, () => id)).kind, 'created');
  const replay = await uploadManagedMedia(png, 'image/png', config, ledger, transport, () => id);
  assert.equal(replay.kind, 'created'); assert.equal('replayed' in replay && replay.replayed, true); assert.equal(uploads, 1);
  const altered = Uint8Array.from(png); altered[8] = 1;
  assert.equal((await uploadManagedMedia(altered, 'image/png', config, ledger, transport, () => id)).kind, 'conflict');
  completed = false;
  assert.equal((await uploadManagedMedia(png, 'image/png', config, ledger, transport, () => id)).kind, 'pending'); assert.equal(uploads, 1);
});
test('a distinct request key can reuse the canonical owned READY asset without provider access', async () => {
  let uploaded = 0;
  const ledger: MediaLedger = {
    reserve: async (data) => ({ kind: 'existing', id, replayed: false, publicId: `pixel-store/prelaunch/${id}`, mimeType: data.mimeType, sizeBytes: data.sizeBytes, sha256: data.sha256, status: 'READY', url: `https://res.cloudinary.com/demo/image/upload/v1/pixel-store/prelaunch/${id}.png` }),
    complete: async () => { throw new Error('must not complete a replay'); },
  };
  const result = await uploadManagedMedia(png, 'image/png', config, ledger, async () => { uploaded++; return null; }, () => '550e8400-e29b-41d4-a716-446655440001');
  assert.equal(result.kind, 'created'); assert.equal('reused' in result && result.reused, true); assert.equal(uploaded, 0);
  if (result.kind === 'created') assert.equal(result.item.id, id);
});
test('provider success with failed persistence remains pending and never returns READY', async () => {
  const ledger: MediaLedger = { reserve: async () => ({ kind: 'created' }), complete: async () => { throw new Error('synthetic database failure'); } };
  const result = await uploadManagedMedia(png, 'image/png', config, ledger, async ({ publicId }) => ({ publicId, url: `https://res.cloudinary.com/demo/image/upload/v1/${publicId}.png` }), () => id);
  assert.equal(result.kind, 'pending');
});
test('matching content with a foreign provider identity is never reused', async () => {
  const ledger: MediaLedger = { reserve: async (data) => ({ kind: 'existing', id, replayed: false, publicId: `pixel-store/prelaunch/${id}`, mimeType: data.mimeType, sizeBytes: data.sizeBytes, sha256: data.sha256, status: 'READY', url: `https://res.cloudinary.com/foreign/image/upload/v1/pixel-store/prelaunch/${id}.png` }), complete: async () => false };
  const result = await uploadManagedMedia(png, 'image/png', config, ledger, async () => { throw new Error('must not upload'); }, () => id);
  assert.equal(result.kind, 'ownership-conflict');
});
test('Cloudinary transport submits only server-chosen upload parameters to the fixed provider endpoint', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), 'https://api.cloudinary.com/v1_1/demo/image/upload');
      assert.equal(init?.method, 'POST');
      assert.equal((init?.headers as Record<string, string>).Authorization.startsWith('Basic '), true);
      const form = init?.body as FormData;
      assert.equal(form.get('public_id'), 'pixel-store/prelaunch/test-id');
      assert.equal(form.get('overwrite'), 'false');
      assert.equal(form.get('file') instanceof Blob, true);
      return Response.json({ public_id: 'pixel-store/prelaunch/test-id', secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/pixel-store/prelaunch/test-id.png' });
    };
    assert.deepEqual(await cloudinaryTransport({ bytes: png, mimeType: 'image/png', publicId: 'pixel-store/prelaunch/test-id', config }), { publicId: 'pixel-store/prelaunch/test-id', url: 'https://res.cloudinary.com/demo/image/upload/v1/pixel-store/prelaunch/test-id.png' });
  } finally { globalThis.fetch = original; }
});
