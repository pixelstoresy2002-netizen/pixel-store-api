# Pixel Store API

Standalone Next.js serverless API for Pixel Store. It owns Prisma, Neon access,
Better Auth, administrative authorization, business validation, and database
transactions. Customer and Admin frontend applications communicate with it only
through JSON HTTP APIs.

## Setup

1. Copy `.env.example` to `.env` and set `DATABASE_URL`,
   `DATABASE_URL_UNPOOLED`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and
   `ADMIN_EMAILS`. Set `CORS_ALLOWED_ORIGINS` to exact Customer Web and Admin
   Dashboard origins, plus explicitly approved local origins. Set
   `ADMIN_ALLOWED_ORIGINS` to the narrower Admin Dashboard origin list.
2. Run `npm install`.
3. Run `npm run prisma:generate`.
4. Run `npm run dev`.

`DATABASE_URL` is the pooled runtime connection. `DATABASE_URL_UNPOOLED` is
used by Prisma migrations. This project has no mock-database mode.

## Commands

- `npm run typecheck`
- `npm run lint`
- `npm run test:backend`
- `npm run prisma:generate`
- `npx prisma migrate status`
- `npm run db:seed` — only for an intentionally approved database
- `npm run admin:provision`
- `npm run admin:recover`

## Endpoints

- `GET /api/health`
- `GET /api/catalog`
- `GET /api/products/{slug}` — visible product detail by canonical public slug
- `GET /api/content` — grouped public categories, brands, use-case tags, homepage content, active offers, services, and store settings
- `GET /api/services/{slug}` — active service detail by canonical slug
- `POST /api/customer-interest`
- `GET, POST /api/auth/[...all]`
- `GET, PATCH /api/admin/customer-requests`
- `GET, POST, PATCH /api/admin/products`

Admin product variants use the same PATCH endpoint; see
[the LAP-90 Admin handoff](docs/PRODUCT_VARIANTS.md).

Flexible technical attributes use the same PATCH endpoint; see
[the LAP-91 Admin and Customer handoff](docs/PRODUCT_ATTRIBUTES.md).

Simplified Arabic-first product entry and automatic internal SKUs are documented
in [the LAP-92 Admin handoff](docs/SIMPLIFIED_PRODUCT_ENTRY.md).

Variant-aware public pricing and inquiry selection are documented in
[the LAP-93 public contract](docs/VARIANT_PUBLIC_AND_INQUIRY_CONTRACT.md).

The staged migration and deployment procedure is in
[the product architecture release runbook](docs/PRODUCT_ARCHITECTURE_RELEASE.md).

## API documentation

- `GET /openapi.json` — machine-readable OpenAPI 3.1 document
- `GET /postman-collection.json` — generated Postman Collection v2.1
- [Frontend integration handoff](docs/FRONTEND_API_HANDOFF.md)
- `GET /docs` — read-only interactive Swagger UI. It deliberately disables all
  execution controls, including authentication and Admin mutations.

## Frontend integration

Customer Web and Admin Dashboard must use a configurable API base URL. In
production use `https://api.pixelstoreonline.com`; for local work use the URL
of the locally running API process (normally `http://localhost:3000`). Neither
frontend may import Prisma, use a Neon connection string, or access the
database directly.

Customer Web can use `GET /api/catalog` for paginated filtering and
`GET /api/products/{slug}` for a deep-linked product. The canonical public
identifier is `slug`, not a database ID. Catalog accepts `q`, `page`, `limit`,
`category`, `subcategory`, repeated `brand`, `useCase`, repeated `condition`,
repeated `availability`, `minPriceUsd`, `maxPriceUsd`, `sort`, `bestSeller`,
`newArrival`, and `onlyOffers`. `GET /api/content` returns all active public
content by default; repeat `section=catalog|homepage|offers|services|settings`
to limit the response. New public detail/content pricing is integer
`*UsdCents`; use the server-returned effective offer amount rather than
recalculating it.

Every public response is either `{ requestId, data }` or `{ requestId, error:
{ code, message } }`. Treat non-2xx replies as errors and retain `requestId`
when reporting an issue. Customer interest is the only public write; it uses
`POST /api/customer-interest` with JSON and derives all price/rate snapshots on
the server.

Admin requests require a Better Auth session from this API host and a
server-side `ADMIN_EMAILS` allowlist. Browser Admin clients must send
`credentials: 'include'` and JSON mutations must use `Content-Type:
application/json`. API cookies are HttpOnly, host-only, `Secure` in production,
and `SameSite=Lax`. Production sibling subdomains under the same site can use
them. For local testing, use the same hostname consistently (for example,
`localhost` for both applications); mixing `localhost` and `127.0.0.1` is
cross-site and can prevent a SameSite cookie from being sent. CORS
and Better Auth trust only exact configured origins, while Admin mutations also
require an exact `ADMIN_ALLOWED_ORIGINS` match.

Admin endpoints validate Better Auth sessions and the `ADMIN_EMAILS` allowlist
on the server. They return JSON 401/403 responses; they do not redirect to a
frontend login page.

## Deployment

Set all required variables in the API deployment project and retain Prisma
client generation in the build workflow. Never expose database or media
credentials to frontend projects.

Cross-origin credentialed authentication and CORS are configured for LAP-89.
This API accepts credentialed browser requests only from exact
`CORS_ALLOWED_ORIGINS` entries. The same list is supplied to Better Auth as
trusted origins; untrusted browser origins receive no CORS grant and Better
Auth rejects untrusted auth origins.

Customer public reads may originate from any configured CORS origin. Protected
Admin POST/PATCH operations additionally require an exact `ADMIN_ALLOWED_ORIGINS`
match before session validation or business mutations begin. Missing or `null`
browser origins are denied. This is an origin/CSRF layer, not a replacement for
Better Auth session checks or the server-side `ADMIN_EMAILS` allowlist.

## Admin client integration

Set the Admin client Better Auth base URL to the API origin. Send auth and
protected API requests with `credentials: 'include'`; send JSON mutations with
`Content-Type: application/json`. The API keeps HttpOnly, host-only session
cookies on the API host (`Secure` in production, `SameSite=Lax`), so clients
must not attempt to read or create session cookies themselves.
