import assert from 'node:assert/strict';
import test from 'node:test';
import { openapiDocument } from './openapi.ts';
import { createPostmanCollection } from './postman-collection.ts';
import { adminProductCreateSchema, adminProductUpdateSchema } from './admin-product-contract.ts';

test('Postman collection covers every documented operation without credentials', () => {
  const collection = createPostmanCollection();
  assert.match(collection.info.schema, /collection\/v2\.1\.0\/collection\.json$/);
  const requests = collection.item.flatMap(group => group.item) as Array<{ request: { method: string; url: { raw: string } } }>;
  const actual = requests.map(({ request }) => `${request.method} ${request.url.raw.replace('{{baseUrl}}', '').replace(/\{\{(\w+)\}\}/g, '{$1}')}`).sort();
  const expected = Object.entries(openapiDocument.paths).flatMap(([path, methods]) => Object.keys(methods).map(method => `${method.toUpperCase()} ${path}`)).sort();
  assert.deepEqual(actual, expected);
  assert.equal(collection.variable.find(variable => variable.key === 'baseUrl')?.value, 'https://api.pixelstoreonline.com');
  assert.doesNotMatch(JSON.stringify(collection), /session_token=|postgres(?:ql)?:\/\//i);
});

test('Postman collection represents documented query filters and JSON examples', () => {
  const collection = createPostmanCollection();
  const requests = collection.item.flatMap(group => group.item) as Array<{ request: { method: string; url: { raw: string; query: Array<{ key: string; disabled: boolean }> }; body?: { raw?: string; mode?: string; formdata?: Array<{ key: string; type: string }> } } }>;
  const catalog = requests.find(({ request }) => request.url.raw === '{{baseUrl}}/api/catalog');
  const documented = openapiDocument.paths['/api/catalog'].get.parameters.filter(parameter => parameter.in === 'query').map(parameter => parameter.name);
  assert.deepEqual(catalog?.request.url.query.map(query => query.key), documented);
  assert.ok(catalog?.request.url.query.every(query => query.disabled));
  const attributes = requests.find(({ request }) => request.method === 'GET' && request.url.raw === '{{baseUrl}}/api/admin/attributes');
  assert.deepEqual(attributes?.request.url.query.map(query => query.key), ['page', 'limit']);
  for (const request of requests.filter(({ request }) => request.body?.raw)) assert.doesNotThrow(() => JSON.parse(request.request.body!.raw!));
  const media = requests.find(({ request }) => request.method === 'POST' && request.url.raw === '{{baseUrl}}/api/admin/media');
  assert.equal(media?.request.body?.mode, 'formdata');
  assert.deepEqual(media?.request.body?.formdata?.map(({ key, type }) => ({ key, type })), [{ key: 'file', type: 'file' }]);
});

test('Postman create description and OpenAPI expose the atomic hidden-variant contract', () => {
  const schema = openapiDocument.components.schemas.AdminProductCreateInput;
  assert.equal(schema.properties.variantConfiguration.$ref, '#/components/schemas/AdminProductInitialVariantConfiguration');
  const initial = openapiDocument.components.schemas.AdminProductInitialVariantConfiguration;
  assert.equal(initial.properties.enabled.const, true);
  assert.equal(initial.properties.variants.items.additionalProperties, false);
  assert.equal('id' in initial.properties.variants.items.properties, false);
  assert.equal('imageId' in initial.properties.variants.items.properties, false);
  const collection = createPostmanCollection();
  const requests = collection.item.flatMap(group => group.item) as Array<{ request: { method: string; url: { raw: string }; description: string; body?: { raw: string } } }>;
  const create = requests.find(({ request }) => request.method === 'POST' && request.url.raw === '{{baseUrl}}/api/admin/products');
  assert.match(create?.request.description ?? '', /atomically with an inactive product/);
  assert.ok(create?.request.body);
  assert.ok(adminProductCreateSchema.parse(JSON.parse(create.request.body.raw)).variantConfiguration);
  const update = requests.find(({ request }) => request.method === 'PATCH' && request.url.raw === '{{baseUrl}}/api/admin/products');
  assert.ok(update?.request.body);
  assert.ok(adminProductUpdateSchema.parse(JSON.parse(update.request.body.raw)).variantConfiguration);
});

test('inquiry documentation and generated Postman describe the optional source guard consistently', () => {
  const description = openapiDocument.paths['/api/customer-interest'].post.description;
  assert.match(description, /disabled by default/u);
  const requests = createPostmanCollection().item.flatMap(group => group.item) as Array<{ request: { method: string; url: { raw: string }; description: string } }>;
  const inquiry = requests.find(({ request }) => request.method === 'POST' && request.url.raw === '{{baseUrl}}/api/customer-interest');
  assert.ok(inquiry); assert.match(inquiry.request.description, /disabled by default/u);
});
