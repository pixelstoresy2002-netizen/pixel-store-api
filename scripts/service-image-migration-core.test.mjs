import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { loadApprovedPlan, updateServiceImageLinks, uploadApproved, verifyReadyMedia } from './service-image-migration-core.mjs';

const entries = await loadApprovedPlan('data/service-image-migration-manifest.json', '../pixel-store-design/public/assets/services');
const originals = entries.map(({ id, serviceId, publicId, url, altAr, altEn, sortOrder }) => ({ id, serviceId, publicId, url, altAr, altEn, sortOrder }));
const services = [...new Map(entries.map(({ serviceId, slug }) => [serviceId, { id: serviceId, slug }])).values()];
const media = entries.map((row) => ({ id: row.mediaId, status: 'READY', publicId: row.proposedPublicId, url: `https://res.cloudinary.com/eg8a5nuc/image/upload/v1/${row.proposedPublicId}.png`, sha256: row.pngSha256, mimeType: 'image/png', sizeBytes: row.pngSizeBytes }));

function fakeTransaction({ failAt = -1, tamper = false } = {}) {
  let images = structuredClone(originals), calls = 0;
  if (tamper) images[0].altAr = 'changed';
  const initial = structuredClone(images);
  return {
    images: () => images,
    run: async () => {
      const tx = {
        serviceImage: {
          findMany: async () => structuredClone(images),
          updateMany: async ({ where, data }) => {
            if (calls++ === failAt) return { count: 0 };
            const image = images.find((item) => Object.entries(where).every(([key, value]) => item[key] === value));
            if (!image) return { count: 0 };
            Object.assign(image, data); return { count: 1 };
          },
        },
        storeService: { findMany: async () => structuredClone(services) },
        managedMedia: { findMany: async () => structuredClone(media) },
      };
      try { return await updateServiceImageLinks(tx, entries); } catch (error) { images = initial; throw error; }
    },
  };
}

test('exact approved originals and fifteen PNG payloads pass existing image validation', async () => {
  assert.equal(entries.length, 15);
  assert.equal(new Set(entries.map((row) => row.id)).size, 15);
  await assert.rejects(loadApprovedPlan('docs/SERVICE_IMAGE_MIGRATION_PLAN.md', '../pixel-store-design/public/assets/services'), /checksum mismatch/u);
  assert.ok((await readFile('data/service-image-migration-manifest.json')).length > 0);
});

test('managed-media ownership, content and cloud URL are required', () => {
  assert.doesNotThrow(() => verifyReadyMedia(entries, media));
  for (const changed of [{ status: 'PENDING' }, { sha256: '0'.repeat(64) }, { url: 'https://example.com/a.png' }]) {
    assert.throws(() => verifyReadyMedia(entries, [{ ...media[0], ...changed }, ...media.slice(1)]), /Managed media/u);
  }
});

test('transaction changes only image publicId and URL, preserving all other fields', async () => {
  const fake = fakeTransaction(); assert.deepEqual(await fake.run(), { updated: 15 });
  for (let i = 0; i < 15; i++) {
    assert.deepEqual(fake.images()[i], { ...originals[i], publicId: media[i].publicId, url: media[i].url });
  }
  assert.deepEqual(await fake.run(), { updated: 0, alreadyApplied: true });
});

test('a changed baseline or a failed conditional update aborts without partial writes', async () => {
  const stale = fakeTransaction({ tamper: true }), before = structuredClone(stale.images());
  await assert.rejects(stale.run(), /baseline changed/u); assert.deepEqual(stale.images(), before);
  const fault = fakeTransaction({ failAt: 8 });
  await assert.rejects(fault.run(), /Concurrent/u); assert.deepEqual(fault.images(), originals);
});

test('managed uploads reuse exact READY entries, reject pending state and do not duplicate uploads', async () => {
  const saved = new Map(), config = { cloudName: 'eg8a5nuc', apiKey: 'test', apiSecret: 'test' };
  let calls = 0;
  const ledger = {
    reserve: async (data) => { const old = saved.get(data.id); if (old) return { kind: 'existing', ...old }; saved.set(data.id, { ...data, status: 'PENDING', url: null }); return { kind: 'created' }; },
    complete: async (id, url) => { Object.assign(saved.get(id), { status: 'READY', url }); return true; },
  };
  const transport = async ({ publicId }) => { calls++; return { publicId, url: `https://res.cloudinary.com/eg8a5nuc/image/upload/v1/${publicId}.png` }; };
  assert.equal((await uploadApproved(entries, config, ledger, transport)).length, 15);
  assert.equal((await uploadApproved(entries, config, ledger, transport)).filter((x) => x.replayed).length, 15);
  assert.equal(calls, 15);
  saved.get(entries[0].mediaId).status = 'PENDING';
  await assert.rejects(uploadApproved(entries, config, ledger, transport), /pending/u);
  assert.equal(calls, 15);
});
