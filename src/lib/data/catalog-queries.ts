import 'server-only';

import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';

import {
  normalizeIdentifier,
  normalizeListQuery,
  normalizeProductListQuery,
  type ListQueryInput,
  type ProductListQueryInput,
} from './query-inputs';
import { resolvePublicVariantFamily } from '../product-variants';

const productInclude = {
  category: { include: { parent: true } },
  brand: true,
  useCaseTags: { orderBy: { sortOrder: 'asc' }, take: 20 },
  laptopSpecs: true,
  variants: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: { image: { select: { url: true } } } },
  images: { orderBy: { sortOrder: 'asc' }, take: 5 },
  attributes: {
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    include: { attributeDefinition: true, attributeValue: true },
  },
} satisfies Prisma.ProductInclude;

function productWhere(
  query: ReturnType<typeof normalizeProductListQuery>,
  now: Date,
): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = {
    isActive: true,
    category: { isActive: true },
    brand: { isActive: true },
  };

  if (query.q) {
    where.OR = [
      { nameAr: { contains: query.q, mode: 'insensitive' } },
      { nameEn: { contains: query.q, mode: 'insensitive' } },
      { sku: { contains: query.q, mode: 'insensitive' } },
      { brand: { name: { contains: query.q, mode: 'insensitive' } } },
    ];
  }
  if (query.subcategorySlug) where.category = { isActive: true, slug: query.subcategorySlug };
  else if (query.categorySlug) {
    where.category = {
      isActive: true,
      OR: [{ slug: query.categorySlug }, { parent: { is: { slug: query.categorySlug } } }],
    };
  }
  if (query.brandSlug) where.brand = { isActive: true, slug: query.brandSlug };
  else if (query.brandSlugs.length > 0) where.brand = { isActive: true, slug: { in: query.brandSlugs } };
  if (query.useCaseSlug) where.useCaseTags = { some: { slug: query.useCaseSlug } };
  if (query.condition) where.condition = query.condition;
  else if (query.conditions.length > 0) where.condition = { in: query.conditions };
  if (query.onlyOffers) {
    where.offers = {
      some: { isEnabled: true, startsAt: { lte: now }, endsAt: { gt: now } },
    };
  }
  if (query.bestSeller !== undefined) where.isBestSeller = query.bestSeller;
  if (query.newArrival !== undefined) where.isNewArrival = query.newArrival;
  if (query.featured !== undefined) where.isFeatured = query.featured;
  if (query.attributeFilters.length > 0) {
    where.AND = query.attributeFilters.map((filter) => ({
      attributes: {
        some: {
          attributeDefinitionId: filter.definitionId,
          attributeValueId: { in: filter.valueIds },
        },
      },
    }));
  }

  return where;
}

