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

## LAP-115: initial create/edit field parity (local, awaiting release)

| Resource | Editable fields accepted on initial POST | Create-specific rules and PATCH semantics |
| --- | --- | --- |
| Product | SKU, slug, Arabic/English names and descriptions, categoryId, brandId, condition, stockStatus, priceUsdCents, isActive, isFeatured, isBestSeller, isNewArrival, sortOrder, useCaseTagIds, laptopSpecs, galleryConfiguration, attributeConfiguration, variantConfiguration | SKU and slug may be omitted for server generation. Existing callers remain valid. Simple products default active; variant families are created inactive, and `isActive: true` is rejected. Variant availability is derived from variants. Gallery items are distinct READY `mediaId`s; `imageMediaId` on an initial variant must match one of those items. A media asset can be attached across resources; each gallery can contain it once. Initial attribute items must not contain an existing product-association `id`. |
| Category | slug, nameAr, nameEn, parentId, mediaId, isActive, sortOrder | Parent must be active and valid; mediaId is READY or null. PATCH omission preserves parent/media and null clears them. |
| Brand | slug, name, isActive, sortOrder | Normalized name is server-managed. |
| Use-case tag | slug, nameAr, nameEn, categoryIds, isActive, sortOrder | Category references must be active and distinct. PATCH omission preserves associations; `[]` replaces them with none. |
| Offer | productId, titles, descriptions, priceUsdCents, startsAt, endsAt, isEnabled, isExclusive, sortOrder | productId is fixed after creation. Existing price, time-window and variant-family restrictions remain in force. |
| HERO/PROMO banner | kind, titles, subtitles, destination URL and labels, mediaId, isActive, sortOrder | Initial mediaId is required and must be READY. Existing destination and publication rules remain in force. |
| Service | slug, bilingual names and descriptions, short descriptions, highlights, workflowSteps, isFeatured, isActive, sortOrder, galleryConfiguration | Defaults inactive. Initial gallery contains distinct READY media IDs, ordered by array position, maximum five. PATCH also accepts owned image IDs. |

`id`, timestamps and `expectedUpdatedAt` are system/version fields; the version is required for PATCH only. On PATCH, omitted configurations preserve existing relations. `galleryConfiguration.items: []` or `attributeConfiguration.items: []` replaces that relation with an empty list; `laptopSpecs: null` removes the owned specification. Creating or editing an offer remains a separate operation with its own policy. `extraSpecs` is not an editable product input. All managed-media attachment writes use Serializable transactions and reject non-READY media; no media is deleted by detachment. Existing DELETE and historical snapshot rules remain unchanged. The pending LAP-113 production migration remains a separate release gate.

Example complete hidden simple product (`categoryId`, `brandId`, `mediaId` and tag/attribute IDs below are placeholders for existing records):

```json
{"nameAr":"منتج تجريبي","nameEn":"Example","priceUsdCents":12000,"categoryId":"550e8400-e29b-41d4-a716-446655440001","brandId":"550e8400-e29b-41d4-a716-446655440002","isActive":false,"condition":"NEW","stockStatus":"IN_STOCK","isFeatured":true,"useCaseTagIds":[],"laptopSpecs":{"processor":"Example CPU"},"galleryConfiguration":{"items":[{"mediaId":"550e8400-e29b-41d4-a716-446655440003","altAr":"صورة"}]},"attributeConfiguration":{"items":[{"nameAr":"اللون","valueAr":"أسود","sortOrder":0}]}}
```

Example hidden variant family; the image reference resolves inside the same transaction:

```json
{"nameAr":"منتج بخيارات","priceUsdCents":12000,"categoryId":"550e8400-e29b-41d4-a716-446655440001","brandId":"550e8400-e29b-41d4-a716-446655440002","isActive":false,"galleryConfiguration":{"items":[{"mediaId":"550e8400-e29b-41d4-a716-446655440003","altAr":"صورة"}]},"variantConfiguration":{"enabled":true,"axisName":"السعة","variants":[{"value":"64 GB","priceUsdCents":12000,"stockStatus":"ON_REQUEST","imageMediaId":"550e8400-e29b-41d4-a716-446655440003","sortOrder":0,"isActive":true}]}}
```

Example service with gallery:

