import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mapProduct } from './data/design-adapters.ts';
import { mapPublicProductDetail, mapPublicService, mapPublicOffer } from './data/public-content-contract.ts';
import { mapProductForAdmin } from './data/admin-product-contract.ts';
import { mapCustomerRequestForAdmin } from './data/admin-contract.ts';
import { openapiDocument } from './openapi.ts';
import { customerInterestFailure } from './customer-interest-core.ts';
import { adminProductCreateSchema, adminProductUpdateSchema, adminProductInitialGalleryConfigurationSchema } from './admin-product-contract.ts';
import { adminServiceCreateSchema } from './admin-service-contract.ts';

type Schema = { $ref?: string; type?: string | readonly string[]; properties?: Record<string, Schema>; required?: readonly string[]; items?: Schema; anyOf?: readonly Schema[]; enum?: readonly unknown[]; const?: unknown };
function matches(schema: Schema, value: unknown): boolean {
  if (schema.$ref) return matches((openapiDocument.components.schemas as Record<string, Schema>)[schema.$ref.split('/').at(-1)!], value);
  if (schema.anyOf) return schema.anyOf.some(s => matches(s, value));
  if (schema.const !== undefined && schema.const !== value) return false;
  if (schema.enum && !schema.enum.includes(value)) return false;
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;
  if (schema.type && !(Array.isArray(schema.type) ? schema.type : [schema.type]).some(t => t === type || (t === 'number' && type === 'integer'))) return false;
  if (schema.items && Array.isArray(value)) return value.every(item => matches(schema.items!, item));
  if (schema.properties && value && typeof value === 'object' && !Array.isArray(value)) {
    const object = value as Record<string, unknown>;
    if (schema.required?.some(key => !(key in object))) return false;
    if (Object.keys(object).some(key => !(key in schema.properties!))) return false;
    return Object.entries(object).every(([key, item]) => matches(schema.properties![key], item));
  }
  return true;
}
const schemas = openapiDocument.components.schemas as Record<string, Schema>;
const date = new Date('2026-01-01T00:00:00Z');
const product = { id: 'id', slug: 'product', sku: 'P', nameAr: 'منتج', nameEn: null, descriptionAr: 'وصف', descriptionEn: null, priceUsdCents: 500, stockStatus: 'IN_STOCK' as const, condition: 'NEW' as const, isBestSeller: false, isNewArrival: false, isFeatured: false, isActive: true, createdAt: date, updatedAt: date, extraSpecs: null, category: { slug: 'category', parent: null }, brand: { slug: 'brand' }, useCaseTags: [], laptopSpecs: null, images: [], variantAxisName: 'Size', variants: [{ id: 'v', value: 'Large', priceUsdCents: 600, stockStatus: 'ON_REQUEST' as const, sortOrder: 0, isActive: true, image: null }] };
const adminProduct = { ...product, category: { id: 'c', slug: 'category', nameAr: 'قسم', nameEn: 'Category' }, brand: { id: 'b', slug: 'brand', name: 'Brand' }, sortOrder: 0, images: [], variants: [] };

test('initial create schemas cover editable product fields and document service gallery', () => {
  const updateKeys = Object.keys(adminProductUpdateSchema.shape).filter((key) => !['id', 'expectedUpdatedAt'].includes(key));
  assert.deepEqual(updateKeys.filter((key) => !(key in adminProductCreateSchema.shape)), []);
  const documented = openapiDocument.components.schemas.AdminProductCreateInput.properties;
  assert.deepEqual(Object.keys(adminProductCreateSchema.shape).filter((key) => !(key in documented)), []);
  assert.ok('galleryConfiguration' in adminServiceCreateSchema.shape);
  assert.equal(adminProductInitialGalleryConfigurationSchema.safeParse({ items: [{ id: '550e8400-e29b-41d4-a716-446655440000' }] }).success, false);
});

test('LAP-115 handoff create examples satisfy the actual production validators', () => {
  const section = readFileSync('docs/ADMIN_CRUD_COVERAGE.md', 'utf8').split('## LAP-115:')[1];
  assert.ok(section);
  const examples = [...section.matchAll(/```json\s*([\s\S]*?)\s*```/gu)].map((match) => JSON.parse(match[1]));
  assert.equal(examples.length, 3);
  assert.equal(adminProductCreateSchema.safeParse(examples[0]).success, true);
  assert.equal(adminProductCreateSchema.safeParse(examples[1]).success, true);
  assert.equal(adminServiceCreateSchema.safeParse(examples[2]).success, true);
});

test('catalog and detail response schemas match real mapped variants and pagination', () => {
  const item = mapProduct(product);
  const detail = mapPublicProductDetail({ ...product, offers: [] });
  assert.ok(matches(schemas.CatalogData, { items: [item], pagination: { page: 1, limit: 24, total: 1, totalPages: 1 }, attributeFilters: [] }));
  assert.ok(matches(schemas.ProductDetail, detail));
  assert.equal(detail.variantSelection.items[0].requestable, true);
  assert.equal(detail.priceUsdCents, 600);
});

