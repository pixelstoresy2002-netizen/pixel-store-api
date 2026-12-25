import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { APPROVED_DIGEST, compileLap102, sha256, stableId } from './lap102-plan.mjs';

const raw = await readFile(new URL('../data/prelaunch-live-acceptance-proposal.json', import.meta.url));
const manifest = JSON.parse(raw);
const assets = new Map(await Promise.all(manifest.sources.map(async (item) => [item.id, await readFile(item.localPath)])));
const now = new Date('2026-12-25T12:00:00Z');

test('the approved LAP-102 plan compiles with exact scope and stable deterministic identities', () => {
  const plan = compileLap102(raw, assets, now), replay = compileLap102(raw, assets, now);
  assert.equal(sha256(raw), APPROVED_DIGEST); assert.equal(plan.uploads.length, 15);
  assert.equal(plan.existing.length, 5); assert.equal(plan.families.length, 3);
  assert.equal(plan.families.reduce((sum, item) => sum + item.variantIds.length, 0), 9);
  assert.deepEqual(plan.offers.map((item) => item.state), ['ACTIVE', 'ACTIVE', 'EXPIRED', 'SCHEDULED']);
  assert.equal(plan.banners.length, 5); assert.deepEqual(plan.families.map((item) => item.productId), replay.families.map((item) => item.productId));
  assert.match(stableId('one'), /^[0-9a-f-]{36}$/u); assert.notEqual(stableId('one'), stableId('two'));
});

test('changed manifest bytes, altered media, and stale offer windows fail closed', () => {
  assert.throws(() => compileLap102(Buffer.concat([raw, Buffer.from(' ')]), assets, now), /hash mismatch/u);
  const corrupted = new Map(assets); corrupted.set(manifest.sources[0].id, Buffer.from('not an image'));
  assert.throws(() => compileLap102(raw, corrupted, now), /Asset integrity/u);
  assert.throws(() => compileLap102(raw, assets, new Date('2027-03-01T00:00:00Z')), /Offer window/u);
});
