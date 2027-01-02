import { createHash } from 'node:crypto';
import { validImage } from './media-upload-core.ts';

export type PendingMediaSnapshot = {
  id: string; publicId: string; status: string; updatedAt: Date;
  sha256: string; sizeBytes: number; mimeType: string;
  identity: { cloudName: string; sha256: string } | null;
};
export type ProviderObservation =
  | { kind: 'absent' }
  | { kind: 'uncertain' }
  | { kind: 'found'; cloudName: string; publicId: string; canonicalUrl: string; originalBytes: Uint8Array };
export type ReconciliationIO = {
  read(id: string): Promise<PendingMediaSnapshot | null>;
  inspect(media: PendingMediaSnapshot): Promise<ProviderObservation>;
  promote(id: string, expectedUpdatedAt: Date, canonicalUrl: string): Promise<boolean>;
};

/** Read-only by default; a missing provider asset is never permission to re-upload. */
export async function reconcilePendingMedia(id: string, cloudName: string, io: ReconciliationIO, options: { now: Date; minAgeMs: number; apply: boolean; writersDrained: boolean }) {
  if (!Number.isSafeInteger(options.minAgeMs) || options.minAgeMs < 300_000 || !Number.isFinite(options.now.getTime())) return { kind: 'invalid-policy' } as const;
  const media = await io.read(id);
  if (!media) return { kind: 'not-found' } as const;
  if (media.status !== 'PENDING') return { kind: 'not-pending' } as const;
  if (media.publicId !== `pixel-store/prelaunch/${media.id}` || !media.identity || media.identity.cloudName !== cloudName || media.identity.sha256 !== media.sha256) return { kind: 'unverified-ownership' } as const;
  const age = options.now.getTime() - media.updatedAt.getTime();
  if (!Number.isFinite(age) || age < options.minAgeMs) return { kind: 'too-recent' } as const;
  if (!options.writersDrained) return { kind: 'writers-not-drained' } as const;
  let observation: ProviderObservation;
  try { observation = await io.inspect(media); } catch { return { kind: 'provider-uncertain' } as const; }
  if (observation.kind === 'absent') return { kind: 'provider-absent-review' } as const;
  if (observation.kind === 'uncertain') return { kind: 'provider-uncertain' } as const;
  let url: URL;
  try { url = new URL(observation.canonicalUrl); } catch { return { kind: 'provider-mismatch' } as const; }
  const prefix = `/${cloudName}/image/upload/`;
  const path = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length).replace(/^v\d+\//u, '') : '';
  const extensions = media.mimeType === 'image/jpeg' ? ['jpg', 'jpeg'] : media.mimeType === 'image/png' ? ['png'] : media.mimeType === 'image/webp' ? ['webp'] : [];
  if (observation.cloudName !== cloudName || observation.publicId !== media.publicId || url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || url.port || url.username || url.password || url.search || url.hash || !extensions.some((ext) => path === `${media.publicId}.${ext}`)) return { kind: 'provider-mismatch' } as const;
  if (observation.originalBytes.length !== media.sizeBytes || !validImage(observation.originalBytes, media.mimeType) || createHash('sha256').update(observation.originalBytes).digest('hex') !== media.sha256) return { kind: 'original-mismatch' } as const;
  if (!options.apply) return { kind: 'verified-dry-run', id: media.id } as const;
  return await io.promote(media.id, media.updatedAt, observation.canonicalUrl) ? { kind: 'promoted', id: media.id } as const : { kind: 'stale' } as const;
}
