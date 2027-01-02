import assert from 'node:assert/strict';
import test from 'node:test';
import { adminOfferCreateSchema, adminOfferUpdateSchema, offerState } from '../admin-offer-contract.ts';
import { saveOffer, type OfferRecord, type OfferRunner, type OfferTransaction } from './admin-offer-core.ts';
const id = '550e8400-e29b-41d4-a716-446655440000';
const start = new Date('2026-12-24T10:00:00.000Z'); const end = new Date('2026-12-24T12:00:00.000Z');
const item: OfferRecord = { id, productId: id, titleAr: 'عرض', titleEn: 'Offer', descriptionAr: null, descriptionEn: null, priceUsdCents: 900, startsAt: start, endsAt: end, isEnabled: true, isExclusive: false, sortOrder: 0, createdAt: start, updatedAt: start };
const input = adminOfferCreateSchema.parse({ productId: id, titleAr: 'عرض', titleEn: 'Offer', priceUsdCents: 900, startsAt: start.toISOString(), endsAt: end.toISOString(), isEnabled: true });
const runner = (tx: OfferTransaction): OfferRunner => ({ transaction: async (fn) => fn(tx) });
function mock(opts: { variant?: string | null; base?: number; overlap?: boolean; existing?: OfferRecord | null } = {}) {
  const writes: unknown[] = [];
  const tx: OfferTransaction = {
    product: { findUnique: async () => ({ id, priceUsdCents: opts.base ?? 1000, variantAxisName: opts.variant ?? null }) },
    offer: { findUnique: async () => opts.existing === undefined ? item : opts.existing, findFirst: async () => opts.overlap ? { id: 'overlap' } : null, create: async (args) => { writes.push(args); return item; }, updateMany: async (args) => { writes.push(args); return { count: 1 }; } },
  };
  return { tx, writes };
}
test('offer status uses disabled priority and inclusive start/exclusive end', () => {
  assert.equal(offerState(item, new Date(start.getTime()-1)), 'SCHEDULED'); assert.equal(offerState(item, start), 'ACTIVE');
  assert.equal(offerState(item, end), 'EXPIRED'); assert.equal(offerState({ ...item, isEnabled: false }, start), 'DISABLED');
  assert.equal(adminOfferCreateSchema.safeParse({ ...input, endsAt: start.toISOString() }).success, false);
});
test('offer creation rejects invalid prices, variant products and overlaps before writes', async () => {
  for (const [options, expected] of [[{ base: 900 }, 'invalid-offer'], [{ variant: 'Capacity' }, 'variant-conflict'], [{ overlap: true }, 'overlap']] as const) {
    const { tx, writes } = mock(options); assert.equal((await saveOffer(runner(tx), input, start)).kind, expected); assert.equal(writes.length, 0);
  }
  const { tx, writes } = mock(); assert.equal((await saveOffer(runner(tx), input, start)).kind, 'created'); assert.equal(writes.length, 1);
});
test('offer update enforces concurrency and allows disabling an invalid legacy offer', async () => {
  const { tx, writes } = mock({ variant: 'Capacity', base: 500 });
  const stale = adminOfferUpdateSchema.parse({ id, expectedUpdatedAt: '2020-01-01T00:00:00.000Z', isEnabled: false });
  assert.equal((await saveOffer(runner(tx), stale, start)).kind, 'conflict');
  const disable = adminOfferUpdateSchema.parse({ id, expectedUpdatedAt: start.toISOString(), isEnabled: false });
  assert.equal((await saveOffer(runner(tx), disable, start)).kind, 'updated');
  assert.deepEqual((writes[0] as { data: unknown }).data, { isEnabled: false });
  assert.deepEqual(await saveOffer({ transaction: async () => { throw { code: 'P2034' }; } }, input, start), { kind: 'conflict' });
  assert.deepEqual(await saveOffer({ transaction: async () => { throw { cause: { originalCode: '40001', kind: 'TransactionWriteConflict' } }; } }, input, start), { kind: 'conflict' });
  await assert.rejects(saveOffer({ transaction: async () => { throw { cause: { originalCode: '08006', kind: 'ConnectionError' } }; } }, input, start));
});