export async function getProducts(input: ProductListQueryInput = {}) {
  const query = normalizeProductListQuery(input);
  const now = new Date();
  const where = productWhere(query, now);
  // All stages and filter metadata observe one consistent PostgreSQL snapshot.
  return prisma.$transaction(async (tx) => {
  const candidates = await tx.product.findMany({
    where,
    select: {
      id: true,
      sku: true,
      nameAr: true,
      nameEn: true,
      priceUsdCents: true,
      stockStatus: true,
      variantAxisName: true,
      isFeatured: true,
      sortOrder: true,
      createdAt: true,
      updatedAt: true,
      variants: { select: { id: true, value: true, priceUsdCents: true, stockStatus: true, isActive: true, sortOrder: true } },
      ...(query.onlyOffers ? { offers: { where: { isEnabled: true, startsAt: { lte: now }, endsAt: { gt: now } }, orderBy: { priceUsdCents: 'asc' as const }, take: 1, select: { priceUsdCents: true } } } : {}),
    },
    orderBy: { id: 'asc' },
    take: 10_001,
  });
  if (candidates.length > 10_000) throw new Error('Catalog family scan limit exceeded.');
  const families = candidates.map((product) => ({ product, family: resolvePublicVariantFamily(product.variantAxisName, product.variants.map((variant) => ({ ...variant, imageUrl: null }))) })).filter(({ product, family }) => {
    const price = family.enabled ? family.representative.priceUsdCents : product.priceUsdCents;
    const availability = family.enabled ? family.representative.stockStatus : product.stockStatus;
    const validOffer = !query.onlyOffers || (!family.enabled && product.offers?.some((offer) => offer.priceUsdCents < product.priceUsdCents));
    return validOffer && (!query.availability || availability === query.availability) && (query.availabilities.length === 0 || query.availabilities.includes(availability)) && (query.minPriceUsdCents === undefined || (price !== null && price >= query.minPriceUsdCents)) && (query.maxPriceUsdCents === undefined || (price !== null && price <= query.maxPriceUsdCents));
  });
  families.sort((a, b) => {
    if (query.sort === 'featured') {
      const featured = Number(a.product.isFeatured) - Number(b.product.isFeatured);
      if (featured !== 0) return featured * (query.order === 'asc' ? 1 : -1);
      return a.product.sortOrder - b.product.sortOrder || a.product.id.localeCompare(b.product.id);
    }
    const ap = a.family.enabled ? a.family.representative.priceUsdCents : a.product.priceUsdCents;
    const bp = b.family.enabled ? b.family.representative.priceUsdCents : b.product.priceUsdCents;
    const value = query.sort === 'priceUsd' ? (ap ?? Number.MAX_SAFE_INTEGER) - (bp ?? Number.MAX_SAFE_INTEGER)
      : query.sort === 'name' ? (a.product.nameEn ?? a.product.nameAr).localeCompare(b.product.nameEn ?? b.product.nameAr)
        : query.sort === 'sku' ? a.product.sku.localeCompare(b.product.sku)
          : query.sort === 'createdAt' ? a.product.createdAt.getTime() - b.product.createdAt.getTime()
            : a.product.updatedAt.getTime() - b.product.updatedAt.getTime();
    return value === 0 ? a.product.id.localeCompare(b.product.id) : value * (query.order === 'asc' ? 1 : -1);
  });
  const total = families.length;
  const pageIds = families.slice(query.skip, query.skip + query.limit).map(({ product }) => product.id);
  const detailed = await tx.product.findMany({
    where: { id: { in: pageIds } },
    include: productInclude,
  });
  const byId = new Map(detailed.map((product) => [product.id, product]));
  const items = pageIds.flatMap((id) => {
    const product = byId.get(id);
    return product ? [product] : [];
  });
  const filterProductWhere = query.onlyOffers ? { AND: [where, { id: { in: families.map(({ product }) => product.id) } }] } : where;
  const attributeFilters = await tx.attributeDefinition.findMany({
    where: { productAttributes: { some: { product: filterProductWhere } } },
    select: {
      id: true,
      nameAr: true,
      nameEn: true,
      values: {
        where: { productAttributes: { some: { product: filterProductWhere } } },
        select: { id: true, valueAr: true, valueEn: true },
        orderBy: [{ valueAr: 'asc' }, { id: 'asc' }],
        take: 100,
      },
    },
    orderBy: [{ nameAr: 'asc' }, { id: 'asc' }],
    take: 40,
  });

  return { items, total, page: query.page, limit: query.limit, totalPages: Math.ceil(total / query.limit), attributeFilters };
  }, { isolationLevel: 'RepeatableRead' });
}

export async function getProductDetailBySlug(slug: string) {
  const normalizedSlug = normalizeIdentifier(slug);
  if (!normalizedSlug) return null;

  const now = new Date();
  return prisma.product.findFirst({
    where: {
      slug: normalizedSlug,
      isActive: true,
      category: { isActive: true },
      brand: { isActive: true },
    },
    include: {
      ...productInclude,
      offers: {
        where: {
          isEnabled: true,
          startsAt: { lte: now },
          endsAt: { gt: now },
        },
        orderBy: [{ priceUsdCents: 'asc' }, { startsAt: 'desc' }],
        take: 1,
      },
    },
  });
}

export async function getCategoryHierarchy(input: ListQueryInput = {}) {
  const query = normalizeListQuery({ ...input, limit: Math.min(input.limit ?? 100, 100) });
  return prisma.category.findMany({
    where: {
      isActive: true,
      ...(query.q
        ? { OR: [{ nameAr: { contains: query.q, mode: 'insensitive' } }, { nameEn: { contains: query.q, mode: 'insensitive' } }] }
        : {}),
    },
    include: {
      parent: true,
      children: { where: { isActive: true }, orderBy: { sortOrder: 'asc' }, take: 100 },
      useCaseTags: { where: { isActive: true }, orderBy: { sortOrder: 'asc' }, take: 20 },
      _count: { select: { products: { where: { isActive: true } } } },
    },
    orderBy: [{ sortOrder: query.order }, { slug: 'asc' }],
    skip: query.skip,
    take: query.limit,
  });
}

export async function getBrands(input: ListQueryInput = {}) {
  const query = normalizeListQuery(input);
  return prisma.brand.findMany({
    where: {
      isActive: true,
      ...(query.q ? { OR: [{ name: { contains: query.q, mode: 'insensitive' } }, { slug: { contains: query.q, mode: 'insensitive' } }] } : {}),
    },
    orderBy: [{ sortOrder: query.order }, { slug: 'asc' }],
    skip: query.skip,
    take: query.limit,
  });
}

export async function getUseCaseTags(input: ListQueryInput = {}) {
  const query = normalizeListQuery(input);
  return prisma.useCaseTag.findMany({
    where: {
      isActive: true,
      ...(query.q ? { OR: [{ nameAr: { contains: query.q, mode: 'insensitive' } }, { nameEn: { contains: query.q, mode: 'insensitive' } }] } : {}),
    },
    include: { categories: { where: { isActive: true }, select: { slug: true }, take: 100 } },
    orderBy: [{ sortOrder: query.order }, { slug: 'asc' }],
    skip: query.skip,
    take: query.limit,
  });
}
