import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { loadApprovedPlan } from './service-image-migration-core.mjs';
import { originalUrl, verifyDeliveries, visualIntegrity } from './service-image-delivery.mjs';

const [row] = await loadApprovedPlan('data/service-image-migration-manifest.json', '../pixel-store-design/public/assets/services');
const url = `https://res.cloudinary.com/eg8a5nuc/image/upload/v1/${row.proposedPublicId}.png`;
const media = [{ id: row.mediaId, status: 'READY', publicId: row.proposedPublicId, url, mimeType: 'image/png', sizeBytes: row.pngSizeBytes, sha256: row.pngSha256 }];
const response = (bytes, type = 'image/png', status = 200) => new Response(new Uint8Array(bytes), { status, headers: { 'content-type': type } });

test('fl_original checks exact approved original separately from optimized decoding', async () => {
  assert.equal(originalUrl(url), url.replace('/image/upload/', '/image/upload/fl_original/'));
  const seen = [];
  const optimized = await sharp(row.png).png({ compressionLevel: 1 }).toBuffer();
  const results = await verifyDeliveries([row], media, async (input) => { seen.push(input); return response(input.includes('/fl_original/') ? row.png : optimized); });
  assert.equal(results.length, 1);
  assert.equal(seen.length, 2);
  assert.equal(results[0].originalSha256, row.pngSha256);
});

test('bad original, foreign asset and unrelated optimized image fail closed', async () => {
  const unrelated = await sharp({ create: { width: 1280, height: 840, channels: 3, background: '#ffffff' } }).png().toBuffer();
  await assert.rejects(verifyDeliveries([row], media, async () => response(unrelated)), /checksum mismatch/u);
  await assert.rejects(verifyDeliveries([row], [{ ...media[0], url: 'https://example.com/image.png' }], async () => response(row.png)), /URL mismatch/u);
  await assert.rejects(verifyDeliveries([row], media, async (input) => response(input.includes('/fl_original/') ? row.png : unrelated)), /visual integrity/u);
  await assert.rejects(visualIntegrity(row.png, Buffer.from('not an image')));
});