```json
{"slug":"example-service","nameAr":"خدمة","nameEn":"Service","descriptionAr":"وصف","descriptionEn":"Description","isActive":false,"highlights":[{"titleAr":"ميزة","titleEn":"Benefit","descriptionAr":"","descriptionEn":""}],"workflowSteps":[{"titleAr":"خطوة","titleEn":"Step","descriptionAr":"وصف","descriptionEn":"Description"}],"galleryConfiguration":{"items":[{"mediaId":"550e8400-e29b-41d4-a716-446655440003","altAr":"صورة","altEn":"Image"}]}}
```

### Field-level rules and defaults

All editable keys below exist in both POST and PATCH. On PATCH an omitted key preserves its value and `id` plus `expectedUpdatedAt` are required. On POST IDs and timestamps are generated by the server. Unknown keys are rejected. Common slug format is lowercase ASCII words separated by hyphens, maximum 120; common `sortOrder` is an integer 0–10000.

| Resource and fields | Initial POST behavior and validation | Null / empty / relation behavior |
| --- | --- | --- |
| Product `sku`, `slug` | Optional SKU: 1–100 ASCII letters, digits, `_` or `-`, beginning alphanumeric; blank SKU is omitted. Missing SKU is generated. Missing slug becomes `product-` plus a normalized SKU. | Existing explicit values remain supported; unique conflicts are reported. |
| Product `nameAr`, `nameEn`, `descriptionAr`, `descriptionEn` | Arabic name required, max 200. Arabic description max 10000 and defaults to Arabic name. English name/description max 200/10000 and optional. | Empty English text normalizes to null; public/Admin bilingual display falls back to Arabic. Arabic input cannot be null or empty. |
| Product `categoryId`, `brandId` | Both required UUIDs referencing active records. | Null and inactive/missing references are rejected. |
| Product `priceUsdCents`, `condition`, `stockStatus` | Integer cents 0–100000000 required; condition defaults `NEW`, stock defaults `IN_STOCK` for simple products. | Variant stock is derived from active options; variant price is represented separately. No client currency conversion is accepted. |
| Product `isActive`, `isFeatured`, `isBestSeller`, `isNewArrival`, `sortOrder` | Simple product defaults active, merchandising flags false and order zero. New variant family must be inactive; explicitly setting true is invalid. | The later publication gate remains authoritative. |
| Product `useCaseTagIds` | Optional array of at most 20 distinct active UUIDs. | Omit or `[]` on create means no associations; PATCH omission preserves, `[]` clears. Null invalid. |
| Product `laptopSpecs` | Optional object with at least one of processor, memory, storage, display; each text field max 200. | Empty strings normalize to null; null means no specification on POST, deletes on PATCH; `{}` invalid. |
| Product `galleryConfiguration.items` | Optional ordered array of up to five distinct READY managed media IDs, each with optional Arabic/English alt up to 500. The first item is the cover. | Empty array means no gallery; null invalid. Existing ProductImage IDs are PATCH-only because they do not yet exist at POST. Existing media can be shared by different products; duplicates within one gallery are rejected. |
| Product `attributeConfiguration` | Optional `items` array (max 40) of definitionId/valueId UUID pairs or Arabic name/value plus optional English and required sortOrder. Name max 80, value max 160, order 0–10000. Duplicate definitions/normalized names are invalid. `createMissing` defaults true for existing text-client compatibility; false requires existing canonical entries. | Empty items mean no associations; null invalid. Initial association `id` is rejected; PATCH may use owned IDs. Foreign value/definition pairs and contradictory shared English identity are rejected. |
| Product `variantConfiguration` | Optional enabled single axis, axisName 1–80, 1–100 variants with value 1–120, integer price 0–100000000, status, sortOrder and active flag. At least one must be active; normalized values unique. Each optional `imageMediaId` must occur in initial gallery. | Existing variant/image IDs are PATCH-only. Initial `enabled:false` is omitted instead; initial variant family is hidden. |
| Category `slug`, `nameAr`, `nameEn`, `parentId`, `mediaId`, `sortOrder`, `isActive` | Slug and both names (1–200) required; parent must be an active valid hierarchy; media must be READY. Active defaults true, order zero. | Optional parent/media omitted or null means none on create; PATCH null clears and omission retains. |
| Brand `slug`, `name`, `sortOrder`, `isActive` | Slug and name (1–200) required; normalized name is generated. Active defaults true, order zero. | Name and slug cannot be null or empty. Brand descriptions/logo/website are not editable by these routes. |
| Use-case tag `slug`, `nameAr`, `nameEn`, `categoryIds`, `sortOrder`, `isActive` | Slug and both names (1–200) required; at most 100 distinct active category UUIDs. Active defaults true, order zero. | Omitted or `[]` means none on create; PATCH omission retains and `[]` clears; null invalid. |
| Offer `productId`, `titleAr`, `titleEn`, `descriptionAr`, `descriptionEn`, `priceUsdCents`, `startsAt`, `endsAt`, `isEnabled`, `isExclusive`, `sortOrder` | Product UUID, bilingual titles (1–200), integer cents 0–100000000 and offset timestamps required. Start precedes end, price must be below simple product price; enabled windows cannot overlap. Enabled/exclusive default false and order zero. | Descriptions nullable, 1–10000 when present. `productId` is immutable after creation; offers on variant families remain prohibited. |
| Banner `kind`, `titleAr`, `titleEn`, `subtitleAr`, `subtitleEn`, `destinationUrl`, `destinationLabelAr`, `destinationLabelEn`, `mediaId`, `isActive`, `sortOrder` | HERO/PROMO, bilingual titles 1–200 and READY media UUID required; max five HERO/two PROMO. Defaults inactive, order zero. Destinations restricted to `/`, `/catalog`, `/offers`, `/services`, `/contact`. | Subtitles nullable max 1000, labels nullable max 100, destination nullable; empty strings invalid. |
| Service `slug`, `nameAr`, `nameEn`, `descriptionAr`, `descriptionEn`, `shortDescriptionAr`, `shortDescriptionEn`, `highlights`, `workflowSteps`, `isFeatured`, `isActive`, `sortOrder`, `galleryConfiguration` | Slug, bilingual names (1–200) and descriptions (1–10000) required. Short text max 1000. Up to 20 validated bilingual highlights and 20 workflow steps. Gallery rules mirror product initial gallery. Defaults inactive, not featured, order zero. | Short descriptions nullable; structured arrays can be empty but not null. Omitted gallery preserves it on PATCH; empty items detach. |

