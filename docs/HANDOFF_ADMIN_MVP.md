# Admin integration handoff — pre-launch

Status: local implementation only; no deployment or real database/provider integration has been verified. Existing product and attribute endpoints remain supported. Use https://api.pixelstoreonline.com/docs and the deployed /openapi.json after verifying the release identity; local authoritative details are in FRONTEND_API_HANDOFF.md.

Use Better Auth allowlisted cookie sessions with `credentials: include`; mutation requests require an allowed Admin Origin. Handle 401, 403, validation failures and 409 concurrency conflicts without exposing secrets. Do not weaken cookie policy.

Local additions: protected `/api/admin/taxonomy/{kind}` GET/POST/PATCH (`categories`, `brands`, `use-case-tags`); `/api/admin/services`, `/api/admin/offers`, `/api/admin/banners` GET/POST/PATCH; `/api/admin/settings` GET/PATCH; `/api/admin/analytics` GET; `/api/admin/media` GET/POST. Existing `/api/admin/products`, `/api/admin/attributes` and `/api/admin/customer-requests` remain. Inspect the OpenAPI for exact request/response shapes. Use expectedUpdatedAt on supported mutations, react to conflicts with a reload, and archive rather than delete.

Product PATCH can replace tag associations and product gallery; service PATCH can replace its gallery. Omitted configuration preserves existing associations, [] removes them, and deleting a variant-referenced product image is rejected. Media POST accepts one PNG, JPEG or WebP up to 3 MiB and optional UUID `Idempotency-Key`. Reuse a key only with the identical file; 200 means replay, 201 means created, 409 means different content, and PENDING requires operator reconciliation. Attach only READY managed assets. Category media uses mediaId; banners require READY images. No asset is physically deleted by unlinking.

Variant creation remains atomic and hidden; later publishing must pass the existing gate and validation. The owner has approved enabling the flag, but its actual deployed state is unknown. Attribute item associations replace the full set; omission preserves them and extraSpecs/variants.

Release dependency: unapplied ManagedMedia migration, validated production target/backup and owner-controlled deployment; Cloudinary environment variables must be configured server-side and the real upload path accepted. No actual Cloudinary uploads or PostgreSQL concurrency checks were performed.

Local-only taxonomy addition: tag list includes `categoryIds`; tag POST/PATCH accepts complete `categoryIds` replacement, `[]` clears, omission preserves, inactive/unknown IDs fail with `INVALID_CATEGORIES`. Product tags remain independent.

Local-only product PATCH can partially update `laptopSpecs` processor/memory/storage/display; omission preserves and null removes the product-owned specification. Existing legacy specifications are unchanged.

This is a consolidated internal draft for owner review, not a message to send while the backend package remains unpublished. Cloud-only upload was verified for a generated test image, but ManagedMedia API and PostgreSQL record/attachment remain unverified. The local package requires migrations `20261224000000_add_managed_media` then `20261224010000_add_inquiry_attempt_guard`, reviewed recovery and owner-controlled deployment. Better Auth was updated locally; existing Admin login and session must be verified after release. Do not infer actual Vercel flag or deployment SHA from this draft.
