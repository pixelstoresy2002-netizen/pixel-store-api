import { randomUUID } from 'node:crypto';
import { getAdminAccess } from '@/lib/admin-auth';
import { adminApiAuthorizationStatus } from '@/lib/admin-api-authorization';
import { adminProductListInputFromSearchParams, adminProductPagination, normalizeAdminProductListInput } from '@/lib/admin-product-contract';
import { prisma } from '@/lib/prisma';
import { publicApiError, publicApiSuccess } from '@/lib/public-api-contract';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ kind: string }> };

export async function GET(request: Request, context: Context) {
  const requestId = randomUUID();
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'x-request-id': requestId } });
  const fail = (status: number, code: string, message: string) => json(publicApiError(requestId, { code, message }), status);
  try {
    const authorization = adminApiAuthorizationStatus((await getAdminAccess()).authorization);
    if (authorization) return fail(authorization, authorization === 401 ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_ACCESS_DENIED', authorization === 401 ? 'Admin authentication is required.' : 'Admin access is denied.');
    const { kind } = await context.params;
    if (!['categories', 'brands', 'use-case-tags'].includes(kind)) return fail(404, 'TAXONOMY_NOT_FOUND', 'Taxonomy kind was not found.');
    const query = normalizeAdminProductListInput(adminProductListInputFromSearchParams(new URL(request.url).searchParams));
    const result = await prisma.$transaction(async (tx) => {
      const active = query.active === undefined ? {} : { isActive: query.active };
      const search = query.q;
      if (kind === 'brands') {
        const where = { ...active, ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' as const } }, { slug: { contains: search, mode: 'insensitive' as const } }] } : {}) };
        const total = await tx.brand.count({ where });
        const pagination = adminProductPagination(total, query.page, query.limit);
        const items = await tx.brand.findMany({ where, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], skip: (pagination.page - 1) * pagination.limit, take: pagination.limit, select: { id: true, slug: true, name: true, isActive: true, sortOrder: true, createdAt: true, updatedAt: true, _count: { select: { products: true } } } });
        return { kind, items, pagination };
      }
      const where = { ...active, ...(search ? { OR: [{ nameAr: { contains: search, mode: 'insensitive' as const } }, { nameEn: { contains: search, mode: 'insensitive' as const } }, { slug: { contains: search, mode: 'insensitive' as const } }] } : {}) };
      if (kind === 'categories') {
        const total = await tx.category.count({ where });
        const pagination = adminProductPagination(total, query.page, query.limit);
        const items = await tx.category.findMany({ where, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], skip: (pagination.page - 1) * pagination.limit, take: pagination.limit, select: { id: true, slug: true, nameAr: true, nameEn: true, parentId: true, isActive: true, sortOrder: true, createdAt: true, updatedAt: true, _count: { select: { products: true, children: true } } } });
        return { kind, items, pagination };
      }
      const total = await tx.useCaseTag.count({ where });
      const pagination = adminProductPagination(total, query.page, query.limit);
      const items = await tx.useCaseTag.findMany({ where, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], skip: (pagination.page - 1) * pagination.limit, take: pagination.limit, select: { id: true, slug: true, nameAr: true, nameEn: true, isActive: true, sortOrder: true, createdAt: true, updatedAt: true, _count: { select: { products: true, categories: true } } } });
      return { kind, items, pagination };
    }, { isolationLevel: 'RepeatableRead' });
    return json(publicApiSuccess(requestId, result));
  } catch {
    return fail(503, 'ADMIN_TAXONOMY_UNAVAILABLE', 'Taxonomy data is temporarily unavailable.');
  }
}
