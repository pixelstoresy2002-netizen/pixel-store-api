# Admin CRUD coverage — local corrective release

This matrix describes the **local** contract pending owner-controlled release.
Do not assume these operations are deployed: compare `/api/version` with the
release commit, then fetch the deployed OpenAPI and generated Postman collection.
Existing Admin UI clients must be updated to call new operations and handle the
documented errors; frontend acceptance is separate.

The new `20261228000000_add_media_delete_pending` migration is required before
deploying media deletion: the currently applied database check only accepts
`PENDING` and `READY`. The migration replaces that check atomically, preserving
existing records. Rehearse and authorize production application separately;
do not deploy this code before that migration. No production migration has been
executed as part of this work.

Before an owner-authorized production deployment, verify backup and recovery
readiness, target identity, the existing migration history and the current
`ManagedMedia_status_check` definition. Apply the reviewed migration with the
approved Prisma production workflow, deploy the matching Backend, and then
coordinate Admin rollout. Until Admin handles `DELETE_PENDING` and retry
feedback, do not enable its media-delete control. Recheck the deployed version,
OpenAPI and Postman after rollout. The constraint replacement takes a table lock;
plan the maintenance window accordingly.

| Resource | Create / read | Update | Removal | Coverage / Admin UI |
| --- | --- | --- | --- | --- |
| Products | POST / GET `/api/admin/products` | PATCH same path | DELETE same path | `admin-product-mutation-contract.test.ts`, `admin-delete.test.ts`, isolated PostgreSQL; current UI calls GET/POST/PATCH, no DELETE found |
| Categories and subcategories | POST / GET `/api/admin/taxonomy/categories` | PATCH same path | DELETE same path; blocked by products or children | `admin-taxonomy-mutations.test.ts`, `admin-delete.test.ts`, isolated PostgreSQL; no DELETE client found |
| Brands | POST / GET `/api/admin/taxonomy/brands` | PATCH same path | DELETE same path; blocked by products | same taxonomy and deletion tests; no DELETE client found |
| Use-case tags | POST / GET `/api/admin/taxonomy/use-case-tags` | PATCH same path | DELETE same path; association links are removed, not products/categories | same taxonomy and deletion tests; no DELETE client found |
| Offers | POST / GET `/api/admin/offers` | PATCH same path | DELETE same path | `admin-offer-core.test.ts`, `admin-delete.test.ts`, isolated PostgreSQL; no DELETE client found |
| HERO/PROMO banners | POST / GET `/api/admin/banners` | PATCH same path | DELETE same path; provider media stays intact | `admin-banner-paths.test.ts`, `admin-delete.test.ts`; no DELETE client found |
| Services | POST / GET `/api/admin/services` | PATCH same path | DELETE same path; gallery associations cascade, provider assets remain | `admin-service-paths.test.ts`, `admin-delete.test.ts`, isolated PostgreSQL; no DELETE client found |
| Product gallery associations | Read product list; create via PATCH `/api/admin/products` | PATCH `galleryConfiguration` | Replace `galleryConfiguration.items` omitting the owned image; referenced variant image blocks removal | `admin-product-gallery.test.ts`; no separate DELETE is required |
| Service gallery associations | Read services; create via PATCH `/api/admin/services` | PATCH `galleryConfiguration` | Replace `galleryConfiguration.items` omitting the owned image | `admin-service-paths.test.ts`; no separate DELETE is required |
| Variants | Embedded product POST / Admin product list | Product PATCH `variantConfiguration`; archive via `isActive:false` | DELETE `/api/admin/products/variants` only after archive and only without historical inquiry references | `admin-variant-delete.test.ts`, `customer-interest-guard.test.ts`, isolated PostgreSQL; no DELETE client found |
| Structured attributes | GET `/api/admin/attributes`; create/select via product PATCH | Product PATCH `attributeConfiguration` | Complete replacement, `items:[]` unlinks product associations only | `admin-product-attributes.test.ts`; no shared definition/value deletion endpoint |
| Managed media | POST / GET `/api/admin/media` | No metadata-edit endpoint | DELETE same path only for owned, unreferenced READY media; Cloudinary and ledger deletion | `admin-media-delete.test.ts`, `media-delete-transport.test.ts`, isolated PostgreSQL; UI DELETE not found |
| Customer requests | Public inquiry POST; protected GET `/api/admin/customer-requests` and GET `/api/admin/customer-requests/{id}` | PATCH collection path | DELETE collection path permanently removes that record and snapshots; no minimum retention period per owner | `admin-request-paths.test.ts`, `admin-delete.test.ts`, isolated PostgreSQL; UI calls GET/PATCH, no DELETE client found |
| Settings | GET `/api/admin/settings` | PATCH same path | Singleton is not deletable | `admin-settings-core.test.ts` |
| Analytics | GET `/api/admin/analytics` | Read-only | Not applicable | `admin-analytics-core.test.ts` |

