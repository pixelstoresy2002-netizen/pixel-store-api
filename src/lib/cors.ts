const allowedMethods = 'GET, POST, PATCH, DELETE, OPTIONS';
const allowedHeaders = 'Content-Type, Authorization, Idempotency-Key';

type Environment = Record<string, string | undefined>;

function normalizedOrigin(value: string | null | undefined) {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return null;
    if (url.pathname !== '/' || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Parses only explicit http(s) origins; paths, wildcards, and malformed entries fail closed. */
function configuredOrigins(variable: 'CORS_ALLOWED_ORIGINS' | 'ADMIN_ALLOWED_ORIGINS', environment: Environment) {
  return new Set(
    (environment[variable] ?? '')
      .split(',')
      .map((origin) => normalizedOrigin(origin))
      .filter((origin): origin is string => origin !== null),
  );
}

export function allowedOrigins(environment: Environment = process.env) {
  return configuredOrigins('CORS_ALLOWED_ORIGINS', environment);
}

/** A separate, narrower allowlist for cookie-authenticated Admin mutations. */
export function allowedAdminOrigins(environment: Environment = process.env) {
  return configuredOrigins('ADMIN_ALLOWED_ORIGINS', environment);
}

export function isAllowedOrigin(origin: string | null, environment: Environment = process.env) {
  const normalized = normalizedOrigin(origin);
  return normalized !== null && allowedOrigins(environment).has(normalized);
}

export function isAllowedAdminOrigin(origin: string | null, environment: Environment = process.env) {
  const normalized = normalizedOrigin(origin);
  return normalized !== null && allowedAdminOrigins(environment).has(normalized);
}

function appendVary(headers: Headers, value: string) {
  const existing = headers.get('Vary');
  const values = new Set((existing ?? '').split(',').map((item) => item.trim()).filter(Boolean));
  values.add(value);
  headers.set('Vary', [...values].join(', '));
}

/** Adds credentialed CORS headers only for a configured, exact browser origin. */
export function applyCors(request: Request, response: Response, environment: Environment = process.env) {
  const origin = request.headers.get('origin');
  if (!origin) return response;

  appendVary(response.headers, 'Origin');
  if (!isAllowedOrigin(origin, environment)) return response;

  response.headers.set('Access-Control-Allow-Origin', origin);
  response.headers.set('Access-Control-Allow-Credentials', 'true');
  response.headers.set('Access-Control-Allow-Methods', allowedMethods);
  response.headers.set('Access-Control-Allow-Headers', allowedHeaders);
  response.headers.set('Access-Control-Expose-Headers', 'X-Request-Id, Retry-After');
  response.headers.set('Access-Control-Max-Age', '600');
  return response;
}

export function preflightResponse(request: Request, environment: Environment = process.env) {
  if (!isAllowedOrigin(request.headers.get('origin'), environment)) {
    const response = new Response(null, { status: 403 });
    appendVary(response.headers, 'Origin');
    return response;
  }
  return applyCors(request, new Response(null, { status: 204 }), environment);
}
