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
- `POST /api/customer-interest`
- `GET, POST /api/auth/[...all]`
- `GET, PATCH /api/admin/customer-requests`
- `GET, POST, PATCH /api/admin/products`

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
