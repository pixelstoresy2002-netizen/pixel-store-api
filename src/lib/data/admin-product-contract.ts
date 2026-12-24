import { resolveVariantRepresentativePricing } from '../product-variants.ts';
import { attributeText } from '../product-attributes.ts';

export interface AdminProductRecord {
  id: string;
  sku: string;
  slug: string;
  nameAr: string;
  nameEn: string | null;
  descriptionAr: string;
  descriptionEn: string | null;
  condition: 'NEW' | 'USED';
  isActive: boolean;
  stockStatus: 'IN_STOCK' | 'OUT_OF_STOCK' | 'ON_REQUEST';
  priceUsdCents: number;
  variantAxisName?: string | null;
  isBestSeller: boolean;
  isNewArrival: boolean;
  isFeatured: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
  category: { id: string; slug: string; nameAr: string; nameEn: string };
  brand: { id: string; slug: string; name: string };
  laptopSpecs?: { processor: string | null; memory: string | null; storage: string | null; display: string | null } | null;
  images: Array<{
    id: string;
    url: string;
    altAr: string | null;
    altEn: string | null;
    sortOrder: number;
  }>;
  variants?: Array<{
    id: string;
    value: string;
    priceUsdCents: number;
    stockStatus: 'IN_STOCK' | 'OUT_OF_STOCK' | 'ON_REQUEST';
    imageId: string | null;
    sortOrder: number;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    image: { id: string; url: string } | null;
  }>;
  useCaseTags?: Array<{ id: string; slug: string; nameAr: string; nameEn: string }>;
  attributes?: Array<{
    id: string;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
    attributeDefinition: { id: string; normalizedName: string; nameAr: string; nameEn: string | null };
    attributeValue: { id: string; normalizedValue: string; valueAr: string; valueEn: string | null };
  }>;
}

export interface AdminProductDTO {
  id: string;
  sku: string;
  slug: string;
  name: { ar: string; en: string };
  description: { ar: string; en: string };
  category: { id: string; slug: string; name: { ar: string; en: string } };
  brand: { id: string; slug: string; name: string };
  laptopSpecs: { processor: string | null; memory: string | null; storage: string | null; display: string | null } | null;
  condition: 'NEW' | 'USED';
  isActive: boolean;
  stockStatus: 'IN_STOCK' | 'OUT_OF_STOCK' | 'ON_REQUEST';
  priceUsdCents: number;
  variants: {
    enabled: boolean;
    axisName: string | null;
    items: Array<{
      id: string;
      value: string;
      priceUsdCents: number;
      stockStatus: 'IN_STOCK' | 'OUT_OF_STOCK' | 'ON_REQUEST';
      imageId: string | null;
      imageUrl: string | null;
      sortOrder: number;
      isActive: boolean;
      createdAt: string;
      updatedAt: string;
    }>;
    representative: {
      priceUsdCents: number | null;
      stockStatus: 'IN_STOCK' | 'OUT_OF_STOCK' | 'ON_REQUEST';
      hasAvailableVariant: boolean;
    } | null;
  };
  attributes: Array<{
    id: string;
    definitionId: string;
    valueId: string;
    name: { ar: string; en: string | null };
    value: { ar: string; en: string | null };
    sortOrder: number;
    createdAt: string;
    updatedAt: string;
  }>;
  useCaseTags: Array<{ id: string; slug: string; name: { ar: string; en: string } }>;
  merchandising: { isBestSeller: boolean; isNewArrival: boolean; isFeatured: boolean; sortOrder: number };
  images: Array<{ id: string; url: string; alt: { ar: string | null; en: string | null }; sortOrder: number }>;
  createdAt: string;
  updatedAt: string;
}

export function mapProductForAdmin(record: AdminProductRecord): AdminProductDTO {
  const variants = record.variants ?? [];
  const attributes = record.attributes ?? [];
  const enabledVariants = record.variantAxisName !== undefined && record.variantAxisName !== null;
  const representative = enabledVariants
    ? resolveVariantRepresentativePricing(variants)
    : null;
  return {
    id: record.id,
    sku: record.sku,
    slug: record.slug,
    name: { ar: record.nameAr, en: record.nameEn ?? record.nameAr },
    description: { ar: record.descriptionAr, en: record.descriptionEn ?? record.descriptionAr },
    category: {
      id: record.category.id,
      slug: record.category.slug,
      name: { ar: record.category.nameAr, en: record.category.nameEn },
    },
    brand: { id: record.brand.id, slug: record.brand.slug, name: record.brand.name },
    laptopSpecs: record.laptopSpecs ? { ...record.laptopSpecs } : null,
    condition: record.condition,
    isActive: record.isActive,
    stockStatus: record.stockStatus,
    priceUsdCents: record.priceUsdCents,
    variants: {
      enabled: enabledVariants,
      axisName: record.variantAxisName ?? null,
      items: variants.map((variant) => ({
        id: variant.id,
        value: variant.value,
        priceUsdCents: variant.priceUsdCents,
        stockStatus: variant.stockStatus,
        imageId: variant.imageId,
        imageUrl: variant.image?.url ?? null,
        sortOrder: variant.sortOrder,
        isActive: variant.isActive,
        createdAt: variant.createdAt.toISOString(),
        updatedAt: variant.updatedAt.toISOString(),
      })),
      representative,
    },
    attributes: attributes.map((attribute) => ({
      id: attribute.id,
      definitionId: attribute.attributeDefinition.id,
      valueId: attribute.attributeValue.id,
      name: attributeText(attribute.attributeDefinition.nameAr, attribute.attributeDefinition.nameEn),
      value: attributeText(attribute.attributeValue.valueAr, attribute.attributeValue.valueEn),
      sortOrder: attribute.sortOrder,
      createdAt: attribute.createdAt.toISOString(),
      updatedAt: attribute.updatedAt.toISOString(),
    })),
    useCaseTags: (record.useCaseTags ?? []).map((tag) => ({ id: tag.id, slug: tag.slug, name: { ar: tag.nameAr, en: tag.nameEn } })),
    merchandising: {
      isBestSeller: record.isBestSeller,
      isNewArrival: record.isNewArrival,
      isFeatured: record.isFeatured,
      sortOrder: record.sortOrder,
    },
    images: record.images.map((image) => ({
      id: image.id,
      url: image.url,
      alt: { ar: image.altAr, en: image.altEn },
      sortOrder: image.sortOrder,
    })),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
