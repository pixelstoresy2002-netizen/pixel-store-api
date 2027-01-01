# Admin integration handoff — deployed pre-launch API

**Local corrective release pending deployment:** complete resource coverage,
DELETE payloads, authorization, reference conflicts, media recovery and the
inquiry detail endpoint are documented in [ADMIN_CRUD_COVERAGE.md](ADMIN_CRUD_COVERAGE.md).
The deployed contract remains authoritative until the owner deploys this release.

On 2026-12-26, the deployed custom domain's [version endpoint](https://api.pixelstoreonline.com/api/version) reported `3aac5d78c763e7a0d5a36015e32cdd0285644aed`; all eight migrations were previously applied. The authoritative contracts are [OpenAPI](https://api.pixelstoreonline.com/openapi.json), [read-only Swagger](https://api.pixelstoreonline.com/docs), and [Postman](https://api.pixelstoreonline.com/postman-collection.json). See [LAP102_INTEGRATION_HANDOFF.md](LAP102_INTEGRATION_HANDOFF.md) for verified populated data and actual IDs.

Use Better Auth allowlisted sessions and `credentials: include`; Admin mutations require the genuine allowed browser Origin. Handle 401/403, validation errors and optimistic concurrency 409 without exposing session material. An owner-operated isolated browser authenticated and passed a protected Admin read and the scoped request-update checks described below. The existing-media replay did not establish fresh provider-upload acceptance; direct LAP-102 provisioning is separate from authenticated Admin API acceptance.

Protected contracts include product, attribute, customer-request, taxonomy, offer, banner, service, settings, analytics and media operations documented in OpenAPI. Product variant creation is atomic and hidden; public variant behavior was verified with three temporary families. Product attribute and gallery configurations are complete replacements when supplied; omission preserves associations. Preserve `extraSpecs` and omitted variants, supply `expectedUpdatedAt`, and reload after conflict. Media accepts one PNG, JPEG or WebP up to 3 MiB; a UUID `Idempotency-Key` with the identical bytes returns a 200 replay, a new upload returns 201, and conflict/pending requires reconciliation. Attach only READY media; unlinking does not delete its Cloudinary asset.

The LAP-102 data and illustrations are explicitly temporary; do not present test offers as commercial prices. The 15 approved media already exist and must not be uploaded again. The owner-operated acceptance sequence in [PRELAUNCH_OWNER_ACCEPTANCE.md](PRELAUNCH_OWNER_ACCEPTANCE.md) completed: Admin GET 200, existing-media replay 200, two synthetic request PATCH operations 200, and immutable snapshots verified. This did not exercise a fresh authenticated provider upload. Two marked CANCELLED synthetic records are retained and must never be contacted. Backups remain sensitive and restoration is untested.

## LAP-115 local create contract (not yet deployed)

Complete product and service data, including READY managed-media galleries, can be submitted in the initial POST. For a variant's initial image, use `imageMediaId` matching a `galleryConfiguration.items[].mediaId`; do not send a not-yet-created ProductImage ID. Variant families must be created hidden. Product attribute configuration accepts existing definition/value IDs or the legacy text mode; initial product-association IDs are invalid. Later PATCH requests still require `expectedUpdatedAt`. See [field-level parity and examples](ADMIN_CRUD_COVERAGE.md#lap-115-initial-createedit-field-parity-local-awaiting-release). Availability in production requires the separately gated release, including LAP-113.

Media attachment validates the configured Cloudinary cloud, the server-owned ledger identity and the canonical image URL in addition to READY status. An absent `CLOUDINARY_CLOUD_NAME` or a foreign/malformed media identity causes `INVALID_GALLERY` for product/service galleries or `INVALID_MEDIA` for category/banner images. Existing attached legacy images remain readable.
