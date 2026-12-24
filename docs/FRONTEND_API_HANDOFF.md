# Frontend API handoff

The hidden variant POST and Admin attribute-reference/ID contracts below are part of the local release and require backend deployment before production use. Existing production continues to serve its deployed contract until then.

The API origin is `https://api.pixelstoreonline.com`. Use the backend for data and pricing; frontends do not connect to the database. Interactive reference and machine contract are at `/docs` and `/openapi.json`; the generated Postman collection is at `/postman-collection.json`.

The local release adds `GET /api/version`, a static build-time `{commit,source}` response. `commit` is the full Vercel-provided Git SHA, or null if unavailable; `source` is `VERCEL_GIT_COMMIT_SHA`. After deployment, compare the custom-domain response with the expected release SHA and provider deployment metadata. This endpoint is not yet deployed.

Public reads and inquiry submission need no Admin session. Most API successes are `{ "requestId": "…", "data": … }`; errors are `{ "requestId": "…", "error": { "code": "…", "message": "…" } }`. `/api/health` returns `{ "status": "ok" }`; Better Auth responses follow its own contract. Handle 400 validation, 401 session, 403 origin/access, 404 missing, 409 conflict, and 503 unavailable. Browser clients use `credentials: 'include'` for Admin. The backend must allow the exact browser origin in its CORS and Admin origin configuration; mutations also check the Admin origin. Better Auth uses an HttpOnly cookie and an allowlisted Admin email, not a bearer token.

## Admin

`GET /api/auth/get-session` reads the current Better Auth session. `GET /api/admin/products` supports `page`, `limit` (default 20, maximum 50), `q`, `categoryId`, `brandId`, `condition`, `active`, `sort`, `order`, and `includeReferences=true`. Sort fields are `updatedAt`, `createdAt`, `priceUsd`, `name`, and `sku`. The result contains `items`, `pagination`, and optional `references`.

`POST /api/admin/products` requires `slug`, `nameAr`, integer `priceUsdCents`, `categoryId`, and `brandId`. `sku` is optional and generated when omitted. `nameEn` and `descriptionEn` may be omitted or null; omitted `descriptionAr` defaults to the Arabic name. Use reference UUIDs returned by the API:

```json
{"slug":"sample-product","nameAr":"منتج","priceUsdCents":12500,"categoryId":"11111111-1111-4111-8111-111111111111","brandId":"22222222-2222-4222-8222-222222222222"}
```

For a new variant product, submit the configuration in the initial POST. Product and variants are created atomically with `isActive: false`; the existing simple POST stays unchanged. Initial values cannot contain IDs or image IDs, and at least one must be active. Use actual active reference IDs:

```json
{
  "slug": "sample-variant-product",
  "nameAr": "منتج متعدد الخيارات",
  "priceUsdCents": 1000,
  "categoryId": "11111111-1111-4111-8111-111111111111",
  "brandId": "22222222-2222-4222-8222-222222222222",
  "variantConfiguration": {
    "enabled": true,
    "axisName": "Capacity",
    "variants": [{ "value": "64 GB", "priceUsdCents": 1000, "stockStatus": "ON_REQUEST", "sortOrder": 0, "isActive": true }]
  }
}
```

To change the draft, use its returned product ID, variant ID and latest `updatedAt` as `expectedUpdatedAt`:

```json
{
  "id": "33333333-3333-4333-8333-333333333333",
  "expectedUpdatedAt": "2026-12-14T10:00:00.000Z",
  "variantConfiguration": {
    "enabled": true,
    "axisName": "Capacity",
    "variants": [{ "id": "44444444-4444-4444-8444-444444444444", "value": "64 GB", "priceUsdCents": 1100, "stockStatus": "IN_STOCK", "sortOrder": 0, "isActive": true }]
  }
}
```

These IDs and timestamp are placeholders. Do not publish while the variant release gate is disabled; a visibility PATCH is rejected with `VARIANT_PUBLIC_RELEASE_REQUIRED`. See the variants guide for image ownership and offer restrictions.

