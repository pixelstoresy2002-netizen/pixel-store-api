import assert from 'node:assert/strict';
import test from 'node:test';
import { openapiDocument } from './openapi.ts';
import { createPostmanCollection } from './postman-collection.ts';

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
