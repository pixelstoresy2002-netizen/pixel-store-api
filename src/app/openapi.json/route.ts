import { openapiDocument, validateOpenApiDocument } from '@/lib/openapi';

export const dynamic = 'force-static';

export function GET() {
  if (!validateOpenApiDocument(openapiDocument)) {
    return Response.json({ error: 'OpenAPI document is unavailable.' }, { status: 500 });
  }
  return Response.json(openapiDocument, {
    headers: { 'content-type': 'application/vnd.oai.openapi+json;version=3.1' },
  });
}
