import 'server-only';

import { prisma } from '@/lib/prisma';
import { adminProductPagination, normalizeAdminProductListInput } from '../admin-product-contract';
import { attributeText } from '../product-attributes';

/** Complete, paginated list of selectable canonical definition/value pairs. */
export async function getAdminAttributeReferences(page: number, limit: number) {
  const query = normalizeAdminProductListInput({ page, limit });
  const total = await prisma.attributeValue.count();
  const pagination = adminProductPagination(total, query.page, query.limit);
  const values = await prisma.attributeValue.findMany({
    select: { id: true, valueAr: true, valueEn: true, attributeDefinition: { select: { id: true, nameAr: true, nameEn: true } } },
    orderBy: [{ attributeDefinitionId: 'asc' }, { id: 'asc' }],
    skip: (pagination.page - 1) * pagination.limit,
    take: pagination.limit,
  });
  return { items: values.map((value) => ({
    definitionId: value.attributeDefinition.id, valueId: value.id,
    name: attributeText(value.attributeDefinition.nameAr, value.attributeDefinition.nameEn),
    value: attributeText(value.valueAr, value.valueEn),
  })), pagination };
}
