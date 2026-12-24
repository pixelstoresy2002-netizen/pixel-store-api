import 'server-only';

import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';

import { getBrands, getCategoryHierarchy, getProducts, getUseCaseTags } from './catalog-queries';
import { normalizeIdentifier } from './query-inputs';
import { type PublicContentSection } from './public-content-contract';

const serviceSelect = {
  id: true,
  slug: true,
  nameAr: true,
  nameEn: true,
  shortDescriptionAr: true,
  shortDescriptionEn: true,
  descriptionAr: true,
  descriptionEn: true,
  highlights: true,
  workflowSteps: true,
  isFeatured: true,
  images: {
    select: { url: true, altAr: true, altEn: true, sortOrder: true },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    take: 5,
  },
} satisfies Prisma.StoreServiceSelect;

export async function getPublicContent(sections: PublicContentSection[]) {
  const include = new Set(sections);
  const result: Record<string, unknown> = {};

  // The Prisma adapter has a single active client per request. Keep independent
  // reads sequential rather than overlapping them with Promise.all().
  if (include.has('catalog')) {
    result.catalog = {
      categories: await getCategoryHierarchy({ limit: 100, order: 'asc' }),
      brands: await getBrands({ limit: 100, order: 'asc' }),
      useCaseTags: await getUseCaseTags({ limit: 100, order: 'asc' }),
    };
  }
  if (include.has('homepage')) {
    const banners = await prisma.homepageBanner.findMany({
      where: { isActive: true },
      select: {
        id: true, kind: true, titleAr: true, titleEn: true, subtitleAr: true, subtitleEn: true,
        imageUrl: true, destinationUrl: true, destinationLabelAr: true, destinationLabelEn: true,
      },
      orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }, { id: 'asc' }],
    });
    const featured = await getProducts({ featured: true, limit: 12, sort: 'featured', order: 'desc' });
    result.homepage = { banners, featuredProducts: featured.items };
  }
  if (include.has('offers')) {
    const now = new Date();
    result.offers = await prisma.offer.findMany({
      where: {
        isEnabled: true,
        startsAt: { lte: now },
        endsAt: { gt: now },
        product: { isActive: true, variantAxisName: null, category: { isActive: true }, brand: { isActive: true } },
      },
      select: {
        id: true, titleAr: true, titleEn: true, descriptionAr: true, descriptionEn: true,
        priceUsdCents: true, startsAt: true, endsAt: true,
        product: { select: { id: true, slug: true, sku: true, nameAr: true, nameEn: true, priceUsdCents: true } },
      },
      orderBy: [{ sortOrder: 'asc' }, { startsAt: 'asc' }, { id: 'asc' }],
      take: 100,
    }).then((offers) => offers.filter((offer) => offer.priceUsdCents < offer.product.priceUsdCents));
  }
  if (include.has('services')) {
    result.services = await prisma.storeService.findMany({
      where: { isActive: true },
      select: serviceSelect,
      orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
      take: 100,
    });
  }
  if (include.has('settings')) {
    result.settings = await prisma.siteSettings.findFirst({
      select: {
        storeNameAr: true, storeNameEn: true, storeDescriptionAr: true, storeDescriptionEn: true,
        usdToSypRate: true, phone: true, whatsapp: true, email: true, addressAr: true, addressEn: true,
        facebook: true, instagram: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  }
  return result;
}

export async function getPublicServiceBySlug(slug: string) {
  const normalizedSlug = normalizeIdentifier(slug);
  if (!normalizedSlug) return null;
  return prisma.storeService.findFirst({
    where: { slug: normalizedSlug, isActive: true },
    select: serviceSelect,
  });
}