`PATCH /api/admin/products` requires product `id`, the returned `expectedUpdatedAt`, and at least one editable field. The local release accepts USD-cent product price, merchandising flags/order, and `useCaseTagIds` as a complete list of active tag UUIDs (`[]` clears, omission preserves); it rejects a price that would invalidate any enabled offer with `409 PRODUCT_OFFER_PRICE_CONFLICT`. Publishing with an inactive category or brand is rejected. `variantConfiguration` replaces the single-axis configuration; each value has `value`, `priceUsdCents`, `stockStatus`, `sortOrder`, `isActive`, optional existing `id` and optional product-owned `imageId`. Load selectable canonical pairs from protected `GET /api/admin/attributes?page=1&limit=20` and paginate through `data.pagination.totalPages`; each pair has `definitionId`, `valueId`, and nullable-English `name`/`value`. `attributeConfiguration.items` is the complete list of `{definitionId,valueId,sortOrder,id?}` associations (maximum 40); preserve association IDs when editing. Omit the configuration to retain it, or send `items: []` to remove all. For compatibility, text-based items create missing shared records when `createMissing` is omitted or true; set it to false to reject missing references. Existing canonical translations are not updated; a conflicting English definition label prevents creation of a new value. Product POST does not accept attributes. `extraSpecs` and variants remain unchanged when omitted. See [product variants](PRODUCT_VARIANTS.md) and [attributes](PRODUCT_ATTRIBUTES.md). Conflicts require refresh; 400 `INVALID_VARIANT` or `INVALID_ATTRIBUTE`, 404 `INVALID_VARIANT_IMAGE`, and 409 publication/offer/disable conflicts are possible. The owner approved pre-launch activation on 2026-12-24; actual production configuration has not been verified or changed in this workspace. The gate and validation remain in code.

The local release adds `GET /api/admin/settings` and `PATCH /api/admin/settings`. The read returns `{requestId,data:{item}}` with the existing singleton's `id`, `updatedAt`, bilingual store name/descriptions, positive integer `usdToSypRate`, nullable phone/WhatsApp/email/addresses/social URLs, and timestamps. PATCH supplies `id`, `expectedUpdatedAt`, and at least one editable field; nullable fields can be cleared with null. Social URLs must use HTTP(S). A missing settings record gives `404 SETTINGS_NOT_FOUND`; multiple records or a stale version give `409 SETTINGS_CONFLICT`. The endpoint does not create a singleton. Updating the rate does not alter historical request snapshots. Both operations require Admin authorization; PATCH also requires an allowed origin. No live values are invented or changed by this implementation.

The local release adds protected `GET /api/admin/analytics`, returning `{requestId,data:{products:{total,active},customerRequests:{total,byStatus:{NEW,CONTACTED,IN_PROGRESS,COMPLETED,CANCELLED}},offers:{active},services:{active},asOf}}`. Product active means the product's own `isActive`; an active offer is enabled and within its start-inclusive/end-exclusive window, even if its product is hidden or its price invalid; an active service has `isActive:true`. Counts are aggregate data, not revenue or customer details. The endpoint is not yet deployed.

`GET /api/admin/customer-requests` accepts `page`, `limit`, `status`, and `q`. Historical `variant` is null for simple products or `{id, axisName, value}` from the stored snapshot. `usdPriceCentsSnapshot`, `usdRateSnapshot`, and string `sypPriceSnapshot` are historical values. `PATCH` requires `id`, `expectedUpdatedAt`, and `status` and/or `adminNotes`; it preserves snapshots. Handle 409 `REQUEST_CONFLICT` by refreshing.

