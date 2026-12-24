import { responseSchemas, responseRef, responseObject } from './openapi-responses.ts';

const jsonResponse = (description: string, data: object) => ({
  description,
  content: {
    'application/json': {
      schema: responseObject({ requestId: { type: 'string', format: 'uuid' }, data }),
    },
  },
});

const errorResponse = (description: string) => ({
  description,
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/ErrorEnvelope' },
    },
  },
});

const identifier = { type: 'string', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$', maxLength: 120 };
const requestIdHeader = { 'x-request-id': { schema: { type: 'string', format: 'uuid' }, description: 'Server-generated request correlation ID.' } };

/** Kept as a local data object so the docs route and machine endpoint always agree. */
export const openapiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Pixel Store API',
    version: '1.0.0',
    description: 'Public catalog and store-content API plus protected Better Auth Admin operations. All JSON errors use `{ requestId, error: { code, message } }`.',
  },
  servers: [
    { url: 'https://api.pixelstoreonline.com', description: 'Production' },
    { url: 'http://localhost:3000', description: 'Local API (configure the port to match the local API process)' },
  ],
  tags: [
    { name: 'Public', description: 'Unauthenticated storefront reads and customer interest submission.' },
    { name: 'Admin', description: 'Allowlisted Better Auth Admin session required. Documentation is read-only.' },
    { name: 'Authentication', description: 'Better Auth provider integration.' },
  ],
  paths: {
    '/api/health': {
      get: { tags: ['Public'], summary: 'Liveness check', responses: { 200: { description: 'API process is live.', content: { 'application/json': { schema: { type: 'object', required: ['status'], properties: { status: { const: 'ok' } } } } } } } },
    },
    '/api/catalog': {
      get: {
        tags: ['Public'], summary: 'List visible catalog products',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string', maxLength: 120 } },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 10000, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 24 } },
          { name: 'category', in: 'query', schema: identifier }, { name: 'subcategory', in: 'query', schema: identifier },
          { name: 'brand', in: 'query', style: 'form', explode: true, schema: { type: 'array', items: identifier } },
          { name: 'useCase', in: 'query', schema: identifier },
          { name: 'condition', in: 'query', style: 'form', explode: true, schema: { type: 'array', items: { type: 'string', enum: ['NEW', 'USED'] } } },
          { name: 'availability', in: 'query', style: 'form', explode: true, schema: { type: 'array', items: { type: 'string', enum: ['IN_STOCK', 'OUT_OF_STOCK', 'ON_REQUEST'] } } },
          { name: 'minPriceUsd', in: 'query', description: 'Non-negative USD decimal with at most two fractional digits.', schema: { type: 'string', pattern: '^\\d+(?:\\.\\d{1,2})?$' } },
          { name: 'maxPriceUsd', in: 'query', description: 'Non-negative USD decimal with at most two fractional digits.', schema: { type: 'string', pattern: '^\\d+(?:\\.\\d{1,2})?$' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['price-asc', 'price-desc', 'newest'] } },
          { name: 'bestSeller', in: 'query', schema: { const: '1' } }, { name: 'newArrival', in: 'query', schema: { const: '1' } }, { name: 'onlyOffers', in: 'query', schema: { const: '1' } },
          { name: 'attribute', in: 'query', description: 'Repeat `attribute={attributeDefinitionId}:{attributeValueId}`. Multiple values for one definition are ORed; different definitions are ANDed. Maximum 20 pairs across 10 definitions.', style: 'form', explode: true, schema: { type: 'array', maxItems: 20, items: { type: 'string', pattern: '^[0-9a-fA-F-]+:[0-9a-fA-F-]+$' } } },
        ],
        responses: { 200: jsonResponse('Visible products, pagination, and bounded attribute filter metadata.', responseRef('CatalogData')), 503: errorResponse('CATALOG_UNAVAILABLE.') },
      },
    },
    '/api/products/{slug}': {
      get: {
        tags: ['Public'], summary: 'Get a visible product by canonical public slug',
        parameters: [{ name: 'slug', in: 'path', required: true, schema: identifier }],
        responses: { 200: jsonResponse('Product detail with authoritative USD-cent pricing and, when active, the effective offer.', responseObject({ item: responseRef('ProductDetail') })), 404: errorResponse('PRODUCT_NOT_FOUND.'), 503: errorResponse('PRODUCT_UNAVAILABLE.') },
      },
    },
    '/api/content': {
      get: {
        tags: ['Public'], summary: 'Read public reference, homepage, offer, service, and store content',
        parameters: [{ name: 'section', in: 'query', description: 'Repeat to request only selected sections; omitted returns all.', style: 'form', explode: true, schema: { type: 'array', items: { type: 'string', enum: ['catalog', 'homepage', 'offers', 'services', 'settings'] } } }],
        responses: { 200: jsonResponse('Only active/visible public content. Settings contain the authoritative integer USD/SYP rate and approved contact information.', responseRef('PublicContent')), 503: errorResponse('PUBLIC_CONTENT_UNAVAILABLE.') },
      },
    },
    '/api/services/{slug}': {
      get: {
        tags: ['Public'], summary: 'Get an active service by slug',
        parameters: [{ name: 'slug', in: 'path', required: true, schema: identifier }],
        responses: { 200: jsonResponse('Service detail and up to five ordered public images.', responseObject({ item: responseRef('PublicService') })), 404: errorResponse('SERVICE_NOT_FOUND.'), 503: errorResponse('SERVICE_UNAVAILABLE.') },
      },
    },
    '/api/customer-interest': {
      post: {
        tags: ['Public'], summary: 'Submit customer interest for a product', description: 'Simple products must be requestable. Variant families require an active, requestable variant. The server snapshots the selected variant price or the lowest currently active discounted simple-product offer; client-supplied prices are ignored.',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CustomerInterestInput' } } } },
        responses: { 201: { description: 'Interest request accepted; priceUsdCents is server-authoritative.', content: { 'application/json': { schema: { type: 'object', required: ['requestId', 'data'], properties: { requestId: { type: 'string', format: 'uuid' }, data: { type: 'object', required: ['status', 'priceUsdCents'], properties: { status: { const: 'success' }, priceUsdCents: { type: 'integer' }, variantId: { type: 'string', format: 'uuid' } } } } } } } }, 400: errorResponse('INVALID_JSON, VALIDATION_ERROR, VARIANT_SELECTION_REQUIRED, or INVALID_VARIANT_SELECTION.'), 404: errorResponse('PRODUCT_UNAVAILABLE.'), 409: errorResponse('DUPLICATE_REQUEST or VARIANT_UNAVAILABLE.'), 503: errorResponse('REQUEST_UNAVAILABLE.') },
      },
    },
    '/api/auth/{path}': {
      get: { tags: ['Authentication'], summary: 'Better Auth GET handler', description: 'The get-session subpath returns BetterAuthSessionResponse (null when signed out). Other subpaths return provider-defined responses.', parameters: [{ name: 'path', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Provider-defined Better Auth response.' }, 503: { description: 'Authentication environment is not configured.' } } },
      post: { tags: ['Authentication'], summary: 'Better Auth POST handler', description: 'Provider-defined request schema. Browser callers must originate from a configured trusted Admin origin.', parameters: [{ name: 'path', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Provider-defined Better Auth response.' }, 403: { description: 'Untrusted origin.' }, 503: { description: 'Authentication environment is not configured.' } } },
    },
    '/api/version': {
      get: { tags: ['Public'], summary: 'Read build commit identity', description: 'Full Vercel Git SHA embedded during the build, or null when unavailable. Does not consult GitHub main.', responses: { 200: { description: 'Build identity.', content: { 'application/json': { schema: { type: 'object', required: ['commit', 'source'], properties: { commit: { type: ['string', 'null'], pattern: '^[0-9a-f]{40}$' }, source: { const: 'VERCEL_GIT_COMMIT_SHA' } } } } } } } },
    },
    '/api/admin/offers': {
      get: { tags: ['Admin'], summary: 'List offers', security: [{ betterAuthCookie: [] }], description: 'Includes disabled, scheduled, active and expired offers; active means enabled and startsAt <= asOf < endsAt.', parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 10000 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } }, { name: 'q', in: 'query', schema: { type: 'string', maxLength: 120 } }, { name: 'state', in: 'query', schema: { type: 'string', enum: ['DISABLED', 'SCHEDULED', 'ACTIVE', 'EXPIRED'] } }], responses: { 200: jsonResponse('Offer list.', responseRef('AdminOfferList')), 400: errorResponse('VALIDATION_ERROR.'), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ACCESS_DENIED.'), 503: errorResponse('ADMIN_OFFERS_UNAVAILABLE.') } },
      post: { tags: ['Admin'], summary: 'Create an offer', security: [{ betterAuthCookie: [] }], description: 'Requires an allowed Admin origin. New offers default to disabled; enabled windows must not overlap and variant products do not support product-level offers.', requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AdminOfferCreate' } } } }, responses: { 201: jsonResponse('Created offer.', responseObject({ item: responseRef('AdminOffer') })), 400: errorResponse('INVALID_JSON, VALIDATION_ERROR or INVALID_OFFER.'), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ACCESS_DENIED or ADMIN_ORIGIN_DENIED.'), 404: errorResponse('PRODUCT_NOT_FOUND.'), 409: errorResponse('VARIANT_OFFER_CONFLICT, OFFER_OVERLAP or OFFER_CONFLICT.'), 503: errorResponse('ADMIN_OFFERS_UNAVAILABLE.') } },
      patch: { tags: ['Admin'], summary: 'Update or disable an offer', security: [{ betterAuthCookie: [] }], description: 'Requires an allowed Admin origin and expectedUpdatedAt. Set isEnabled false to disable; productId cannot be changed.', requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AdminOfferUpdate' } } } }, responses: { 200: jsonResponse('Updated offer.', responseObject({ item: responseRef('AdminOffer') })), 400: errorResponse('INVALID_JSON, VALIDATION_ERROR or INVALID_OFFER.'), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ACCESS_DENIED or ADMIN_ORIGIN_DENIED.'), 404: errorResponse('OFFER_NOT_FOUND or PRODUCT_NOT_FOUND.'), 409: errorResponse('VARIANT_OFFER_CONFLICT, OFFER_OVERLAP or OFFER_CONFLICT.'), 503: errorResponse('ADMIN_OFFERS_UNAVAILABLE.') } },
    },
    '/api/admin/services': {
      get: { tags: ['Admin'], summary: 'List services', security: [{ betterAuthCookie: [] }], description: 'Includes active and inactive services; ordered by sortOrder then ID.', parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 10000 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } }, { name: 'q', in: 'query', schema: { type: 'string', maxLength: 120 } }, { name: 'active', in: 'query', schema: { type: 'boolean' } }], responses: { 200: jsonResponse('Service list.', responseRef('AdminServiceList')), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ACCESS_DENIED.'), 503: errorResponse('ADMIN_SERVICES_UNAVAILABLE.') } },
      post: { tags: ['Admin'], summary: 'Create a service', security: [{ betterAuthCookie: [] }], description: 'Requires an allowed Admin origin; creates inactive by default. Gallery mutations are not yet supported.', requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AdminServiceCreate' } } } }, responses: { 201: jsonResponse('Created service.', responseObject({ item: responseRef('AdminService') })), 400: errorResponse('INVALID_JSON or VALIDATION_ERROR.'), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ACCESS_DENIED or ADMIN_ORIGIN_DENIED.'), 409: errorResponse('SERVICE_CONFLICT.'), 503: errorResponse('ADMIN_SERVICES_UNAVAILABLE.') } },
      patch: { tags: ['Admin'], summary: 'Update or archive a service', security: [{ betterAuthCookie: [] }], description: 'Requires an allowed Admin origin and expectedUpdatedAt. Set isActive false to archive. Gallery remains untouched.', requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AdminServiceUpdate' } } } }, responses: { 200: jsonResponse('Updated service.', responseObject({ item: responseRef('AdminService') })), 400: errorResponse('INVALID_JSON or VALIDATION_ERROR.'), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ACCESS_DENIED or ADMIN_ORIGIN_DENIED.'), 404: errorResponse('SERVICE_NOT_FOUND.'), 409: errorResponse('SERVICE_CONFLICT.'), 503: errorResponse('ADMIN_SERVICES_UNAVAILABLE.') } },
    },
    '/api/admin/taxonomy/{kind}': {
      get: {
        tags: ['Admin'], summary: 'List taxonomy records', security: [{ betterAuthCookie: [] }], description: 'Includes active and inactive records by default. Results sort by sortOrder then stable ID.',
        parameters: [{ name: 'kind', in: 'path', required: true, schema: { type: 'string', enum: ['categories', 'brands', 'use-case-tags'] } }, { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 10000 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } }, { name: 'q', in: 'query', schema: { type: 'string', maxLength: 120 } }, { name: 'active', in: 'query', schema: { type: 'boolean' } }],
        responses: { 200: jsonResponse('Paginated taxonomy records.', responseRef('AdminTaxonomyList')), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ACCESS_DENIED.'), 404: errorResponse('TAXONOMY_NOT_FOUND.'), 503: errorResponse('ADMIN_TAXONOMY_UNAVAILABLE.') },
      },
      post: { tags: ['Admin'], summary: 'Create a taxonomy record', security: [{ betterAuthCookie: [] }], description: 'Requires an allowed Admin origin. Choose the body for the path kind. Category parents must be active. Media and tag association writes are not supported.', parameters: [{ name: 'kind', in: 'path', required: true, schema: { type: 'string', enum: ['categories', 'brands', 'use-case-tags'] } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AdminTaxonomyCreate' } } } }, responses: { 201: jsonResponse('Created record.', responseObject({ item: responseRef('AdminTaxonomyRecord') })), 400: errorResponse('INVALID_JSON, VALIDATION_ERROR or INVALID_CATEGORY_PARENT.'), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ORIGIN_DENIED or ADMIN_ACCESS_DENIED.'), 404: errorResponse('TAXONOMY_NOT_FOUND.'), 409: errorResponse('TAXONOMY_CONFLICT.'), 503: errorResponse('ADMIN_TAXONOMY_UNAVAILABLE.') } },
      patch: { tags: ['Admin'], summary: 'Update or archive a taxonomy record', security: [{ betterAuthCookie: [] }], description: 'Requires an allowed origin and expectedUpdatedAt. Archive with isActive false; records with product, child or tag references cannot be archived. Parent cycles and inactive parents are rejected.', parameters: [{ name: 'kind', in: 'path', required: true, schema: { type: 'string', enum: ['categories', 'brands', 'use-case-tags'] } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AdminTaxonomyUpdate' } } } }, responses: { 200: jsonResponse('Updated record.', responseObject({ item: responseRef('AdminTaxonomyRecord') })), 400: errorResponse('INVALID_JSON, VALIDATION_ERROR or INVALID_CATEGORY_PARENT.'), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ORIGIN_DENIED or ADMIN_ACCESS_DENIED.'), 404: errorResponse('TAXONOMY_NOT_FOUND.'), 409: errorResponse('TAXONOMY_REFERENCED or TAXONOMY_CONFLICT.'), 503: errorResponse('ADMIN_TAXONOMY_UNAVAILABLE.') } },
    },
    '/api/admin/settings': {
      get: {
        tags: ['Admin'], summary: 'Read the singleton store settings', security: [{ betterAuthCookie: [] }],
        responses: { 200: jsonResponse('Current settings.', responseObject({ item: responseRef('AdminSettings') })), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ACCESS_DENIED.'), 404: errorResponse('SETTINGS_NOT_FOUND.'), 409: errorResponse('SETTINGS_CONFLICT: multiple records.'), 503: errorResponse('ADMIN_SETTINGS_UNAVAILABLE.') },
      },
      patch: {
        tags: ['Admin'], summary: 'Update store settings', security: [{ betterAuthCookie: [] }],
        description: 'Requires an approved Admin cookie and allowed origin. expectedUpdatedAt enforces optimistic concurrency; historical inquiry snapshots are unchanged. The singleton must already exist.',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AdminSettingsUpdate' } } } },
        responses: { 200: jsonResponse('Updated settings.', responseObject({ item: responseRef('AdminSettings') })), 400: errorResponse('INVALID_JSON or VALIDATION_ERROR.'), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ORIGIN_DENIED or ADMIN_ACCESS_DENIED.'), 404: errorResponse('SETTINGS_NOT_FOUND.'), 409: errorResponse('SETTINGS_CONFLICT.'), 503: errorResponse('ADMIN_SETTINGS_UNAVAILABLE.') },
      },
    },
    '/api/admin/analytics': {
      get: {
        tags: ['Admin'], summary: 'Read aggregate dashboard counts', security: [{ betterAuthCookie: [] }],
        description: 'Products active means isActive; requests include every status. Active offers are enabled and within [startsAt, endsAt), irrespective of product visibility or discount validity. Active services have isActive true. No revenue or customer details are returned.',
        responses: { 200: jsonResponse('Snapshot of dashboard counts.', responseRef('AdminAnalytics')), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ACCESS_DENIED.'), 503: errorResponse('ADMIN_ANALYTICS_UNAVAILABLE.') },
      },
    },
    '/api/admin/attributes': {
      get: {
        tags: ['Admin'], summary: 'List selectable attribute definition/value pairs', security: [{ betterAuthCookie: [] }],
        description: 'Paginated canonical pairs, including values unused by public products. Definitions without values are not listed. Arabic labels are required; English labels may be null.',
        parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 10000 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } }],
        responses: { 200: jsonResponse('Selectable attribute pairs.', responseRef('AdminAttributeReferences')), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ACCESS_DENIED.'), 503: errorResponse('ADMIN_ATTRIBUTES_UNAVAILABLE.') },
      },
    },
    '/api/admin/products': {
      get: {
        tags: ['Admin'], summary: 'List products for Admin', security: [{ betterAuthCookie: [] }],
        parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 10000 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } }, { name: 'q', in: 'query', schema: { type: 'string', maxLength: 120 } }, { name: 'categoryId', in: 'query', schema: { type: 'string', format: 'uuid' } }, { name: 'brandId', in: 'query', schema: { type: 'string', format: 'uuid' } }, { name: 'condition', in: 'query', schema: { type: 'string', enum: ['NEW', 'USED'] } }, { name: 'active', in: 'query', schema: { type: 'boolean' } }, { name: 'includeReferences', in: 'query', schema: { type: 'boolean' } }, { name: 'sort', in: 'query', schema: { type: 'string', enum: ['updatedAt', 'createdAt', 'priceUsd', 'name', 'sku'] } }, { name: 'order', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'] } }],
        responses: { 200: jsonResponse('Admin product list. Each item includes a variant configuration, including archived values when present.', responseRef('AdminProductList')), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ACCESS_DENIED.'), 503: errorResponse('ADMIN_PRODUCTS_UNAVAILABLE.') },
      },
      post: {
        tags: ['Admin'], summary: 'Create a product or hidden variant product', description: 'Requires an allowlisted Better Auth session and an exact Admin origin. An initial variant configuration is created atomically with an inactive product; publication remains gated. Simple-product creation is unchanged.', security: [{ betterAuthCookie: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AdminProductCreateInput' } } } },
        responses: { 201: jsonResponse('Created product.', responseObject({ item: responseRef('AdminProduct') })), 400: errorResponse('INVALID_JSON or VALIDATION_ERROR.'), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ORIGIN_DENIED or ADMIN_ACCESS_DENIED.'), 404: errorResponse('INVALID_REFERENCE.'), 409: errorResponse('PRODUCT_CONFLICT.'), 503: errorResponse('ADMIN_PRODUCT_CREATE_UNAVAILABLE.') },
      },
      patch: {
        tags: ['Admin'], summary: 'Update permitted product metadata or its complete single-axis variant configuration', description: 'Disabled in documentation execution. `expectedUpdatedAt` provides optimistic concurrency. Variant writes are atomic. Variant-enabled products must remain inactive while variant publication is disabled.', security: [{ betterAuthCookie: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AdminProductUpdateInput' } } } },
        responses: { 200: jsonResponse('Updated product.', responseObject({ item: responseRef('AdminProduct') })), 400: errorResponse('INVALID_JSON, VALIDATION_ERROR, INVALID_TAG, INVALID_VARIANT, or INVALID_ATTRIBUTE.'), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ORIGIN_DENIED or ADMIN_ACCESS_DENIED.'), 404: errorResponse('PRODUCT_NOT_FOUND, INVALID_REFERENCE, or INVALID_VARIANT_IMAGE.'), 409: errorResponse('PRODUCT_CONFLICT, PRODUCT_OFFER_PRICE_CONFLICT, VARIANT_PUBLIC_RELEASE_REQUIRED, VARIANT_OFFER_CONFLICT, or VARIANT_DISABLE_CONFLICT.'), 503: errorResponse('ADMIN_PRODUCT_UPDATE_UNAVAILABLE.') },
      },
    },
    '/api/admin/customer-requests': {
      get: {
        tags: ['Admin'], summary: 'List customer requests', security: [{ betterAuthCookie: [] }],
        parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 10000 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } }, { name: 'status', in: 'query', schema: { type: 'string', enum: ['NEW', 'CONTACTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] } }, { name: 'q', in: 'query', schema: { type: 'string', maxLength: 120 } }],
        responses: { 200: jsonResponse('Customer request list.', responseRef('AdminCustomerRequestList')), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ACCESS_DENIED.'), 503: errorResponse('ADMIN_REQUESTS_UNAVAILABLE.') },
      },
      patch: {
        tags: ['Admin'], summary: 'Update request status or internal notes', description: 'Disabled in documentation execution. Requires an allowlisted Better Auth session and exact Admin origin.', security: [{ betterAuthCookie: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AdminCustomerRequestUpdateInput' } } } },
        responses: { 200: jsonResponse('Updated request.', responseObject({ item: responseRef('AdminCustomerRequest') })), 400: errorResponse('INVALID_JSON or VALIDATION_ERROR.'), 401: errorResponse('ADMIN_AUTH_REQUIRED.'), 403: errorResponse('ADMIN_ORIGIN_DENIED or ADMIN_ACCESS_DENIED.'), 404: errorResponse('REQUEST_NOT_FOUND.'), 409: errorResponse('REQUEST_CONFLICT.'), 503: errorResponse('ADMIN_REQUEST_UPDATE_UNAVAILABLE.') },
      },
    },
  },
  components: {
    securitySchemes: {
      betterAuthCookie: { type: 'apiKey', in: 'cookie', name: 'pixel-store-admin.session_token', description: 'HttpOnly cookie issued by Better Auth on the API origin. Browser clients must use `credentials: include`.' },
    },
    schemas: {
      ...responseSchemas,
      SuccessEnvelope: { type: 'object', required: ['requestId', 'data'], properties: { requestId: { type: 'string', format: 'uuid' }, data: {} } },
      ErrorEnvelope: { type: 'object', required: ['requestId', 'error'], properties: { requestId: { type: 'string', format: 'uuid' }, error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' } } } } },
      AdminTaxonomyCreate: { type: 'object', additionalProperties: false, required: ['slug'], description: 'For categories and use-case-tags require nameAr and nameEn; for brands require name. parentId applies only to categories. Fields from another kind are rejected.', properties: { slug: identifier, name: { type: 'string', minLength: 1, maxLength: 200 }, nameAr: { type: 'string', minLength: 1, maxLength: 200 }, nameEn: { type: 'string', minLength: 1, maxLength: 200 }, parentId: { type: ['string', 'null'], format: 'uuid' }, isActive: { type: 'boolean' }, sortOrder: { type: 'integer', minimum: 0, maximum: 10000 } }, example: { slug: 'demo-category', nameAr: 'فئة', nameEn: 'Category' } },
      AdminTaxonomyUpdate: { type: 'object', additionalProperties: false, required: ['id', 'expectedUpdatedAt'], description: 'Supply at least one field valid for the chosen kind; brand uses name, category/tag use nameAr/nameEn, and only category accepts parentId.', properties: { id: { type: 'string', format: 'uuid' }, expectedUpdatedAt: { type: 'string', format: 'date-time' }, slug: identifier, name: { type: 'string', minLength: 1, maxLength: 200 }, nameAr: { type: 'string', minLength: 1, maxLength: 200 }, nameEn: { type: 'string', minLength: 1, maxLength: 200 }, parentId: { type: ['string', 'null'], format: 'uuid' }, isActive: { type: 'boolean' }, sortOrder: { type: 'integer', minimum: 0, maximum: 10000 } }, example: { id: '11111111-1111-4111-8111-111111111111', expectedUpdatedAt: '2026-01-01T00:00:00.000Z', isActive: false } },
      AdminOfferFields: { type: 'object', properties: { titleAr: { type: 'string', minLength: 1, maxLength: 200 }, titleEn: { type: 'string', minLength: 1, maxLength: 200 }, descriptionAr: { type: ['string', 'null'], minLength: 1, maxLength: 10000 }, descriptionEn: { type: ['string', 'null'], minLength: 1, maxLength: 10000 }, priceUsdCents: { type: 'integer', minimum: 0, maximum: 100000000 }, startsAt: { type: 'string', format: 'date-time' }, endsAt: { type: 'string', format: 'date-time' }, isEnabled: { type: 'boolean' }, isExclusive: { type: 'boolean' }, sortOrder: { type: 'integer', minimum: 0, maximum: 10000 } } },
      AdminOfferCreate: { allOf: [{ $ref: '#/components/schemas/AdminOfferFields' }, { type: 'object', required: ['productId', 'titleAr', 'titleEn', 'priceUsdCents', 'startsAt', 'endsAt'], properties: { productId: { type: 'string', format: 'uuid' } } }], unevaluatedProperties: false, description: 'Start must precede end and price must be below product base price. Enabled windows cannot overlap.', example: { productId: '11111111-1111-4111-8111-111111111111', titleAr: 'عرض', titleEn: 'Offer', priceUsdCents: 1000, startsAt: '2027-01-01T00:00:00.000Z', endsAt: '2027-01-02T00:00:00.000Z', isEnabled: false } },
      AdminOfferUpdate: { allOf: [{ $ref: '#/components/schemas/AdminOfferFields' }, { type: 'object', required: ['id', 'expectedUpdatedAt'], properties: { id: { type: 'string', format: 'uuid' }, expectedUpdatedAt: { type: 'string', format: 'date-time' } } }], unevaluatedProperties: false, description: 'At least one offer field is required.', example: { id: '11111111-1111-4111-8111-111111111111', expectedUpdatedAt: '2026-01-01T00:00:00.000Z', isEnabled: false } },
      AdminServiceFields: { type: 'object', properties: { slug: identifier, nameAr: { type: 'string', minLength: 1, maxLength: 200 }, nameEn: { type: 'string', minLength: 1, maxLength: 200 }, descriptionAr: { type: 'string', minLength: 1, maxLength: 10000 }, descriptionEn: { type: 'string', minLength: 1, maxLength: 10000 }, shortDescriptionAr: { type: ['string', 'null'], minLength: 1, maxLength: 1000 }, shortDescriptionEn: { type: ['string', 'null'], minLength: 1, maxLength: 1000 }, highlights: { type: 'array', maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['titleAr', 'titleEn', 'descriptionAr', 'descriptionEn'], properties: { titleAr: { type: 'string', minLength: 1, maxLength: 120 }, titleEn: { type: 'string', minLength: 1, maxLength: 120 }, descriptionAr: { type: 'string', maxLength: 500 }, descriptionEn: { type: 'string', maxLength: 500 } } } }, workflowSteps: { type: 'array', maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['titleAr', 'titleEn', 'descriptionAr', 'descriptionEn'], properties: { titleAr: { type: 'string', minLength: 1, maxLength: 120 }, titleEn: { type: 'string', minLength: 1, maxLength: 120 }, descriptionAr: { type: 'string', minLength: 1, maxLength: 1000 }, descriptionEn: { type: 'string', minLength: 1, maxLength: 1000 } } } }, isActive: { type: 'boolean' }, isFeatured: { type: 'boolean' }, sortOrder: { type: 'integer', minimum: 0, maximum: 10000 } } },
      AdminServiceCreate: { allOf: [{ $ref: '#/components/schemas/AdminServiceFields' }, { type: 'object', required: ['slug', 'nameAr', 'nameEn', 'descriptionAr', 'descriptionEn'] }], unevaluatedProperties: false, example: { slug: 'sample-service', nameAr: 'خدمة', nameEn: 'Service', descriptionAr: 'وصف', descriptionEn: 'Description' } },
      AdminServiceUpdate: { allOf: [{ $ref: '#/components/schemas/AdminServiceFields' }, { type: 'object', required: ['id', 'expectedUpdatedAt'], properties: { id: { type: 'string', format: 'uuid' }, expectedUpdatedAt: { type: 'string', format: 'date-time' } } }], unevaluatedProperties: false, description: 'At least one service field is required.', example: { id: '11111111-1111-4111-8111-111111111111', expectedUpdatedAt: '2026-01-01T00:00:00.000Z', isActive: false } },
      AdminSettingsUpdate: { type: 'object', additionalProperties: false, required: ['id', 'expectedUpdatedAt'], description: 'Supply at least one editable field. Nullable fields can be cleared with null. Only HTTP(S) social links are accepted.', properties: { id: { type: 'string', format: 'uuid' }, expectedUpdatedAt: { type: 'string', format: 'date-time' }, storeNameAr: { type: 'string', minLength: 1, maxLength: 200 }, storeNameEn: { type: 'string', minLength: 1, maxLength: 200 }, storeDescriptionAr: { type: ['string', 'null'], minLength: 1, maxLength: 10000 }, storeDescriptionEn: { type: ['string', 'null'], minLength: 1, maxLength: 10000 }, usdToSypRate: { type: 'integer', minimum: 1, maximum: 2147483647 }, phone: { type: ['string', 'null'], minLength: 1, maxLength: 64 }, whatsapp: { type: ['string', 'null'], minLength: 1, maxLength: 64 }, email: { type: ['string', 'null'], format: 'email', maxLength: 320 }, addressAr: { type: ['string', 'null'], minLength: 1, maxLength: 1000 }, addressEn: { type: ['string', 'null'], minLength: 1, maxLength: 1000 }, facebook: { type: ['string', 'null'], format: 'uri', maxLength: 2048 }, instagram: { type: ['string', 'null'], format: 'uri', maxLength: 2048 } }, example: { id: '11111111-1111-4111-8111-111111111111', expectedUpdatedAt: '2026-01-01T00:00:00.000Z', storeNameAr: 'متجر' } },
      CustomerInterestInput: { type: 'object', required: ['productId', 'customerName', 'customerPhone', 'note'], properties: { productId: { type: 'string', format: 'uuid' }, variantId: { type: 'string', format: 'uuid', description: 'Required only for variant-enabled product families.' }, customerName: { type: 'string', minLength: 2, maxLength: 100 }, customerPhone: { type: 'string', minLength: 7, maxLength: 32, pattern: '^[0-9+\\s().-]+$', description: 'After trimming, at least seven digits, at least one nonzero digit, and at most one leading plus are required.' }, note: { type: 'string', maxLength: 1000 } }, example: { productId: '11111111-1111-4111-8111-111111111111', variantId: '22222222-2222-4222-8222-222222222222', customerName: 'Demo Customer', customerPhone: '+963900000000', note: 'Synthetic documentation example.' } },
      AdminProductCreateInput: { type: 'object', additionalProperties: false, required: ['slug', 'nameAr', 'priceUsdCents', 'categoryId', 'brandId'], properties: { sku: { type: 'string', maxLength: 100, pattern: '^[A-Za-z0-9][A-Za-z0-9_-]*$', description: 'Optional legacy/internal override. Omit to generate a server-owned SKU.' }, slug: identifier, nameAr: { type: 'string', maxLength: 200 }, nameEn: { type: ['string', 'null'], maxLength: 200, description: 'Optional; empty text normalizes to null.' }, descriptionAr: { type: 'string', maxLength: 10000, description: 'Optional on initial creation; defaults to nameAr.' }, descriptionEn: { type: ['string', 'null'], maxLength: 10000, description: 'Optional; omitted or empty text normalizes to null.' }, priceUsdCents: { type: 'integer', minimum: 0, maximum: 100000000 }, categoryId: { type: 'string', format: 'uuid' }, brandId: { type: 'string', format: 'uuid' }, variantConfiguration: { $ref: '#/components/schemas/AdminProductInitialVariantConfiguration' } }, example: { slug: 'gaming-laptop-16', nameAr: 'حاسوب ألعاب 16 بوصة', priceUsdCents: 129900, categoryId: '550e8400-e29b-41d4-a716-446655440001', brandId: '550e8400-e29b-41d4-a716-446655440002', variantConfiguration: { enabled: true, axisName: 'Capacity', variants: [{ value: '64 GB', priceUsdCents: 129900, stockStatus: 'ON_REQUEST', sortOrder: 0, isActive: true }] } } },
      AdminProductInitialVariantConfiguration: { type: 'object', additionalProperties: false, required: ['enabled', 'axisName', 'variants'], description: 'Creates an inactive product atomically. At least one variant must be active; normalized values must be unique. IDs and images are not accepted during creation.', properties: { enabled: { const: true }, axisName: { type: 'string', minLength: 1, maxLength: 80 }, variants: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', additionalProperties: false, required: ['value', 'priceUsdCents', 'stockStatus', 'sortOrder', 'isActive'], properties: { value: { type: 'string', minLength: 1, maxLength: 120 }, priceUsdCents: { type: 'integer', minimum: 0, maximum: 100000000 }, stockStatus: { type: 'string', enum: ['IN_STOCK', 'OUT_OF_STOCK', 'ON_REQUEST'] }, sortOrder: { type: 'integer', minimum: 0, maximum: 10000 }, isActive: { type: 'boolean' } } } } } },
      AdminProductUpdateInput: { type: 'object', additionalProperties: false, required: ['id', 'expectedUpdatedAt'], properties: { id: { type: 'string', format: 'uuid' }, expectedUpdatedAt: { type: 'string', format: 'date-time' }, sku: { type: 'string', maxLength: 100 }, slug: identifier, nameAr: { type: 'string', maxLength: 200 }, nameEn: { type: ['string', 'null'], maxLength: 200, description: 'Omit to retain; null or empty string clears.' }, descriptionAr: { type: 'string', maxLength: 10000 }, descriptionEn: { type: ['string', 'null'], maxLength: 10000, description: 'Omit to retain; null or empty string clears.' }, condition: { type: 'string', enum: ['NEW', 'USED'] }, stockStatus: { type: 'string', enum: ['IN_STOCK', 'OUT_OF_STOCK', 'ON_REQUEST'] }, priceUsdCents: { type: 'integer', minimum: 0, maximum: 100000000, description: 'Rejected if an enabled offer is at or above this price.' }, isFeatured: { type: 'boolean' }, isBestSeller: { type: 'boolean' }, isNewArrival: { type: 'boolean' }, sortOrder: { type: 'integer', minimum: 0, maximum: 10000 }, useCaseTagIds: { type: 'array', maxItems: 20, uniqueItems: true, items: { type: 'string', format: 'uuid' }, description: 'Complete active tag association list; [] clears, omission preserves.' }, isActive: { type: 'boolean' }, categoryId: { type: 'string', format: 'uuid' }, brandId: { type: 'string', format: 'uuid' }, variantConfiguration: { $ref: '#/components/schemas/AdminProductVariantConfiguration' }, attributeConfiguration: { $ref: '#/components/schemas/AdminProductAttributeConfiguration' } }, description: 'Supply at least one editable property in addition to id and expectedUpdatedAt.', example: { id: '11111111-1111-4111-8111-111111111111', expectedUpdatedAt: '2026-01-01T00:00:00.000Z', variantConfiguration: { enabled: true, axisName: 'Capacity', variants: [{ id: '22222222-2222-4222-8222-222222222222', value: '64 GB', priceUsdCents: 130000, stockStatus: 'IN_STOCK', sortOrder: 0, isActive: true }] } } },
      AdminProductVariantValue: { type: 'object', additionalProperties: false, required: ['value', 'priceUsdCents', 'stockStatus', 'sortOrder', 'isActive'], properties: { id: { type: 'string', format: 'uuid', description: 'Existing stable variant ID. Omit only to create a new value.' }, value: { type: 'string', minLength: 1, maxLength: 120 }, priceUsdCents: { type: 'integer', minimum: 0, maximum: 100000000, description: 'Authoritative USD cents.' }, stockStatus: { type: 'string', enum: ['IN_STOCK', 'OUT_OF_STOCK', 'ON_REQUEST'] }, imageId: { type: ['string', 'null'], format: 'uuid', description: 'Optional ProductImage ID belonging to this product.' }, sortOrder: { type: 'integer', minimum: 0, maximum: 10000 }, isActive: { type: 'boolean', description: 'False archives the stable variant.' } } },
      AdminProductVariantConfiguration: { oneOf: [
        { type: 'object', additionalProperties: false, required: ['enabled', 'axisName', 'variants'], properties: { enabled: { const: true }, axisName: { type: 'string', minLength: 1, maxLength: 80 }, variants: { type: 'array', minItems: 1, maxItems: 100, items: { $ref: '#/components/schemas/AdminProductVariantValue' } } } },
        { type: 'object', additionalProperties: false, required: ['enabled'], properties: { enabled: { const: false }, variants: { type: 'array', maxItems: 100, items: { $ref: '#/components/schemas/AdminProductVariantValue' } } } },
      ] },
      AdminProductAttribute: { type: 'object', additionalProperties: false, required: ['nameAr', 'valueAr', 'sortOrder'], properties: { id: { type: 'string', format: 'uuid', description: 'Existing ProductAttribute association id. Omit to add an association.' }, nameAr: { type: 'string', minLength: 1, maxLength: 80 }, nameEn: { type: ['string', 'null'], maxLength: 80 }, valueAr: { type: 'string', minLength: 1, maxLength: 160 }, valueEn: { type: ['string', 'null'], maxLength: 160 }, sortOrder: { type: 'integer', minimum: 0, maximum: 10000 } } },
      AdminProductAttributeReference: { type: 'object', additionalProperties: false, required: ['definitionId', 'valueId', 'sortOrder'], properties: { id: { type: 'string', format: 'uuid', description: 'Existing association ID belonging to this product.' }, definitionId: { type: 'string', format: 'uuid' }, valueId: { type: 'string', format: 'uuid', description: 'Must belong to the selected definition.' }, sortOrder: { type: 'integer', minimum: 0, maximum: 10000 } } },
      AdminProductAttributeConfiguration: { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', maxItems: 40, items: { oneOf: [{ $ref: '#/components/schemas/AdminProductAttributeReference' }, { $ref: '#/components/schemas/AdminProductAttribute' }] } }, createMissing: { type: 'boolean', description: 'Defaults to true for existing text-based clients; false rejects missing definitions or values. Existing canonical translations are not updated. Creating a new value is rejected when the supplied and stored nonempty English definition labels conflict.' } }, description: 'Complete association list; [] removes all. Omitted configuration leaves associations unchanged; null is invalid. Duplicate definitions and foreign or missing IDs are rejected. Shared records remain intact.' },
      AdminCustomerRequestUpdateInput: { type: 'object', additionalProperties: false, required: ['id', 'expectedUpdatedAt'], properties: { id: { type: 'string', format: 'uuid' }, expectedUpdatedAt: { type: 'string', format: 'date-time' }, status: { type: 'string', enum: ['NEW', 'CONTACTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] }, adminNotes: { type: ['string', 'null'], maxLength: 2000 } }, description: 'Supply status and/or adminNotes.', example: { id: '11111111-1111-4111-8111-111111111111', expectedUpdatedAt: '2026-01-01T00:00:00.000Z', status: 'CONTACTED' } },
    },
  },
} as const;

/** Lightweight structural validation keeps the generated OpenAPI endpoint from serving a malformed document. */
export function validateOpenApiDocument(document: unknown): document is typeof openapiDocument {
  if (!document || typeof document !== 'object') return false;
  const candidate = document as {
    openapi?: unknown;
    info?: { title?: unknown; version?: unknown };
    paths?: Record<string, Record<string, { responses?: unknown }>>;
  };
  const requiredOperations = [
    ['/api/health', 'get'], ['/api/version', 'get'], ['/api/catalog', 'get'], ['/api/products/{slug}', 'get'],
    ['/api/content', 'get'], ['/api/services/{slug}', 'get'], ['/api/customer-interest', 'post'],
    ['/api/auth/{path}', 'get'], ['/api/auth/{path}', 'post'], ['/api/admin/offers', 'get'], ['/api/admin/offers', 'post'], ['/api/admin/offers', 'patch'], ['/api/admin/services', 'get'], ['/api/admin/services', 'post'], ['/api/admin/services', 'patch'], ['/api/admin/taxonomy/{kind}', 'get'], ['/api/admin/taxonomy/{kind}', 'post'], ['/api/admin/taxonomy/{kind}', 'patch'], ['/api/admin/settings', 'get'], ['/api/admin/settings', 'patch'], ['/api/admin/analytics', 'get'], ['/api/admin/attributes', 'get'], ['/api/admin/products', 'get'],
    ['/api/admin/products', 'post'], ['/api/admin/products', 'patch'],
    ['/api/admin/customer-requests', 'get'], ['/api/admin/customer-requests', 'patch'],
  ];
  return candidate.openapi === '3.1.0'
    && typeof candidate.info?.title === 'string'
    && typeof candidate.info?.version === 'string'
    && Boolean(candidate.paths && typeof candidate.paths === 'object')
    && requiredOperations.every(([path, method]) => Boolean(candidate.paths?.[path]?.[method]?.responses));
}

export const openApiResponseHeaders = requestIdHeader;
