export type VariantStockStatus = 'IN_STOCK' | 'OUT_OF_STOCK' | 'ON_REQUEST';

export type VariantPriceInput = {
  priceUsdCents: number;
  stockStatus: VariantStockStatus;
  isActive: boolean;
};

export type VariantRepresentativePricing = {
  priceUsdCents: number | null;
  stockStatus: VariantStockStatus;
  hasAvailableVariant: boolean;
};

export type PublicVariantInput = VariantPriceInput & {
  id: string;
  value: string;
  sortOrder: number;
  imageUrl: string | null;
};

export type PublicVariantFamily = {
  enabled: boolean;
  axisName: string | null;
  representative: VariantRepresentativePricing;
  defaultSelectionId: string | null;
  items: Array<PublicVariantInput & { requestable: boolean }>;
};

/** Normalized values are unique per product, including archived values. */
export function normalizeVariantValue(value: string) {
  return value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('en-US');
}

/**
 * IN_STOCK is preferred, ON_REQUEST remains requestable, and OUT_OF_STOCK is
 * unavailable. A family price is the least expensive requestable active value;
 * if none are requestable, it is the least expensive active value.
 */
export function resolveVariantRepresentativePricing(
  variants: VariantPriceInput[],
): VariantRepresentativePricing {
  const active = variants.filter((variant) => variant.isActive);
  const available = active.filter((variant) => variant.stockStatus !== 'OUT_OF_STOCK');
  const source = available.length > 0 ? available : active;
  const priceUsdCents = source.length > 0
    ? Math.min(...source.map((variant) => variant.priceUsdCents))
    : null;

  if (available.some((variant) => variant.stockStatus === 'IN_STOCK')) {
    return { priceUsdCents, stockStatus: 'IN_STOCK', hasAvailableVariant: true };
  }
  if (available.length > 0) {
    return { priceUsdCents, stockStatus: 'ON_REQUEST', hasAvailableVariant: true };
  }
  return { priceUsdCents, stockStatus: 'OUT_OF_STOCK', hasAvailableVariant: false };
}

/** Public values deliberately exclude archived variants; configuration with no
 * active values stays visible only as unavailable and cannot be requested. */
export function resolvePublicVariantFamily(
  axisName: string | null | undefined,
  variants: PublicVariantInput[] | undefined,
): PublicVariantFamily {
  if (!axisName) {
    return {
      enabled: false,
      axisName: null,
      representative: { priceUsdCents: null, stockStatus: 'OUT_OF_STOCK', hasAvailableVariant: false },
      defaultSelectionId: null,
      items: [],
    };
  }
  const items = (variants ?? [])
    .filter((variant) => variant.isActive)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.id.localeCompare(right.id))
    .map((variant) => ({ ...variant, requestable: variant.stockStatus !== 'OUT_OF_STOCK' }));
  const representative = resolveVariantRepresentativePricing(items);
  const defaultSelectionId = items.find((variant) => variant.requestable)?.id ?? null;
  return { enabled: true, axisName, representative, defaultSelectionId, items };
}
