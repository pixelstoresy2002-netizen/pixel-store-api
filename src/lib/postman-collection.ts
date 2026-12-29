import { openapiDocument } from './openapi.ts';

/** Deterministically derive the collection's operations from the served contract. */
export function createPostmanCollection() {
  const groups = new Map<string, Array<object>>();
  for (const [path, methods] of Object.entries(openapiDocument.paths)) {
    for (const [method, value] of Object.entries(methods)) {
      const operation = value as { summary: string; tags?: readonly string[]; description?: string; parameters?: readonly { name: string; in: string; required?: boolean; description?: string }[]; requestBody?: { content: Record<string, { schema: { $ref?: string } }> } };
      const group = operation.tags?.[0] ?? 'API';
      const items = groups.get(group) ?? [];
      const resolvedPath = path.replace(/\{([^}]+)\}/g, '{{$1}}');
      const schemaRef = operation.requestBody?.content['application/json']?.schema.$ref;
      const multipart = Boolean(operation.requestBody?.content['multipart/form-data']);
      const schemaName = schemaRef?.split('/').at(-1);
      const schemas: Record<string, unknown> = openapiDocument.components.schemas;
      const schema = schemaName ? schemas[schemaName] : undefined;
      const example = schema && typeof schema === 'object' && 'example' in schema ? schema.example : undefined;
      items.push({
        name: operation.summary,
        request: {
          method: method.toUpperCase(),
          header: [...(schemaRef ? [{ key: 'Content-Type', value: 'application/json' }] : []), ...(operation.parameters ?? []).filter(parameter => parameter.in === 'header').map(parameter => ({ key: parameter.name, value: '', disabled: !parameter.required, description: parameter.description ?? '' }))],
          url: { raw: `{{baseUrl}}${resolvedPath}`, host: ['{{baseUrl}}'], path: resolvedPath.slice(1).split('/'), query: (operation.parameters ?? []).filter(parameter => parameter.in === 'query').map(parameter => ({ key: parameter.name, value: '', disabled: !parameter.required, description: parameter.description ?? '' })) },
          description: [operation.description, group === 'Admin' ? 'Requires an allowlisted Better Auth cookie session; browser mutations require an allowed Admin origin.' : undefined, schemaRef && !example ? 'Supply the required fields shown in OpenAPI before sending.' : undefined].filter(Boolean).join('\n'),
          ...(schemaRef && example ? { body: { mode: 'raw', raw: JSON.stringify(example, null, 2), options: { raw: { language: 'json' } } } } : multipart ? { body: { mode: 'formdata', formdata: [{ key: 'file', type: 'file', src: [] }] } } : {}),
        },
        response: [],
      });
      groups.set(group, items);
    }
  }
  return {
    info: { name: 'Pixel Store API', description: 'Generated from the OpenAPI document. Replace placeholder variables before use. Admin uses Better Auth cookies, not bearer tokens.', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    variable: [{ key: 'baseUrl', value: 'https://api.pixelstoreonline.com' }, { key: 'slug', value: 'replace-with-public-slug' }, { key: 'id', value: '11111111-1111-4111-8111-111111111111' }, { key: 'path', value: 'get-session' }, { key: 'kind', value: 'categories' }],
    item: [...groups].map(([name, item]) => ({ name, item })),
  };
}
