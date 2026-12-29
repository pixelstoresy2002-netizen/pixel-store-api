import assert from 'node:assert/strict';
import test from 'node:test';
import { openapiDocument, validateOpenApiDocument } from './openapi.ts';
import { createPostmanCollection } from './postman-collection.ts';

test('required protected deletion and inquiry detail operations exist in OpenAPI and Postman', () => {
  assert.equal(validateOpenApiDocument(openapiDocument), true);
  const expected = [
    ['delete', '/api/admin/products'], ['delete', '/api/admin/products/variants'], ['delete', '/api/admin/taxonomy/{kind}'],
    ['delete', '/api/admin/offers'], ['delete', '/api/admin/banners'], ['delete', '/api/admin/services'],
    ['delete', '/api/admin/media'], ['delete', '/api/admin/customer-requests'], ['get', '/api/admin/customer-requests/{id}'],
  ];
  const paths: Record<string, object> = openapiDocument.paths;
  const collection = createPostmanCollection();
  const requests = collection.item.flatMap((group) => group.item).map((item) => {
    const operation = item as { request: { method: string; url: { raw: string } } };
    return `${operation.request.method} ${operation.request.url.raw.replace('{{baseUrl}}', '').replace(/\{\{([^}]+)\}\}/gu, '{$1}')}`;
  });
  for (const [method, path] of expected) {
    assert.ok(path in paths && method in paths[path], `${method} ${path} missing from OpenAPI`);
    assert.ok(requests.includes(`${method.toUpperCase()} ${path}`), `${method} ${path} missing from Postman`);
    const operation = (paths[path] as Record<string, { security?: unknown[]; responses?: Record<string, unknown>; requestBody?: unknown }>)[method];
    assert.ok(operation.security?.length, `${method} ${path} must require Admin authentication`);
    for (const status of ['200', '400', '401', '403', '404', '503']) assert.ok(operation.responses?.[status], `${method} ${path} missing ${status}`);
    if (method === 'delete') { assert.ok(operation.requestBody); assert.ok(operation.responses?.['409']); }
  }
  const schemas = openapiDocument.components.schemas;
  assert.deepEqual(schemas.AdminDeleteInput.required, ['id', 'expectedUpdatedAt']);
  assert.deepEqual(schemas.AdminVariantDeleteInput.required, ['id', 'productId', 'expectedUpdatedAt']);
  assert.match(openapiDocument.paths['/api/admin/products'].delete.description, /inquiry snapshots/u);
  assert.match(openapiDocument.paths['/api/admin/taxonomy/{kind}'].delete.description, /products or children/u);
  assert.match(openapiDocument.paths['/api/admin/media'].delete.description, /DELETE_PENDING/u);
  assert.match(openapiDocument.paths['/api/admin/products/variants'].delete.description, /historical inquiries/u);
  const mediaStatus = openapiDocument.components.schemas.AdminMediaRecord.properties.status as { enum: string[] };
  assert.deepEqual(mediaStatus.enum, ['PENDING', 'READY', 'DELETE_PENDING']);
});
