import assert from 'node:assert/strict';
import test from 'node:test';
import { runConnectivityCheck } from './cloudinary-connectivity.mjs';

const id = '550e8400-e29b-41d4-a716-446655440000';
const config = { cloudName: 'eg8a5nuc', apiKey: 'placeholder', apiSecret: 'placeholder' };
test('test upload stops without matching Cloudinary configuration', async () => {
  let calls = 0;
  const args = { id, saveReceipt: async () => { calls++; }, transport: async () => { calls++; }, checkUrl: async () => { calls++; } };
  assert.equal((await runConnectivityCheck({ ...args, config: null })).kind, 'unconfigured');
  assert.equal((await runConnectivityCheck({ ...args, config: { ...config, cloudName: 'different' } })).kind, 'unconfigured');
  assert.equal(calls, 0);
});
test('test upload records its public identity before transport and verifies public delivery', async () => {
  const events = [];
  const result = await runConnectivityCheck({ id, config, saveReceipt: async (receipt, first) => events.push(`${first}:${receipt.status}`), transport: async ({ publicId }) => { events.push('upload'); return { publicId, url: `https://res.cloudinary.com/eg8a5nuc/image/upload/v1/${publicId}.png` }; }, checkUrl: async () => ({ ok: true, status: 200, contentType: 'image/png' }) });
  assert.equal(result.kind, 'verified');
  assert.deepEqual(events, ['true:PENDING', 'upload', 'false:READY']);
});
test('uncertain transport retains a pending receipt and never pretends delivery succeeded', async () => {
  const events = [];
  const result = await runConnectivityCheck({ id, config, saveReceipt: async (receipt) => events.push(receipt.status), transport: async () => { throw new Error('failure'); }, checkUrl: async () => { throw new Error('must not fetch'); } });
  assert.equal(result.kind, 'pending');
  assert.equal(result.publicId, `pixel-store/prelaunch/${id}`);
  assert.deepEqual(events, ['PENDING']);
});
test('failure to persist the receipt prevents any provider request', async () => {
  let uploads = 0;
  await assert.rejects(runConnectivityCheck({ id, config, saveReceipt: async () => { throw new Error('receipt unavailable'); }, transport: async () => { uploads++; }, checkUrl: async () => { throw new Error('must not fetch'); } }));
  assert.equal(uploads, 0);
});
