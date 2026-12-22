import { usdCentsToDisplay } from './money.ts';
import { resolvePublicVariantFamily } from '../product-variants.ts';

/** API-owned catalog response contract, intentionally independent of UI types. */
export type BilingualTextDTO = { ar: string; en: string };
export type CatalogProductDTO = {
  id: string;
  slug: string;
  sku: string;
  name: BilingualTextDTO;
  description: BilingualTextDTO;
  categoryId: string;
  subcategoryId?: string;
  brandId: string;
  useCaseIds: string[];
  priceUsd: number;
  condition: 'NEW' | 'USED';
  availability: 'IN_STOCK' | 'OUT_OF_STOCK' | 'ON_REQUEST';
  primaryImage: string;
  secondaryImage: string;
  galleryImages: string[];
  isBestSeller: boolean;
  isNewArrival: boolean;
  isFeatured: boolean;
  isActive: boolean;
  laptopSpecs?: { processor: string; memory: string; storage: string; display: string };
  specs: Array<{ label: BilingualTextDTO; value: BilingualTextDTO }>;
  attributes: Array<{
    id: string;
    definitionId: string;
    valueId: string;
    name: BilingualTextDTO;
    value: BilingualTextDTO;
    sortOrder: number;
  }>;
  variants: {
    enabled: boolean;
    axisName: string | null;
    representative: { priceUsdCents: number | null; stockStatus: 'IN_STOCK' | 'OUT_OF_STOCK' | 'ON_REQUEST'; hasAvailableVariant: boolean };
    defaultSelectionId: string | null;
  };
  createdAt: string;
  updatedAt: string;
};

export type ProductRecord = {
  id: string;
  slug: string;
  sku: string;
  nameAr: string;
  nameEn: string | null;
  descriptionAr: string;
  descriptionEn: string | null;
  priceUsdCents: number;
  stockStatus: CatalogProductDTO['availability'];
  condition: CatalogProductDTO['condition'];
  isBestSeller: boolean;
  isNewArrival: boolean;
  isFeatured: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  extraSpecs: unknown;
  category: { slug: string; parent: { slug: string } | null };
  brand: { slug: string };
  useCaseTags: Array<{ slug: string }>;
  laptopSpecs: { processor: string | null; memory: string | null; storage: string | null; display: string | null } | null;
  images: Array<{ url: string; sortOrder: number }>;
  attributes?: Array<{
    id: string;
    sortOrder: number;
    attributeDefinition: { id: string; nameAr: string; nameEn: string | null };
    attributeValue: { id: string; valueAr: string; valueEn: string | null };
  }>;
  variantAxisName?: string | null;
  variants?: Array<{
    id: string;
    value: string;
    priceUsdCents: number;
    stockStatus: CatalogProductDTO['availability'];
    sortOrder: number;
    isActive: boolean;
    image: { url: string } | null;
  }>;
};

function bilingual(ar: string | null | undefined, en: string | null | undefined): BilingualTextDTO {
  const arabic = ar ?? '';
  return { ar: arabic, en: en ?? arabic };
}

function orderedUrls(images: ProductRecord['images']) {
  return [...images]
    .sort((left, right) => left.sortOrder - right.sortOrder)
    .map((image) => image.url)
    .filter(Boolean)
    .slice(0, 5);
}

function fallbackVisualKey(record: ProductRecord) {
  const category = (record.category.parent?.slug ?? record.category.slug).toLowerCase();
  if (category.includes('laptop')) return 'cat-laptops';
  if (category.includes('audio') || category.includes('headset')) return 'audio-earbuds-front';
  if (category.includes('accessor') || category.includes('keyboard') || category.includes('mouse')) return 'cat-accessories';
  if (category.includes('build') || category.includes('gaming')) return 'build-nebula-front';
  return 'cat-components';
}

function mapSpecifications(value: unknown): CatalogProductDTO['specs'] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const labelAr = typeof record.labelAr === 'string' ? record.labelAr.trim() : '';
    const valueAr = typeof record.valueAr === 'string' ? record.valueAr.trim() : '';
    if (!labelAr || !valueAr) return [];
    const labelEn = typeof record.labelEn === 'string' && record.labelEn.trim() ? record.labelEn : '';
    const valueEn = typeof record.valueEn === 'string' && record.valueEn.trim() ? record.valueEn : '';
    return [{
      label: bilingual(labelAr, labelEn || labelAr),
      value: bilingual(valueAr, valueEn || valueAr),
    }];
  });
}

/** Keeps the established public catalog JSON shape without importing frontend models. */
export function mapProduct(record: ProductRecord): CatalogProductDTO {
  const family = resolvePublicVariantFamily(record.variantAxisName, record.variants?.map((variant) => ({
    ...variant,
    imageUrl: variant.image?.url ?? null,
  })));
  const familyPriceUsdCents = family.enabled ? family.representative.priceUsdCents : record.priceUsdCents;
  const familyAvailability = family.enabled ? family.representative.stockStatus : record.stockStatus;
  const galleryImages = orderedUrls(record.images);
  const primaryImage = galleryImages[0] ?? fallbackVisualKey(record);
  return {
    id: record.id,
    slug: record.slug,
    sku: record.sku,
    name: bilingual(record.nameAr, record.nameEn),
    description: bilingual(record.descriptionAr, record.descriptionEn),
    categoryId: record.category.parent?.slug ?? record.category.slug,
    ...(record.category.parent ? { subcategoryId: record.category.slug } : {}),
    brandId: record.brand.slug,
    useCaseIds: record.useCaseTags.map((tag) => tag.slug),
    priceUsd: usdCentsToDisplay(familyPriceUsdCents ?? record.priceUsdCents),
    condition: record.condition,
    availability: familyAvailability,
    primaryImage,
    secondaryImage: galleryImages[1] ?? primaryImage,
    galleryImages,
    isBestSeller: record.isBestSeller,
    isNewArrival: record.isNewArrival,
    isFeatured: record.isFeatured,
    isActive: record.isActive,
    ...(record.laptopSpecs ? {
      laptopSpecs: {
        processor: record.laptopSpecs.processor ?? '', memory: record.laptopSpecs.memory ?? '',
        storage: record.laptopSpecs.storage ?? '', display: record.laptopSpecs.display ?? '',
      },
    } : {}),
    specs: mapSpecifications(record.extraSpecs),
    attributes: (record.attributes ?? []).map((attribute) => ({
      id: attribute.id,
      definitionId: attribute.attributeDefinition.id,
      valueId: attribute.attributeValue.id,
      name: bilingual(attribute.attributeDefinition.nameAr, attribute.attributeDefinition.nameEn ?? attribute.attributeDefinition.nameAr),
      value: bilingual(attribute.attributeValue.valueAr, attribute.attributeValue.valueEn ?? attribute.attributeValue.valueAr),
      sortOrder: attribute.sortOrder,
    })),
    variants: {
      enabled: family.enabled,
      axisName: family.axisName,
      representative: family.representative,
      defaultSelectionId: family.defaultSelectionId,
    },
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
