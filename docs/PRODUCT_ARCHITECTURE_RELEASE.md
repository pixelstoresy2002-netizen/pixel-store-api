> Production release record: all six migrations were applied and verified on Pixel-Store production; 24 products and zero customer requests were counted afterward. An isolated rehearsal and snapshot restore test were not performed. Recheck each target before a future deployment. The owner approved pre-launch variant publication on 2026-12-24; actual deployed flag state has not been independently verified. See [backend release readiness](BACKEND_RELEASE_READINESS.md).

# Product architecture release runbook

## Owner approvals before any change

Confirm the maintenance window, exact target, backup/recovery ownership, API deployment and frontend compatibility. The owner approved variant activation; a separate nonproduction environment is not required. Do not apply a database migration merely by deploying this repository.

## Current schema verification and isolated migration rehearsal

Follow [the isolated connection procedure](MIGRATION_REHEARSAL_CONNECTION.md)
on an owner-confirmed non-production Neon branch. The root `.env` may point to
production, so do not run bare Prisma migration commands for rehearsal:

```powershell
node scripts/migration-rehearsal.mjs preflight
node scripts/migration-rehearsal.mjs status
node scripts/migration-rehearsal.mjs deploy
node scripts/migration-rehearsal.mjs status
node scripts/migration-rehearsal.mjs diff
```

Verify the initial/account issuer migrations followed by variants, attributes, simplified product entry, and customer-request variant snapshots. Use synthetic data only. Pending migrations are forward-only: they add variant/attribute tables, make Product English fields nullable, and add nullable request snapshot columns. They preserve existing products, media, offers, auth tables, and request rows. Schedule DDL for a maintenance window; application rollback does not reverse migrations.

## Catalog behavior and verification limits

The catalog first reads bounded lightweight family candidates (identity, sort
fields, price/status, and variant price/status only), calculates representative
family price/status, filters/sorts/counts/pages those candidates, then loads
full category, image, specs, attribute, and variant-image relations only for
the selected page. The local release executes both stages and filter metadata in
a RepeatableRead transaction; real PostgreSQL concurrency testing is pending. PostgreSQL performs visibility, taxonomy, search, use-case,
offer, and attribute relation filtering; family price/availability remains in
application memory because Prisma cannot express the filtered aggregate with
the required simple-product fallback. At more than 10,000 matching families the
API fails closed rather than returning inaccurate pagination. Before a large
catalog launch, validate an indexed PostgreSQL aggregate-query replacement in
an isolated database; mocked tests do not prove PostgreSQL plans or locks.

An older API can read the migrated schema while English fields remain non-null.
It is not safe to roll back to an older Prisma/API build after new products with
null English fields are created, even though the new public DTO has Arabic
fallback. Deploy the new API before allowing null-English product creation.

## Pending Admin API release

The local Admin API release adds atomic hidden variant-product creation and paginated protected attribute references with ID-based association writes. These capabilities require deployment before frontend use. Existing text-based attribute requests retain missing-record creation by default; `createMissing:false` rejects missing text. A conflicting nonempty English definition label blocks creating a new value under an existing definition. The local release additionally requires the unapplied `20261224000000_add_managed_media` forward migration before media-enabled code is deployed. The owner approved pre-launch activation; retain the gate and verify frontend compatibility and actual deployment state.

## Production sequence

1. Confirm backup/recovery ownership and production migration status.
2. Check the exact target's migration history. Apply only migrations reported pending, using an authorized direct connection and the reviewed release procedure; never blindly rerun against an assumed target.
3. Deploy the API with the owner-approved publication setting only after reviewing target, backup and release compatibility.
4. Perform read-only `/api/health`, `/openapi.json`, catalog, simple-detail, Admin-auth, and Admin-request smoke tests.
5. Deploy Customer LAP-94/95 and Admin LAP-96/97 versions that understand additive fields.
6. Verify `PIXEL_STORE_VARIANT_PUBLICATION=enabled` in the intended Vercel production configuration and verify public behavior. The owner has approved activation; access is currently unavailable.

Turning the switch off later blocks new publication mutations; it does not unpublish already-public variant families. It is not a substitute for authorization, offer checks, valid variants, or compatible frontend releases.

## Git, Vercel, and incident recovery

Commit by concern: public reads/OpenAPI, variants/attributes, simplified entry, then inquiry snapshots/release docs. Never stage `.env`, generated Prisma output, `.next`, or dependencies. Use a preview deployment first. For an incident, remove the publication setting and roll back application deployment while retaining the forward-only schema. Any database correction needs a new reviewed migration; never reset or reseed production.

A second local-only forward migration, `20261224010000_add_inquiry_attempt_guard`, must be applied and verified after ManagedMedia before deploying the inquiry guard. Real PostgreSQL concurrency tests are still pending.