The local release adds `GET /api/admin/taxonomy/{kind}` where kind is `categories`, `brands` or `use-case-tags`. It requires Admin authorization, includes inactive records unless filtered by `active=true|false`, and accepts `q`, `page`, and `limit` (default 20, maximum 50). Results include stable IDs, ordering, timestamps and relation counts; categories also include parentId. Sort is sortOrder then ID. The local release also adds `POST` and `PATCH /api/admin/taxonomy/{kind}`. Categories/tags require bilingual names and brands use one name; all require a slug on creation. PATCH requires id and expectedUpdatedAt. Set isActive false to archive only when the record has no product, child or category/tag links; linked records return TAXONOMY_REFERENCED. Category parents must be active and cannot form a cycle. Duplicate or concurrent writes return TAXONOMY_CONFLICT. Tag category associations are editable via categoryIds as described below. A category accepts `mediaId` for a READY managed asset, or null to detach. The local release adds `GET/POST /api/admin/media` and protected `GET/POST/PATCH /api/admin/banners`; these require the unapplied ManagedMedia migration before deployment. Taxonomy/product concurrency requires a real PostgreSQL rehearsal. The local release adds protected `GET`, `POST` and `PATCH /api/admin/offers`. GET supports `q`, `state`, `page` and `limit`; state is derived as DISABLED, SCHEDULED, ACTIVE or EXPIRED using server time with inclusive start and exclusive end. POST requires productId, Arabic/English titles, USD-cent price and start/end timestamps; it defaults to disabled. PATCH requires id and expectedUpdatedAt; set isEnabled false to disable. Enabled windows cannot overlap, and product-level offers cannot be enabled for variants. Price must be below the product base price; invalid legacy offers can be disabled without editing them. Handle INVALID_OFFER, OFFER_OVERLAP, VARIANT_OFFER_CONFLICT and OFFER_CONFLICT. These routes need an isolated PostgreSQL concurrency rehearsal before release. The public offers section filters invalid discounts after its first 100 eligible rows, so legacy invalid records can temporarily reduce the number returned. The local release adds protected `GET`, `POST` and `PATCH /api/admin/services`: GET supports `q`, `active`, `page` and `limit`; POST requires slug, nameAr/nameEn and descriptionAr/descriptionEn and creates inactive by default; PATCH requires id and expectedUpdatedAt and can archive by setting isActive false. Up to 20 bilingual highlights and workflow steps are accepted with their existing structured validators. Product and service PATCH accept `galleryConfiguration.items`: a complete ordered list of up to five owned existing image IDs or READY managed media IDs. Omit to preserve; [] detaches, and removing an image referenced by any variant is rejected. No Cloudinary asset is physically deleted. Handle 400 validation, 404 SERVICE_NOT_FOUND and 409 SERVICE_CONFLICT. Authenticated Admin integration still needs validation with an existing session.

## Customer

`GET /api/catalog` returns `items`, `pagination`, and `attributeFilters`. It supports `q`, `page`, `limit` (default 24, maximum 100), category, subcategory, repeated `brand`, `condition`, `availability`, `useCase`, USD price bounds, `bestSeller=1`, `newArrival=1`, `onlyOffers=1`, and `sort=price-asc|price-desc|newest`. Default ordering is featured. Repeat `attribute=definitionUUID:valueUUID`: values within one definition are ORed and different definitions are ANDed.

`GET /api/products/{slug}` returns the family and `variantSelection`. Representative price is the lowest active requestable variant, including `ON_REQUEST`; if none is requestable it is the lowest active price and the family is unavailable. Archived values are excluded. The default is the first requestable variant by configured ordering; variant images fall back to the gallery. Simple products need no selection. English product text falls back to Arabic when absent. See [public variant contract](VARIANT_PUBLIC_AND_INQUIRY_CONTRACT.md).

`POST /api/customer-interest` requires `productId`, `customerName`, `customerPhone`, and `note`; `variantId` is required for variant families and invalid for simple products. The success data contains `status`, authoritative `priceUsdCents`, and selected `variantId` when applicable. The server computes the exchange rate and immutable snapshots; client values cannot override them. Handle 400 `VARIANT_SELECTION_REQUIRED` or `INVALID_VARIANT_SELECTION`, 409 `VARIANT_UNAVAILABLE` or `DUPLICATE_REQUEST`, and 404 `PRODUCT_UNAVAILABLE`.