test('admin create and update use the mapped product DTO schema', () => {
  const item = mapProductForAdmin(adminProduct);
  assert.ok(matches(schemas.AdminProduct, item));
  for (const response of [openapiDocument.paths['/api/admin/products'].post.responses[201], openapiDocument.paths['/api/admin/products'].patch.responses[200]]) {
    assert.ok(matches(response.content['application/json'].schema, { requestId: 'id', data: { item } }));
  }
  const withSpecs = mapProductForAdmin({ ...adminProduct, laptopSpecs: { processor: 'CPU', memory: null, storage: '1 TB', display: null } });
  assert.ok(matches(schemas.AdminProduct, withSpecs));
  assert.equal(withSpecs.laptopSpecs?.storage, '1 TB');
});

test('admin attribute reference and product association DTOs match documented schemas', () => {
  const references = { items: [{ definitionId: 'definition', valueId: 'value', name: { ar: 'الاتصال', en: null }, value: { ar: 'لاسلكي', en: 'Wireless' } }], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } };
  assert.ok(matches(schemas.AdminAttributeReferences, references));
  const item = mapProductForAdmin({ ...adminProduct, attributes: [{ id: 'association', sortOrder: 0, createdAt: date, updatedAt: date, attributeDefinition: { id: 'definition', normalizedName: 'الاتصال', nameAr: 'الاتصال', nameEn: null }, attributeValue: { id: 'value', normalizedValue: 'لاسلكي', valueAr: 'لاسلكي', valueEn: 'Wireless' } }] });
  assert.ok(matches(schemas.AdminProduct, item));
  assert.equal(item.attributes[0].definitionId, references.items[0].definitionId);
  assert.equal(item.attributes[0].valueId, references.items[0].valueId);
});

test('Admin service response schema includes actual ordered gallery and nullable structured data', () => {
  const item = { id: 'service', slug: 'service', nameAr: 'خدمة', nameEn: 'Service', descriptionAr: 'وصف', descriptionEn: 'Description', shortDescriptionAr: null, shortDescriptionEn: null, highlights: null, workflowSteps: null, isActive: false, isFeatured: false, sortOrder: 0, createdAt: date.toISOString(), updatedAt: date.toISOString(), images: [{ id: 'image', url: 'https://example.test/image', altAr: null, altEn: null, sortOrder: 0 }] };
  assert.ok(matches(schemas.AdminService, item));
  assert.ok(matches(schemas.AdminServiceList, { items: [item], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } }));
});

test('historical request schemas retain null and stored variant snapshots and SYP strings', () => {
  const record = { id: 'r', customerName: 'Test', customerPhone: '0000000', note: null, adminNotes: null, productId: null, productNameArSnapshot: 'منتج', productNameEnSnapshot: 'Product', productSkuSnapshot: 'P', variantIdSnapshot: null, variantAxisNameSnapshot: null, variantValueSnapshot: null, usdPriceCentsSnapshot: 123, usdRateSnapshot: 12000, sypPriceSnapshot: 14760n, status: 'NEW' as const, createdAt: date, updatedAt: date };
  for (const input of [record, { ...record, variantIdSnapshot: 'v', variantAxisNameSnapshot: 'Size', variantValueSnapshot: 'Large' }]) {
    const item = mapCustomerRequestForAdmin(input);
    assert.ok(matches(schemas.AdminCustomerRequest, item));
    assert.equal(item.sypPriceSnapshot, '14760');
  }
});

test('inquiry success and variant errors match actual persistence result codes', () => {
  assert.ok(matches(schemas.InquirySuccess, { status: 'success', priceUsdCents: 600, variantId: 'v' }));
  assert.deepEqual(customerInterestFailure('variant-required'), { httpStatus: 400, code: 'VARIANT_SELECTION_REQUIRED' });
  assert.deepEqual(customerInterestFailure('variant-invalid'), { httpStatus: 400, code: 'INVALID_VARIANT_SELECTION' });
  assert.deepEqual(customerInterestFailure('variant-unavailable'), { httpStatus: 409, code: 'VARIANT_UNAVAILABLE' });
  assert.match(openapiDocument.paths['/api/customer-interest'].post.responses[400].description, /VARIANT_SELECTION_REQUIRED/);
  assert.match(openapiDocument.paths['/api/customer-interest'].post.responses[413].description, /REQUEST_TOO_LARGE/);
  assert.match(openapiDocument.paths['/api/customer-interest'].post.responses[429].description, /RATE_LIMITED/);
  assert.equal(openapiDocument.paths['/api/customer-interest'].post.responses[429].headers['Retry-After'].schema.const, 900);
});

test('public content service and offer DTOs satisfy their response schemas', () => {
  const service = mapPublicService({ id: 's', slug: 'service', nameAr: 'خدمة', nameEn: 'Service', shortDescriptionAr: null, shortDescriptionEn: null, descriptionAr: 'وصف', descriptionEn: 'Description', highlights: null, workflowSteps: [], isFeatured: true, images: [] });
  const offer = mapPublicOffer({ id: 'o', titleAr: 'عرض', titleEn: 'Offer', descriptionAr: null, descriptionEn: null, priceUsdCents: 100, startsAt: date, endsAt: date, product: { id: 'p', slug: 'product', sku: 'P', nameAr: 'منتج', nameEn: null, priceUsdCents: 200 } });
  assert.ok(matches(schemas.PublicService, service));
  assert.ok(matches(schemas.PublicOffer, offer));
  assert.ok(matches(schemas.PublicContent, { services: [service], offers: [offer], settings: null }));
});
