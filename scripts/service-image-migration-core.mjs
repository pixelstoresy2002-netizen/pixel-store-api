import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import { validImage, uploadManagedMedia } from '../src/lib/media-upload-core.ts';

export const APPROVED_SHA256 = '672c60efd29c0bbcfa3e6d3a11acb77d3f23e24cf08ca22fdc548d76f68bcf67';
export const TARGET = Object.freeze({ project: 'billowing-salad-56258743', branch: 'br-fancy-glitter-bbmo607e', endpoint: 'ep-ancient-wave-bbbzve00', database: 'neondb', cloud: 'eg8a5nuc' });
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fail = (message) => { throw new Error(message); };

export async function loadApprovedPlan(manifestPath, sourceDirectory) {
  const raw = await readFile(manifestPath);
  if (hash(raw) !== APPROVED_SHA256) fail('Approved manifest checksum mismatch.');
  const manifest = JSON.parse(raw.toString('utf8'));
  if (manifest.target.project !== TARGET.project || manifest.target.branch !== TARGET.branch || manifest.target.database !== TARGET.database || manifest.rows.length !== 15) fail('Manifest scope mismatch.');
  const root = await realpath(manifest.outputDirectory), source = await realpath(sourceDirectory);
  const ids = new Set(), mediaIds = new Set(), hashes = new Set();
  const entries = [];
  for (const row of manifest.rows) {
    if (ids.has(row.id) || mediaIds.has(row.mediaId) || hashes.has(row.pngSha256) || row.proposedPublicId !== `pixel-store/prelaunch/${row.mediaId}` || !/^(cooling|maintenance|cameras)-[1-5]\.png$/u.test(row.pngFilename) || basename(row.url).replace(/\.svg$/u, '.png') !== row.pngFilename) fail('Manifest identities are invalid.');
    const pngPath = await realpath(join(root, row.pngFilename));
    const svgPath = await realpath(join(source, basename(row.url)));
    for (const [base, path] of [[root, pngPath], [source, svgPath]]) { const rel = relative(base, path); if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) fail('Asset path escapes its directory.'); }
    const [png, svg] = await Promise.all([readFile(pngPath), readFile(svgPath)]);
    if (!validImage(png, 'image/png') || png.length !== row.pngSizeBytes || hash(png) !== row.pngSha256 || hash(svg) !== row.sourceSha256) fail('Approved image bytes changed.');
    ids.add(row.id); mediaIds.add(row.mediaId); hashes.add(row.pngSha256);
    entries.push({ ...row, png });
  }
  return entries;
}

export function verifyOriginalRows(entries, images, services) {
  if (images.length !== entries.length || services.length !== 3) fail('Service image baseline count changed.');
  for (const row of entries) {
    const image = images.find((item) => item.id === row.id), service = services.find((item) => item.id === row.serviceId);
    if (!image || !service || service.slug !== row.slug || ['serviceId', 'publicId', 'url', 'altAr', 'altEn', 'sortOrder'].some((key) => image[key] !== row[key])) fail('Service image baseline changed.');
  }
}

export function verifyReadyMedia(entries, media) {
  if (media.length !== entries.length) fail('Managed media count mismatch.');
  for (const row of entries) {
    const item = media.find((value) => value.id === row.mediaId);
    if (!item || item.status !== 'READY' || item.publicId !== row.proposedPublicId || item.mimeType !== 'image/png' || item.sizeBytes !== row.pngSizeBytes || item.sha256 !== row.pngSha256 || typeof item.url !== 'string') fail('Managed media identity mismatch.');
    let url; try { url = new URL(item.url); } catch { fail('Managed media URL mismatch.'); }
    if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || url.port || url.username || url.password || url.search || url.hash || !new RegExp(`^/${TARGET.cloud}/image/upload/(?:v[0-9]+/)?${row.proposedPublicId.replaceAll('/', '\\/')}\\.png$`, 'u').test(url.pathname)) fail('Managed media URL mismatch.');
  }
}

export function alreadyApplied(entries, images, services, media) {
  verifyReadyMedia(entries, media);
  return images.length === 15 && services.length === 3 && entries.every((row) => {
    const image = images.find((item) => item.id === row.id), asset = media.find((item) => item.id === row.mediaId), service = services.find((item) => item.id === row.serviceId);
    return image && service?.slug === row.slug && image.serviceId === row.serviceId && image.altAr === row.altAr && image.altEn === row.altEn && image.sortOrder === row.sortOrder && image.publicId === asset.publicId && image.url === asset.url;
  });
}

export async function uploadApproved(entries, config, ledger, transport, onUploaded = () => {}) {
  if (config?.cloudName !== TARGET.cloud) fail('Cloud target mismatch.');
  const uploaded = [];
  for (const row of entries) {
    const result = await uploadManagedMedia(row.png, 'image/png', config, ledger, transport, () => row.mediaId);
    if (result.kind !== 'created') fail(`Upload stopped: ${result.kind}; media ${row.mediaId}.`);
    const item = { id: row.mediaId, replayed: result.replayed === true };
    uploaded.push(item); onUploaded(item);
  }
  return uploaded;
}

/** Caller must supply a single serializable transaction. No records are created or deleted here. */
export async function updateServiceImageLinks(tx, entries) {
  const imageIds = entries.map((row) => row.id), serviceIds = [...new Set(entries.map((row) => row.serviceId))];
  const imageSelect = { id: true, serviceId: true, publicId: true, url: true, altAr: true, altEn: true, sortOrder: true };
  const images = await tx.serviceImage.findMany({ where: { serviceId: { in: serviceIds } }, select: imageSelect });
  const services = await tx.storeService.findMany({ where: { id: { in: serviceIds } }, select: { id: true, slug: true } });
  const media = await tx.managedMedia.findMany({ where: { id: { in: entries.map((row) => row.mediaId) } }, select: { id: true, status: true, publicId: true, url: true, mimeType: true, sizeBytes: true, sha256: true } });
  verifyReadyMedia(entries, media);
  if (alreadyApplied(entries, images, services, media)) return { updated: 0, alreadyApplied: true };
  verifyOriginalRows(entries, images, services);
  for (const row of entries) {
    const asset = media.find((item) => item.id === row.mediaId);
    const changed = await tx.serviceImage.updateMany({ where: { id: row.id, serviceId: row.serviceId, publicId: row.publicId, url: row.url, altAr: row.altAr, altEn: row.altEn, sortOrder: row.sortOrder }, data: { publicId: asset.publicId, url: asset.url } });
    if (changed.count !== 1) fail('Concurrent service image change detected.');
  }
  const result = await tx.serviceImage.findMany({ where: { id: { in: imageIds } }, select: imageSelect });
  if (result.length !== 15) fail('Final image count mismatch.');
  for (const row of entries) {
    const image = result.find((item) => item.id === row.id), asset = media.find((item) => item.id === row.mediaId);
    if (!image || image.serviceId !== row.serviceId || image.altAr !== row.altAr || image.altEn !== row.altEn || image.sortOrder !== row.sortOrder || image.publicId !== asset.publicId || image.url !== asset.url) fail('Final service image verification failed.');
  }
  return { updated: result.length };
}
