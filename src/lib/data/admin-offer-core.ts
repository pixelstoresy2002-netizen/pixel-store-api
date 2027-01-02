import { offerState, type AdminOfferCreateInput, type AdminOfferUpdateInput } from '../admin-offer-contract.ts';

export type OfferRecord = { id: string; productId: string; titleAr: string; titleEn: string; descriptionAr: string | null; descriptionEn: string | null; priceUsdCents: number; startsAt: Date; endsAt: Date; isEnabled: boolean; isExclusive: boolean; sortOrder: number; createdAt: Date; updatedAt: Date };
export type OfferTransaction = {
  product: { findUnique(args: unknown): Promise<{ id: string; priceUsdCents: number; variantAxisName: string | null } | null> };
  offer: { findUnique(args: unknown): Promise<OfferRecord | null>; findFirst(args: unknown): Promise<{ id: string } | null>; create(args: unknown): Promise<OfferRecord>; updateMany(args: unknown): Promise<{ count: number }> };
};
export type OfferRunner = { transaction<T>(fn: (tx: OfferTransaction) => Promise<T>): Promise<T> };
export function mapOffer(item: OfferRecord, now: Date) { return { ...item, startsAt: item.startsAt.toISOString(), endsAt: item.endsAt.toISOString(), createdAt: item.createdAt.toISOString(), updatedAt: item.updatedAt.toISOString(), state: offerState(item, now) }; }

export async function saveOffer(runner: OfferRunner, input: AdminOfferCreateInput | AdminOfferUpdateInput, now: Date) {
  try {
    return await runner.transaction(async (tx) => {
      const updating = 'id' in input;
      const old = updating ? await tx.offer.findUnique({ where: { id: input.id } }) : null;
      if (updating && !old) return { kind: 'not-found' } as const;
      if (updating && old?.updatedAt.toISOString() !== input.expectedUpdatedAt) return { kind: 'conflict' } as const;
      const productId = updating ? old!.productId : input.productId;
      const product = await tx.product.findUnique({ where: { id: productId }, select: { id: true, priceUsdCents: true, variantAxisName: true } });
      if (!product) return { kind: 'invalid-product' } as const;
      const priceUsdCents = input.priceUsdCents ?? old!.priceUsdCents;
      const startsAt = input.startsAt ? new Date(input.startsAt) : old!.startsAt;
      const endsAt = input.endsAt ? new Date(input.endsAt) : old!.endsAt;
      const isEnabled = input.isEnabled ?? old?.isEnabled ?? false;
      const disabling = updating && input.isEnabled === false && Object.keys(input).every((key) => ['id', 'expectedUpdatedAt', 'isEnabled'].includes(key));
      if (product.variantAxisName !== null && !disabling) return { kind: 'variant-conflict' } as const;
      if (!disabling && (startsAt >= endsAt || priceUsdCents >= product.priceUsdCents)) return { kind: 'invalid-offer' } as const;
      if (isEnabled && await tx.offer.findFirst({ where: { productId, isEnabled: true, startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, ...(old ? { id: { not: old.id } } : {}) }, select: { id: true } })) return { kind: 'overlap' } as const;
      if (!updating) {
        const item = await tx.offer.create({ data: { ...input, startsAt, endsAt, isEnabled } });
        return { kind: 'created', item: mapOffer(item, now) } as const;
      }
      const { id, expectedUpdatedAt, ...changes } = input;
      void expectedUpdatedAt;
      const data = { ...changes, ...(changes.startsAt ? { startsAt } : {}), ...(changes.endsAt ? { endsAt } : {}) };
      const updated = await tx.offer.updateMany({ where: { id, updatedAt: old!.updatedAt }, data });
      if (!updated.count) return { kind: 'conflict' } as const;
      const item = await tx.offer.findUnique({ where: { id } });
      return item ? { kind: 'updated', item: mapOffer(item, now) } as const : { kind: 'not-found' } as const;
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && (error.code === 'P2034' || error.code === 'P2002')) return { kind: 'conflict' } as const;
    if (typeof error === 'object' && error !== null && 'cause' in error && typeof error.cause === 'object' && error.cause !== null && 'originalCode' in error.cause && error.cause.originalCode === '40001' && 'kind' in error.cause && error.cause.kind === 'TransactionWriteConflict') return { kind: 'conflict' } as const;
    throw error;
  }
}
