import { createHash, randomUUID } from 'node:crypto';

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp';
export function validImage(bytes: Uint8Array, mime: string): mime is ImageMime {
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) return false;
  const prefix = (values: number[]) => values.every((value, index) => bytes[index] === value);
  if (mime === 'image/jpeg') return prefix([0xff, 0xd8, 0xff]);
  if (mime === 'image/png') return prefix([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (mime === 'image/webp') return prefix([0x52, 0x49, 0x46, 0x46]) && bytes.length >= 12 && [0x57, 0x45, 0x42, 0x50].every((value, index) => bytes[index + 8] === value);
  return false;
}

export type MediaConfig = { cloudName: string; apiKey: string; apiSecret: string };
export function mediaConfig(env: Record<string, string | undefined>): MediaConfig | null {
  const cloudName = env.CLOUDINARY_CLOUD_NAME?.trim(), apiKey = env.CLOUDINARY_API_KEY?.trim(), apiSecret = env.CLOUDINARY_API_SECRET?.trim();
  return cloudName && /^[a-z0-9_-]+$/iu.test(cloudName) && apiKey && apiSecret ? { cloudName, apiKey, apiSecret } : null;
}

export type MediaLedger = {
  reserve(data: { id: string; publicId: string; cloudName: string; mimeType: ImageMime; sizeBytes: number; sha256: string }): Promise<{ kind: 'created' } | { kind: 'existing'; id?: string; replayed?: boolean; publicId: string; mimeType: string; sizeBytes: number; sha256: string; status: string; url: string | null }>;
  complete(id: string, url: string): Promise<boolean>;
};
export type MediaTransport = (data: { bytes: Uint8Array; mimeType: ImageMime; publicId: string; config: MediaConfig }) => Promise<{ publicId: string; url: string } | null>;

/** PENDING is retained on provider/database failure for manual reconciliation. */
export async function uploadManagedMedia(bytes: Uint8Array, mime: string, config: MediaConfig | null, ledger: MediaLedger, transport: MediaTransport, makeId: () => string = randomUUID) {
  if (!validImage(bytes, mime)) return { kind: 'invalid-image' } as const;
  if (!config) return { kind: 'unconfigured' } as const;
  const id = makeId();
  const publicId = `pixel-store/prelaunch/${id}`;
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const reservation = await ledger.reserve({ id, publicId, cloudName: config.cloudName, mimeType: mime, sizeBytes: bytes.length, sha256 });
  if (reservation.kind === 'existing') {
    const existingId = reservation.id ?? id;
    if (reservation.mimeType !== mime || reservation.sizeBytes !== bytes.length || reservation.sha256 !== sha256) return { kind: 'conflict' } as const;
    if (reservation.publicId !== `pixel-store/prelaunch/${existingId}`) return { kind: 'ownership-conflict' } as const;
    if (reservation.status === 'READY' && reservation.url) {
      let url: URL;
      try { url = new URL(reservation.url); } catch { return { kind: 'ownership-conflict' } as const; }
      const prefix = `/${config.cloudName}/image/upload/`;
      const path = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length).replace(/^v\d+\//u, '') : '';
      const extensions = mime === 'image/jpeg' ? ['jpg', 'jpeg'] : mime === 'image/png' ? ['png'] : ['webp'];
      if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || url.port || url.username || url.password || url.search || url.hash || !extensions.some((ext) => path === `${reservation.publicId}.${ext}`)) return { kind: 'ownership-conflict' } as const;
      return { kind: 'created', item: { id: existingId, publicId: reservation.publicId, url: reservation.url, mimeType: mime, sizeBytes: bytes.length }, replayed: reservation.replayed ?? true, reused: reservation.replayed === false } as const;
    }
    return { kind: 'pending', id: existingId } as const;
  }
  try {
    const result = await transport({ bytes, mimeType: mime, publicId, config });
    if (!result || result.publicId !== publicId) return { kind: 'pending', id } as const;
    const url = new URL(result.url);
    const prefix = `/${config.cloudName}/image/upload/`;
    const assetPath = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length).replace(/^v\d+\//u, '') : '';
    const allowedExtensions = mime === 'image/jpeg' ? ['jpg', 'jpeg'] : mime === 'image/png' ? ['png'] : ['webp'];
    if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || url.port || url.username || url.password || url.search || url.hash || !allowedExtensions.some((extension) => assetPath === `${publicId}.${extension}`)) return { kind: 'pending', id } as const;
    if (!await ledger.complete(id, result.url)) return { kind: 'pending', id } as const;
    return { kind: 'created', item: { id, publicId, url: result.url, mimeType: mime, sizeBytes: bytes.length } } as const;
  } catch { return { kind: 'pending', id } as const; }
}

/** Cloudinary server-side upload with server-generated ID; no remote URL input. */
export const cloudinaryTransport: MediaTransport = async ({ bytes, mimeType, publicId, config }) => {
  const form = new FormData();
  form.set('file', new Blob([Uint8Array.from(bytes).buffer], { type: mimeType }), 'upload');
  form.set('public_id', publicId);
  form.set('overwrite', 'false');
  const authorization = Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64');
  const response = await fetch(`https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`, { method: 'POST', headers: { Authorization: `Basic ${authorization}` }, body: form, signal: AbortSignal.timeout(30000) });
  if (!response.ok) return null;
  const body: unknown = await response.json();
  if (!body || typeof body !== 'object' || !('public_id' in body) || !('secure_url' in body) || typeof body.public_id !== 'string' || typeof body.secure_url !== 'string') return null;
  return { publicId: body.public_id, url: body.secure_url };
};