Initial creation and subsequent mutations are authorized Admin operations, not public operations. Products, banners and services reference pre-existing managed assets; media upload is a separate controlled operation. No new endpoint is introduced. PostgreSQL schema fields not exposed by either write contract (including Product `extraSpecs` and taxonomy descriptions) are not newly editable. Product-level offers are separate records under the existing offer policy.

### LAP-115 local acceptance evidence

`scripts/admin-crud-postgres.test.mjs` starts an isolated local PostgreSQL instance and synthetic records. It exercises actual taxonomy POST/PATCH for category (parent/media set and clear), brand and tag (category connection/replacement); both banner kinds and offer POST/PATCH; actual service POST/PATCH including ordered bilingual gallery, structured content and stale version; product creation and PATCH with attributes, tags, laptop specs, merchandising and variant-to-image identity. It checks hidden product detail and catalog through the Customer route handlers, an active product while its creation transaction is paused, an injected image write rollback, missing/PENDING/DELETE_PENDING media rejection, and an invalid variant image. Existing parts of the same test cover DELETE references, historical inquiry snapshots, and concurrent serializable media attachment/deletion reservation. Separate isolated backend tests cover negative auth/origin, schema boundaries, legacy POST, PATCH/DELETE behavior, OpenAPI and generated Postman.

The PostgreSQL suite reports resource-specific subtests in addition to its parent test; a pass count alone is not proof of every individual field. It does not by itself prove exhaustive every-field database readback, a production deployment, or authenticated frontend acceptance. LAP-113 remains the production release prerequisite.

Managed-media attachment also verifies that the READY ledger record uses `pixel-store/prelaunch/<mediaId>` and that its HTTPS Cloudinary URL belongs to the configured `CLOUDINARY_CLOUD_NAME` and exact owned image path. The cloud name must therefore be configured wherever Admin media attachments run. Missing configuration, mismatched identity, another cloud and malformed or transformed URLs are rejected as invalid media/gallery references. This matches the existing managed-upload and deletion identity rules; it does not alter legacy images already attached to records.
