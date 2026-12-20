import { mapProduct, type CatalogProductDTO, type ProductRecord } from './design-adapters.ts';

export const PUBLIC_CONTENT_SECTIONS = ['catalog', 'homepage', 'offers', 'services', 'settings'] as const;
export type PublicContentSection = (typeof PUBLIC_CONTENT_SECTIONS)[number];

export type PublicOfferRecord = {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string | null;
  descriptionEn: string | null;
  priceUsdCents: number;
  startsAt: Date;
  endsAt: Date;
  product: {
    id: string;
    slug: string;
    sku: string;
    nameAr: string;
    nameEn: string | null;
    priceUsdCents: number;
  };
};

export type PublicActiveOfferRecord = {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string | null;
  descriptionEn: string | null;
  priceUsdCents: number;
  startsAt: Date;
  endsAt: Date;
};

export type PublicProductDetailRecord = ProductRecord & { offers: PublicActiveOfferRecord[] };

function bilingual(ar: string | null | undefined, en: string | null | undefined) {
  const arabic = ar ?? '';
  return { ar: arabic, en: en ?? arabic };
}

/** Parses repeated ?section= values; an omitted value returns the complete public document. */
export function publicContentSectionsFromSearchParams(params: URLSearchParams): PublicContentSection[] {
  const requested = [...new Set(params.getAll('section'))].filter(
    (value): value is PublicContentSection => (PUBLIC_CONTENT_SECTIONS as readonly string[]).includes(value),
  );
  return requested.length > 0 ? requested : [...PUBLIC_CONTENT_SECTIONS];
}

export function mapPublicProductDetail(record: PublicProductDetailRecord) {
  const product: CatalogProductDTO = mapProduct(record);
  const representativeUsdCents = product.variants.enabled
    ? product.variants.representative.priceUsdCents
    : record.priceUsdCents;
  const activeOffer = product.variants.enabled
    ? undefined
    : record.offers.find((offer) => offer.priceUsdCents < record.priceUsdCents);
  const effectiveUsdCents = activeOffer?.priceUsdCents ?? representativeUsdCents;
  const galleryFallback = product.galleryImages[0] ?? product.primaryImage;
  const publicVariants = record.variants?.filter((variant) => variant.isActive)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.id.localeCompare(right.id))
    .map((variant) => ({
      id: variant.id,
      value: variant.value,
      priceUsdCents: variant.priceUsdCents,
      stockStatus: variant.stockStatus,
      requestable: variant.stockStatus !== 'OUT_OF_STOCK',
      imageUrl: variant.image?.url ?? galleryFallback,
      sortOrder: variant.sortOrder,
    })) ?? [];

  return {
    ...product,
    priceUsdCents: representativeUsdCents,
    effectivePriceUsdCents: effectiveUsdCents,
    variantSelection: {
      ...product.variants,
      items: publicVariants,
    },
    ...(activeOffer ? {
      activeOffer: {
        id: activeOffer.id,
        title: bilingual(activeOffer.titleAr, activeOffer.titleEn),
        description: bilingual(activeOffer.descriptionAr, activeOffer.descriptionEn),
        priceUsdCents: activeOffer.priceUsdCents,
        startsAt: activeOffer.startsAt.toISOString(),
        endsAt: activeOffer.endsAt.toISOString(),
      },
    } : {}),
  };
}

export function mapPublicOffer(record: PublicOfferRecord) {
  return {
    id: record.id,
    title: bilingual(record.titleAr, record.titleEn),
    description: bilingual(record.descriptionAr, record.descriptionEn),
    priceUsdCents: record.priceUsdCents,
    basePriceUsdCents: record.product.priceUsdCents,
    savingsUsdCents: Math.max(0, record.product.priceUsdCents - record.priceUsdCents),
    startsAt: record.startsAt.toISOString(),
    endsAt: record.endsAt.toISOString(),
    product: {
      id: record.product.id,
      slug: record.product.slug,
      sku: record.product.sku,
      name: bilingual(record.product.nameAr, record.product.nameEn),
    },
  };
}

