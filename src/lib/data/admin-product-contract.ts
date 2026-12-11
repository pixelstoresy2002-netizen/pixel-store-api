export interface AdminProductRecord {
  id: string;
  sku: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  condition: 'NEW' | 'USED';
  isActive: boolean;
  stockStatus: 'IN_STOCK' | 'OUT_OF_STOCK' | 'ON_REQUEST';
  priceUsdCents: number;
  isBestSeller: boolean;
  isNewArrival: boolean;
  isFeatured: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
  category: { id: string; slug: string; nameAr: string; nameEn: string };
  brand: { id: string; slug: string; name: string };
  images: Array<{
    id: string;
    url: string;
    altAr: string | null;
    altEn: string | null;
    sortOrder: number;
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
  condition: 'NEW' | 'USED';
  isActive: boolean;
  stockStatus: 'IN_STOCK' | 'OUT_OF_STOCK' | 'ON_REQUEST';
  priceUsdCents: number;
  merchandising: { isBestSeller: boolean; isNewArrival: boolean; isFeatured: boolean; sortOrder: number };
  images: Array<{ id: string; url: string; alt: { ar: string | null; en: string | null }; sortOrder: number }>;
  createdAt: string;
  updatedAt: string;
}

export function mapProductForAdmin(record: AdminProductRecord): AdminProductDTO {
  return {
    id: record.id,
    sku: record.sku,
    slug: record.slug,
    name: { ar: record.nameAr, en: record.nameEn },
    description: { ar: record.descriptionAr, en: record.descriptionEn },
    category: {
      id: record.category.id,
      slug: record.category.slug,
      name: { ar: record.category.nameAr, en: record.category.nameEn },
    },
    brand: { id: record.brand.id, slug: record.brand.slug, name: record.brand.name },
    condition: record.condition,
    isActive: record.isActive,
    stockStatus: record.stockStatus,
    priceUsdCents: record.priceUsdCents,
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