`GET /api/content` accepts repeated `section` values: `catalog`, `homepage`, `offers`, `services`, `settings`; omitted sections return all. `GET /api/services/{slug}` reads an active service. Public reads, docs and unauthenticated session handling passed production smoke tests; frontend integration itself remains to be completed and tested.

The catalog fails closed above 10,000 matching families. In the local release, its two query stages and attribute filter metadata use one RepeatableRead snapshot; real PostgreSQL concurrency verification remains pending. All six production migrations were applied and verified, but no isolated rehearsal or snapshot restore test was performed.

## Managed media and pre-launch release (local only)

`POST /api/admin/media` uses `multipart/form-data` with exactly one `file`: JPEG, PNG or WebP, maximum 3 MiB; the server checks its MIME and signature. An approved Admin session and allowed browser origin are required. `GET /api/admin/media?page=1&limit=20` returns the ownership ledger. The backend selects the Cloudinary public ID; clients cannot submit remote URLs or public IDs. The server needs `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`. A `PENDING` ledger record remains when upload success cannot be confirmed; inspect and reconcile it before retrying. Do not delete remote assets based only on an unlink. A cloud-only application transport upload has been verified; the protected Admin upload and database ledger have not yet been verified end to end. Existing image paths remain intact.

`GET/POST/PATCH /api/admin/banners` manages HERO/PROMO with maximum 5/2 total records including archived, READY managed image IDs and optimistic concurrency. New banners default inactive. Supported new destinations are `/`, `/catalog`, `/offers`, `/services`, and `/contact`; other destinations are rejected. Static product/service destination management is not implemented.

The local `20261224000000_add_managed_media` migration is not applied. Verify target and backup and apply the reviewed migration before deploying code that reads this table. The owner approved `PIXEL_STORE_VARIANT_PUBLICATION=enabled`; actual Vercel configuration and active deployment identity remain unverified.


### Local-only taxonomy association update

`GET /api/admin/taxonomy/use-case-tags` includes `categoryIds` per tag. Protected tag POST/PATCH accepts up to 100 distinct active category UUIDs in `categoryIds`. PATCH replaces the full association set; omit it to preserve associations, or pass `[]` to unlink all. This does not alter product tags or structured attributes. `expectedUpdatedAt` is required on PATCH. Missing or inactive categories return `400 INVALID_CATEGORIES`; duplicates fail validation. This contract is local-only until deployment and has not been tested against PostgreSQL.


### Local-only inquiry safety update

The unreleased API bounds request bodies to 8192 bytes (`413 REQUEST_TOO_LARGE`). The 45-second duplicate check uses normalized phone, product, and selected variant (null for simple products). A PostgreSQL-backed guard serializes attempts per normalized phone and limits that phone to 10 attempts per fixed 15-minute window beginning with the first attempt; further attempts return `429 RATE_LIMITED` and `Retry-After: 900`. A phone-based limit does not prevent callers from varying phone numbers; no distributed IP limit is claimed. Guard keys are HMACs using the server secret, not plain phone values; bounded opportunistic cleanup removes old guard rows, never customer requests. These changes and the additive migration are local only, not deployed or tested on real PostgreSQL.

### Local-only laptop specifications

Admin product DTOs include `laptopSpecs`: null or `{processor,memory,storage,display}` with nullable strings. Product PATCH accepts `laptopSpecs` as a partial field update (blank strings normalize to null); omit to preserve all, or send null to remove the product-owned specification. It requires `expectedUpdatedAt` and is atomic with other changes; legacy `extraSpecs`, attributes and variants are untouched when omitted. The change is local only and has not had real PostgreSQL acceptance.