export function mapPublicBanners(records: Array<{
  id: string; kind: 'HERO' | 'PROMO'; titleAr: string; titleEn: string;
  subtitleAr: string | null; subtitleEn: string | null; imageUrl: string;
  destinationUrl: string | null; destinationLabelAr: string | null; destinationLabelEn: string | null;
}>) {
  return records.map((record) => ({
    id: record.id,
    kind: record.kind,
    title: bilingual(record.titleAr, record.titleEn),
    subtitle: bilingual(record.subtitleAr, record.subtitleEn),
    imageUrl: record.imageUrl,
    destinationUrl: record.destinationUrl,
    destinationLabel: bilingual(record.destinationLabelAr, record.destinationLabelEn),
  }));
}

export function mapPublicCatalog(catalog: {
  categories: Array<{
    id: string; slug: string; nameAr: string; nameEn: string; descriptionAr: string | null; descriptionEn: string | null;
    imageUrl: string | null; sortOrder: number; parent: { id: string; slug: string; nameAr: string; nameEn: string } | null;
    children: Array<{ id: string; slug: string; nameAr: string; nameEn: string; descriptionAr: string | null; descriptionEn: string | null; imageUrl: string | null; sortOrder: number }>;
    useCaseTags: Array<{ id: string; slug: string; nameAr: string; nameEn: string }>;
    _count: { products: number };
  }>;
  brands: Array<{ id: string; slug: string; name: string; descriptionAr: string | null; descriptionEn: string | null; logoUrl: string | null; websiteUrl: string | null; sortOrder: number }>;
  useCaseTags: Array<{ id: string; slug: string; nameAr: string; nameEn: string; descriptionAr: string | null; descriptionEn: string | null; sortOrder: number; categories: Array<{ slug: string }> }>;
}) {
  const category = (record: {
    id: string; slug: string; nameAr: string; nameEn: string; descriptionAr: string | null; descriptionEn: string | null; imageUrl: string | null; sortOrder: number;
  }) => ({
    id: record.id,
    slug: record.slug,
    name: bilingual(record.nameAr, record.nameEn),
    description: bilingual(record.descriptionAr, record.descriptionEn),
    imageUrl: record.imageUrl,
    sortOrder: record.sortOrder,
  });
  return {
    categories: catalog.categories.map((record) => ({
      ...category(record),
      parent: record.parent ? { id: record.parent.id, slug: record.parent.slug, name: bilingual(record.parent.nameAr, record.parent.nameEn) } : null,
      children: record.children.map(category),
      useCaseTags: record.useCaseTags.map((tag) => ({ id: tag.id, slug: tag.slug, name: bilingual(tag.nameAr, tag.nameEn) })),
      productCount: record._count.products,
    })),
    brands: catalog.brands.map((record) => ({
      id: record.id,
      slug: record.slug,
      name: record.name,
      description: bilingual(record.descriptionAr, record.descriptionEn),
      logoUrl: record.logoUrl,
      websiteUrl: record.websiteUrl,
      sortOrder: record.sortOrder,
    })),
    useCaseTags: catalog.useCaseTags.map((record) => ({
      id: record.id,
      slug: record.slug,
      name: bilingual(record.nameAr, record.nameEn),
      description: bilingual(record.descriptionAr, record.descriptionEn),
      sortOrder: record.sortOrder,
      categorySlugs: record.categories.map((category) => category.slug),
    })),
  };
}

export function mapPublicService(record: {
  id: string; slug: string; nameAr: string; nameEn: string;
  shortDescriptionAr: string | null; shortDescriptionEn: string | null;
  descriptionAr: string; descriptionEn: string; highlights: unknown; workflowSteps: unknown;
  isFeatured: boolean; images: Array<{ url: string; altAr: string | null; altEn: string | null; sortOrder: number }>;
}) {
  return {
    id: record.id,
    slug: record.slug,
    name: bilingual(record.nameAr, record.nameEn),
    shortDescription: bilingual(record.shortDescriptionAr, record.shortDescriptionEn),
    description: bilingual(record.descriptionAr, record.descriptionEn),
    highlights: record.highlights,
    workflowSteps: record.workflowSteps,
    isFeatured: record.isFeatured,
    images: [...record.images]
      .sort((left, right) => left.sortOrder - right.sortOrder)
      .slice(0, 5)
      .map((image) => ({ url: image.url, alt: bilingual(image.altAr, image.altEn), sortOrder: image.sortOrder })),
  };
}
