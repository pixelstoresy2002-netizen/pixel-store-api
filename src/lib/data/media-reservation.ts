import type { Prisma, PrismaClient } from '../../generated/prisma/client.ts';
import type { MediaLedger } from '../media-upload-core.ts';

type Database = Pick<PrismaClient, '$transaction'>;
type ReserveInput = Parameters<MediaLedger['reserve']>[0];
function retryable(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  if ('code' in error && (error.code === 'P2002' || error.code === 'P2034')) return true;
  if ('cause' in error && error.cause && typeof error.cause === 'object') {
    const cause = error.cause;
    return ('originalCode' in cause && (cause.originalCode === '40001' || cause.originalCode === '23505' || cause.originalCode === '40P01')) || ('kind' in cause && (cause.kind === 'TransactionWriteConflict' || cause.kind === 'UniqueConstraintViolation'));
  }
  return false;
}

/** Commit the key and content reservation before making any provider request. */
export async function reserveMediaContent(db: Database, input: ReserveInput): ReturnType<MediaLedger['reserve']> {
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      return await db.$transaction(async (tx: Prisma.TransactionClient) => {
        const key = await tx.mediaUploadKey.findUnique({ where: { id: input.id }, include: { media: true } });
        if (key) return { kind: 'existing' as const, ...key.media, replayed: true };
        // Before this migration, the request key was itself the media ID.
        const legacy = await tx.managedMedia.findUnique({ where: { id: input.id } });
        if (legacy) return { kind: 'existing' as const, ...legacy, replayed: true };
        const identity = await tx.mediaContentIdentity.findUnique({ where: { cloudName_sha256: { cloudName: input.cloudName, sha256: input.sha256 } }, include: { media: true } });
        if (identity) {
          await tx.mediaUploadKey.create({ data: { id: input.id, mediaId: identity.mediaId } });
          return { kind: 'existing' as const, ...identity.media, replayed: false };
        }
        const { cloudName, ...media } = input;
        await tx.managedMedia.create({ data: media });
        await tx.mediaContentIdentity.create({ data: { cloudName, sha256: input.sha256, mediaId: input.id } });
        await tx.mediaUploadKey.create({ data: { id: input.id, mediaId: input.id } });
        return { kind: 'created' as const };
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (!retryable(error) || attempt === 7) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5 * (attempt + 1)));
    }
  }
  throw new Error('Media reservation conflicted.');
}
