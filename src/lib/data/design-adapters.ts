import { usdCentsToDisplay } from './money.ts';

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
  createdAt: string;
  updatedAt: string;
};

export type ProductRecord = {
  id: string;
  slug: string;
  sku: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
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
};

function bilingual(ar: string | null | undefined, en: string | null | undefined): BilingualTextDTO {
  return { ar: ar ?? '', en: en ?? '' };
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
    const strings = ['labelAr', 'labelEn', 'valueAr', 'valueEn'].map((key) => record[key]);
    if (!strings.every((itemValue) => typeof itemValue === 'string' && itemValue.length > 0)) return [];
    return [{
      label: bilingual(record.labelAr as string, record.labelEn as string),
      value: bilingual(record.valueAr as string, record.valueEn as string),
    }];
  });
}

/** Keeps the established public catalog JSON shape without importing frontend models. */
export function mapProduct(record: ProductRecord): CatalogProductDTO {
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
    priceUsd: usdCentsToDisplay(record.priceUsdCents),
    condition: record.condition,
    availability: record.stockStatus,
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
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
