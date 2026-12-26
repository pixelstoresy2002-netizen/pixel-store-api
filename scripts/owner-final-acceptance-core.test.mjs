import assert from 'node:assert/strict';
import test from 'node:test';
import { runOwnerAcceptance } from './owner-final-acceptance-core.mjs';

function fixture() {
  const rows = new Map(), events = []; let simpleCalls = 0, variantCalls = 0, posts = 0, patches = 0;
  const create = (payload, price, variant) => ({ id: variant ? 'variant-test-id' : 'simple-test-id', updatedAt: '2026-12-26T00:00:00.000Z', status: 'NEW', customerPhone: payload.customerPhone, note: payload.note, productId: payload.productId, usdPriceCentsSnapshot: price, usdRateSnapshot: 12500, sypPriceSnapshot: variant ? '250000' : '437500', variant: variant ? { id: payload.variantId, axisName: 'خيار تجريبي', value: 'أ' } : null });
  const api = {
    getAdmin: async (phone) => { const item = rows.get(phone); return { status: 200, total: item ? 1 : 0, items: item ? [{ ...item }] : [] }; },
    patchAdmin: async (input) => { patches++; const entry = [...rows.entries()].find(([, item]) => item.id === input.id); Object.assign(entry[1], { status: input.status, adminNotes: input.adminNotes }); return { status: 200, item: { ...entry[1] } }; },
    replayMedia: async () => ({ status: 200, id: '354076c6-e986-466e-a92d-e1ced7a715e9' }),
    postPublic: async (payload) => { posts++; if (payload.variantId) { if (variantCalls++ === 0) { rows.set(payload.customerPhone, create(payload, 2000, true)); return { status: 201, data: { status: 'success', priceUsdCents: 2000, variantId: payload.variantId } }; } return { status: 409, code: 'DUPLICATE_REQUEST' }; } simpleCalls++; if (simpleCalls === 1) { rows.set(payload.customerPhone, create(payload, 3500, false)); return { status: 201, data: { status: 'success', priceUsdCents: 3500 } }; } if (simpleCalls <= 10) return { status: 409, code: 'DUPLICATE_REQUEST' }; return { status: 429, code: 'RATE_LIMITED' }; },
    emit: (event) => events.push(event), now: () => 0,
  };
  return { api, rows, events, counts: () => ({ posts, patches }) };
}

test('bounded acceptance creates at most two, preserves snapshots and cancels both', async () => {
  const f = fixture(), result = await runOwnerAcceptance(f.api);
  assert.deepEqual(result, { created: 2, inquiryRequests: 13, duplicates: 9, rateLimited: true, mediaReplay: true, adminUpdates: 2 });
  assert.deepEqual(f.counts(), { posts: 13, patches: 2 }); assert.equal([...f.rows.values()].every((row) => row.status === 'CANCELLED'), true);
  assert.equal(JSON.stringify(f.events).includes('+999'), false);
});

test('unexpected concurrent success stops before a third creation', async () => {
  const f = fixture(); let posts = 0;
  f.api.postPublic = async () => { posts++; return { status: 201, data: { status: 'success', priceUsdCents: 2000, variantId: '5c45e4ec-b1c2-403f-929d-beade6379021' } }; };
  await assert.rejects(runOwnerAcceptance(f.api), /Concurrent variant outcome/u); assert.equal(posts, 2); assert.equal(f.counts().patches, 0);
});

test('preexisting synthetic records or media conflict stop before inquiry writes', async () => {
  const a = fixture(); a.api.getAdmin = async () => ({ status: 200, total: 1, items: [{}] });
  await assert.rejects(runOwnerAcceptance(a.api), /already exist/u); assert.equal(a.counts().posts, 0);
  const b = fixture(); b.api.replayMedia = async () => ({ status: 409 });
  await assert.rejects(runOwnerAcceptance(b.api), /media replay/u); assert.equal(b.counts().posts, 0);
});

test('slow duplicate loop stops before the 45-second window and still closes records', async () => {
  const f = fixture(); let n = 0; f.api.now = () => n++ === 0 ? 0 : 21000;
  const result = await runOwnerAcceptance(f.api); assert.equal(result.created, 2); assert.equal(result.inquiryRequests, 3); assert.equal(result.rateLimited, false); assert.equal(result.adminUpdates, 2);
});

test('unexpected snapshot or optimistic concurrency failure stops later mutations', async () => {
  const a = fixture(), originalGet = a.api.getAdmin; let reads = 0;
  a.api.getAdmin = async (phone) => { const result = await originalGet(phone); if (++reads === 3 && result.items[0]) result.items[0].sypPriceSnapshot = '1'; return result; };
  await assert.rejects(runOwnerAcceptance(a.api), /Variant snapshot mismatch/u); assert.equal(a.counts().patches, 0); assert.equal(a.counts().posts, 2);
  const b = fixture(); b.api.patchAdmin = async () => ({ status: 409 });
  await assert.rejects(runOwnerAcceptance(b.api), /Admin update failed/u);
});
