export const dynamic = 'force-static';

/**
 * Swagger UI is deliberately read-only: no operation can be executed from the
 * production documentation page, including authentication and Admin mutations.
 */
export function GET() {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pixel Store API documentation</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.30.1/swagger-ui.css">
<style>body{margin:0;background:#fafafa}.topbar{display:none}.downloads{padding:1rem 2rem;display:flex;flex-wrap:wrap;gap:1rem}.downloads a{color:#174e85;font:600 14px sans-serif}</style></head>
<body><nav class="downloads" aria-label="API downloads"><a href="/openapi.json" download="pixel-store-openapi.json">Download OpenAPI JSON</a><a href="/postman-collection.json" download="pixel-store.postman_collection.json">Download Postman Collection</a></nav><div id="swagger-ui"></div>
<script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.30.1/swagger-ui-bundle.js"></script>
<script>window.ui=SwaggerUIBundle({url:'/openapi.json',dom_id:'#swagger-ui',deepLinking:true,displayRequestDuration:true,validatorUrl:null,persistAuthorization:false,supportedSubmitMethods:[]});</script>
</body></html>`;
  return new Response(html, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https:; connect-src 'self'" },
  });
}
