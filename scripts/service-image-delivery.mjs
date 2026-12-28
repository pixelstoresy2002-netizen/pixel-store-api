import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { verifyReadyMedia } from './service-image-migration-core.mjs';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fail = (message) => { throw new Error(message); };

/** The upload URL is first validated by verifyReadyMedia; the database URL stays unchanged. */
export function originalUrl(deliveryUrl) {
  const url = new URL(deliveryUrl);
  if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || !url.pathname.startsWith('/eg8a5nuc/image/upload/')) fail('Invalid Cloudinary delivery URL.');
  url.pathname = url.pathname.replace('/image/upload/', '/image/upload/fl_original/');
  return url.toString();
}

async function pixels(bytes, background) {
  return sharp(bytes, { limitInputPixels: 2000000, failOn: 'error' }).flatten({ background }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
}

/** Check both light and dark backgrounds so transparent-pixel differences are not concealed. */
export async function visualIntegrity(original, optimized) {
  const stats = [];
  for (const background of ['#ffffff', '#000000']) {
    const [a, b] = await Promise.all([pixels(original, background), pixels(optimized, background)]);
    if (a.info.width !== 1280 || a.info.height !== 840 || b.info.width !== 1280 || b.info.height !== 840 || a.data.length !== b.data.length) fail('Delivered image dimensions differ.');
    let sum = 0, large = 0;
    for (let i = 0; i < a.data.length; i++) { const d = Math.abs(a.data[i] - b.data[i]); sum += d; if (d > 32) large++; }
    const mean = sum / a.data.length, largeFraction = large / a.data.length;
    if (mean > 3 || largeFraction > 0.01) fail('Optimized visual integrity check failed.');
    stats.push({ background, mean, largeFraction });
  }
  return stats;
}

export async function verifyDeliveries(entries, media, fetcher = fetch) {
  verifyReadyMedia(entries, media);
  const results = [];
  for (const row of entries) {
    const asset = media.find((item) => item.id === row.mediaId);
    const opts = { signal: AbortSignal.timeout(20000), redirect: 'error' };
    const [original, optimized] = await Promise.all([fetcher(originalUrl(asset.url), opts), fetcher(asset.url, opts)]);
    if (original.status !== 200 || original.headers.get('content-type')?.split(';')[0] !== 'image/png') fail('Original image delivery failed.');
    if (optimized.status !== 200 || !['image/png', 'image/jpeg', 'image/webp', 'image/avif'].includes(optimized.headers.get('content-type')?.split(';')[0])) fail('Optimized image delivery failed.');
    const [raw, delivered] = await Promise.all([original.arrayBuffer(), optimized.arrayBuffer()]);
    const originalBytes = Buffer.from(raw), optimizedBytes = Buffer.from(delivered);
    if (originalBytes.length !== row.pngSizeBytes || digest(originalBytes) !== row.pngSha256) fail('Original image checksum mismatch.');
    const comparison = await visualIntegrity(originalBytes, optimizedBytes);
    results.push({ id: row.mediaId, originalSha256: row.pngSha256, originalStatus: original.status, optimizedStatus: optimized.status, optimizedType: optimized.headers.get('content-type'), comparison });
  }
  return results;
}
