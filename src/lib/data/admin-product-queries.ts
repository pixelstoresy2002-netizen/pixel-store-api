import 'server-only';

import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';

import {
  adminProductPagination,
  normalizeAdminProductListInput,
  type AdminProductListInput,
} from '../admin-product-contract';
import { mapProductForAdmin, type AdminProductDTO } from './admin-product-contract';

export const adminProductSelect = {
  id: true,
  sku: true,
  slug: true,
  nameAr: true,
  nameEn: true,
  descriptionAr: true,
  descriptionEn: true,
  condition: true,
  isActive: true,
  stockStatus: true,
  priceUsdCents: true,
  variantAxisName: true,
  isBestSeller: true,
  isNewArrival: true,
  isFeatured: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { id: true, slug: true, nameAr: true, nameEn: true } },
  brand: { select: { id: true, slug: true, name: true } },
  laptopSpecs: { select: { processor: true, memory: true, storage: true, display: true } },
  images: {
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    take: 5,
    select: { id: true, url: true, altAr: true, altEn: true, sortOrder: true },
  },
  variants: {
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      value: true,
      priceUsdCents: true,
      stockStatus: true,
      imageId: true,
      sortOrder: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      image: { select: { id: true, url: true } },
    },
  },
  useCaseTags: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], select: { id: true, slug: true, nameAr: true, nameEn: true } },
  attributes: {
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      sortOrder: true,
      createdAt: true,
      updatedAt: true,
      attributeDefinition: { select: { id: true, normalizedName: true, nameAr: true, nameEn: true } },
      attributeValue: { select: { id: true, normalizedValue: true, valueAr: true, valueEn: true } },
    },
  },
} satisfies Prisma.ProductSelect;

function adminProductWhere(
  query: ReturnType<typeof normalizeAdminProductListInput>,
): Prisma.ProductWhereInput {
  return {
    ...(query.q ? {
      OR: [
        { sku: { contains: query.q, mode: 'insensitive' } },
        { nameAr: { contains: query.q, mode: 'insensitive' } },
        { nameEn: { contains: query.q, mode: 'insensitive' } },
      ],
    } : {}),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.brandId ? { brandId: query.brandId } : {}),
    ...(query.condition ? { condition: query.condition } : {}),
    ...(query.active !== undefined ? { isActive: query.active } : {}),
  };
}

function adminProductOrderBy(
  query: ReturnType<typeof normalizeAdminProductListInput>,
): Prisma.ProductOrderByWithRelationInput[] {
  const direction = query.order;
  switch (query.sort) {
    case 'createdAt': return [{ createdAt: direction }, { id: 'asc' }];
    case 'priceUsd': return [{ priceUsdCents: direction }, { id: 'asc' }];
    case 'name': return [{ nameEn: direction }, { id: 'asc' }];
    case 'sku': return [{ sku: direction }, { id: 'asc' }];
    default: return [{ updatedAt: direction }, { id: 'asc' }];
  }
}

export async function getAdminProducts(input: AdminProductListInput = {}): Promise<{
  items: AdminProductDTO[];
  pagination: ReturnType<typeof adminProductPagination>;
}> {
  const query = normalizeAdminProductListInput(input);
  const where = adminProductWhere(query);
  const total = await prisma.product.count({ where });
  const pagination = adminProductPagination(total, query.page, query.limit);
  const items = await prisma.product.findMany({
    where,
    select: adminProductSelect,
    orderBy: adminProductOrderBy(query),
    skip: (pagination.page - 1) * pagination.limit,
    take: pagination.limit,
  });
  return { items: items.map(mapProductForAdmin), pagination };
}

export async function getAdminProductReferences() {
  const [categories, brands] = await Promise.all([
    prisma.category.findMany({
      where: { isActive: true },
      select: { id: true, parentId: true, slug: true, nameAr: true, nameEn: true, isActive: true, sortOrder: true },
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
    }),
    prisma.brand.findMany({
      where: { isActive: true },
      select: { id: true, slug: true, name: true, isActive: true, sortOrder: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    }),
  ]);
  return { categories, brands };
}