`admin-crud-contract.test.ts` asserts the required operation paths in the actual
OpenAPI and derived Postman collection. Each DELETE is protected by an Admin
session and exact allowed Admin origin; OPTIONS advertises DELETE only to allowed
CORS origins. Requests without valid origin/session cannot mutate data.

## Delete contract and integrity

For all collection DELETE operations, send JSON `{ "id": "<uuid>",
"expectedUpdatedAt": "<ISO timestamp from the latest Admin DTO>" }`. Variant
deletion additionally requires `productId`, and `expectedUpdatedAt` is the
parent product version. All DELETE responses use the existing request envelope:
`{ "requestId": "<uuid>", "data": { "id": "<uuid>" } }`. Repeating after
successful removal returns 404 `RESOURCE_NOT_FOUND`.

- 400: `INVALID_JSON` or `VALIDATION_ERROR`; 401: `ADMIN_AUTH_REQUIRED`;
  403: `ADMIN_ORIGIN_DENIED` or `ADMIN_ACCESS_DENIED`.
- 409: `RESOURCE_CONFLICT` for stale versions/concurrency;
  `RESOURCE_REFERENCED` for a category/brand with blocked references.
- Variant 409: `VARIANT_ACTIVE` or `VARIANT_HISTORICAL_REFERENCE`.
- Media 409: `MEDIA_REFERENCED`, `MEDIA_OWNERSHIP_CONFLICT` or
  `MEDIA_UPLOAD_PENDING`; 503 `MEDIA_DELETE_PENDING` means the provider/database
  outcome needs a refresh and explicit retry with the newest `updatedAt`.
- 503 `ADMIN_DELETE_UNAVAILABLE`, `MEDIA_NOT_CONFIGURED` or
  `ADMIN_MEDIA_UNAVAILABLE` means no success can be assumed.

For example, `DELETE /api/admin/products` uses `Content-Type: application/json`
and the cookie session:

```json
{"id":"11111111-1111-4111-8111-111111111111","expectedUpdatedAt":"2026-01-01T00:00:00.000Z"}
```

`DELETE /api/admin/products/variants` requires both identities:

```json
{"id":"11111111-1111-4111-8111-111111111111","productId":"22222222-2222-4222-8222-222222222222","expectedUpdatedAt":"2026-01-01T00:00:00.000Z"}
```

`GET /api/admin/customer-requests/{id}` returns the same snapshot DTO as the
inbox in `{requestId,data:{item}}`; malformed UUIDs return 400 and missing
requests 404 `REQUEST_NOT_FOUND`. `DELETE /api/admin/customer-requests` uses
the common body and removes the request permanently. The user must explicitly
confirm that action in the Admin UI; cancellation is a separate PATCH operation.

Deleting a product removes its owned variants, offers, images, attributes and
specifications through existing foreign keys, detaches analytics and sets the
product link in inquiries to null; inquiry name, SKU, variant and price/rate
snapshots remain. Deleting a request, by contrast, permanently removes that
request and its snapshots. Active variants must first be archived. A historical
variant reference blocks physical removal; in-flight variant inquiry creation
uses a row lock so a delete sees committed historical snapshots.

Detaching image associations never deletes their ManagedMedia or Cloudinary
assets. Media DELETE verifies namespace and all product/service/category/brand/
banner references, transitions READY to DELETE_PENDING in a serializable
transaction, then requests Cloudinary deletion with CDN invalidation and removes
the ledger record. Attachment mutations use serializable transactions, so a
concurrent attachment and deletion reservation cannot both commit. A pending or
unknown upload must be reconciled first. Provider timeouts leave DELETE_PENDING;
the latest record can be re-read and retried. Cloudinary cache invalidation may
take time; a successful deletion does not immediately guarantee every cached URL
is unavailable. A database error after provider deletion also leaves a pending
record for reconciliation. No deletion of legacy local-demo assets is attempted.

Canonical attribute definitions and values can be shared: product association
replacement never deletes them. Independent definition/value administration and
garbage collection are not provided by this API.
