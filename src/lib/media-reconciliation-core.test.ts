import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { reconcilePendingMedia, type PendingMediaSnapshot, type ReconciliationIO } from './media-reconciliation-core.ts';

const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const id = '550e8400-e29b-41d4-a716-446655440000', sha256 = createHash('sha256').update(bytes).digest('hex');
const base: PendingMediaSnapshot = { id, publicId: `pixel-store/prelaunch/${id}`, status: 'PENDING', updatedAt: new Date('2026-01-01T00:00:00.000Z'), sha256, sizeBytes: bytes.length, mimeType: 'image/png', identity: { cloudName: 'demo', sha256 } };
const options = { now: new Date('2026-01-01T00:10:00.000Z'), minAgeMs: 300000, apply: false, writersDrained: true };
const found = { kind: 'found' as const, cloudName: 'demo', publicId: base.publicId, canonicalUrl: `https://res.cloudinary.com/demo/image/upload/v1/${base.publicId}.png`, originalBytes: bytes };

test('reconciliation dry-run validates the original and applies only using a version guard', async () => {
  let writes = 0;
  const io: ReconciliationIO = { read: async () => base, inspect: async () => found, promote: async (_id, updatedAt, url) => { writes++; assert.equal(updatedAt, base.updatedAt); assert.equal(url, found.canonicalUrl); return true; } };
  assert.equal((await reconcilePendingMedia(id, 'demo', io, options)).kind, 'verified-dry-run'); assert.equal(writes, 0);
  assert.equal((await reconcilePendingMedia(id, 'demo', io, { ...options, apply: true })).kind, 'promoted'); assert.equal(writes, 1);
  assert.equal((await reconcilePendingMedia(id, 'demo', { ...io, promote: async () => false }, { ...options, apply: true })).kind, 'stale');
});

test('reconciliation refuses unsafe age, active writers, ownership, uncertain or mismatched provider evidence', async () => {
  let writes = 0;
  const io: ReconciliationIO = { read: async () => base, inspect: async () => found, promote: async () => { writes++; return true; } };
  assert.equal((await reconcilePendingMedia(id, 'demo', io, { ...options, minAgeMs: 1 })).kind, 'invalid-policy');
  assert.equal((await reconcilePendingMedia(id, 'demo', io, { ...options, now: new Date(base.updatedAt.getTime() + 1000) })).kind, 'too-recent');
  assert.equal((await reconcilePendingMedia(id, 'demo', io, { ...options, writersDrained: false })).kind, 'writers-not-drained');
  assert.equal((await reconcilePendingMedia(id, 'demo', { ...io, read: async () => ({ ...base, status: 'DELETE_PENDING' }) }, options)).kind, 'not-pending');
  assert.equal((await reconcilePendingMedia(id, 'demo', { ...io, read: async () => ({ ...base, identity: null }) }, options)).kind, 'unverified-ownership');
  assert.equal((await reconcilePendingMedia(id, 'demo', { ...io, inspect: async () => ({ kind: 'absent' }) }, options)).kind, 'provider-absent-review');
  assert.equal((await reconcilePendingMedia(id, 'demo', { ...io, inspect: async () => { throw new Error('network'); } }, options)).kind, 'provider-uncertain');
  assert.equal((await reconcilePendingMedia(id, 'demo', { ...io, inspect: async () => ({ ...found, cloudName: 'other' }) }, options)).kind, 'provider-mismatch');
  assert.equal((await reconcilePendingMedia(id, 'demo', { ...io, inspect: async () => ({ ...found, originalBytes: Uint8Array.from([...bytes.slice(0, -1), 1]) }) }, options)).kind, 'original-mismatch');
  assert.equal(writes, 0);
});
