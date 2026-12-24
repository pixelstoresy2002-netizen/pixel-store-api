# MVP data and media readiness

## Source inventory (2026-12-24)

Six catalog PDFs are present in `C:/Users/Qualiflow/Downloads`: A4tech Gaming Products (2 pages), Razer (1), Redragon (3), SanDisk (4), Xiaomi/Redmi (2), and Others (1). All have extractable text. The Redragon first page was visually inspected: it lists models and specifications. These are candidate source documents, not proof of owner approval of current stock, prices, image rights or public publication. Exact rows have not been reconciled into a production manifest. Source PDFs remain outside Git.

`prisma/seed.ts` and `prisma/seed-data.ts` contain prototype data and a direct `DATABASE_URL` seed. Do not run the seed against production or an unverified target. The Customer repository contains frontend fixtures/assets; their legal ownership and current business accuracy have not been established. The previously observed 24 production products and zero requests are historical counts, not a new database observation.

## Prepared local fixture

`data/mvp-demo-manifest.json` is explicitly synthetic and incomplete: two categories, one brand, one use-case tag, two fictional products (one simple and one variant family), and zero images. UUIDs are placeholders, not foreign keys. It has no settings, offers, banners, services or inquiries yet. `node --experimental-strip-types scripts/validate-mvp-manifest.mjs --dry-run` validates product payloads with the production creation schema, checks demo-only identities and duplicate slugs, and prints counts. It does not connect to any database or apply records; `--apply` is rejected. It is a validator, not a production-ready provisioning tool. Production approval is not implied by passing it.

No approved real content manifest, catalog-image ownership manifest or database population has been completed. A later controlled test-only Cloudinary upload is recorded below. No target was populated in this task. Local PostgreSQL/Docker tooling was not found on PATH; no isolated target has been identified or authorized.

## Required before actual population

1. Reconcile source rows, categories, variants and product descriptions with the owner; obtain current approved prices, availability, offers and dates. Do not infer prices from examples.
2. Obtain verified store contact details and exchange rate, plus licensed product images, service content and banner destinations. Record provenance and Cloudinary ownership; no media has yet been uploaded.
3. Implement and review a create-only, idempotent provisioner with target verification, relation resolution, explicit conflict reporting and no overwrite/delete. Expand fixtures for the remaining workflows and verify them against an approved disposable target.
4. For production, separately verify the exact target, current backup/recovery readiness, migration history and a reviewed dry-run. Obtain specific authorization for the exact approved records and media before writing. Controlled pre-launch synthetic inquiries are permitted only under the recorded acceptance plan after verifying target, backup and exact scope; do not fabricate historical customers or reset, seed or delete live data.
## Owner-approved pre-launch plan

`data/prelaunch-planned-manifest.json` records a small proposed temporary dataset: one Redragon G712 model identified in the Redragon PDF with provisional price/availability, one explicitly fictional demo variant family with three availability states, a planned structured attribute and a not-yet-dated offer. Existing observed category/brand IDs are included only as references to reverify. No media, banners or customer histories are invented. It is a reviewable plan, **not applied**; the apply utility remains unimplemented. Offer dates, licensed assets, backup/target verification and an idempotent operation plan remain outstanding. The owner approved temporary pre-launch content and variant activation, but neither data population nor actual flag state is confirmed.

## Read-only Neon confirmation (2026-12-24)

Neon independently confirmed the exact target in the plan and its database. The current database has 24 products, 20 categories, 11 brands, 4 use-case tags, 3 services, and no structured attribute definitions/values, variants, offers, banners or customer requests. The planned `accessories` category and `redragon` brand IDs match active records; the proposed demo brand and product slugs are absent at observation. These facts expire; recheck in the apply transaction. A manual snapshot from 2026-12-22 remains listed, but restore has not been tested and its sufficiency for a later write must be established. No data was provisioned.

## Cloudinary connectivity test (cloud-only execution verified)

The owner identified cloud `eg8a5nuc`. Set server-only `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in local `.env` and Vercel Production; never put a secret in Git or a `NEXT_PUBLIC_` variable. From the backend repository, `node --experimental-strip-types scripts/cloudinary-connectivity.mjs --upload-test` reads only the local `.env`, requires that exact cloud name, creates a single server-generated 1×1 PNG in `pixel-store/prelaunch/`, and verifies public delivery. It uses the real upload core/transport but an isolated test receipt, not the Admin API or database.

Before the upload the script creates an ignored `.env.cloudinary-test-<uuid>.json` receipt recording the public ID and PENDING state; a confirmed upload records READY and the URL. Retain it for reconciliation. A failed/uncertain provider response may still have created an asset; do not blindly retry or delete. No production database migration, Cloudinary cleanup, asset attachment, or deployment is performed by this command. Real catalog images still require appropriate rights, managed-media persistence, and separate end-to-end verification.

Cloudinary connector read-only access was subsequently confirmed against `eg8a5nuc`; an existing sample asset returned HTTP 200. That sample is not approved catalog media. The connector's access does not populate or validate the application's `.env` or Vercel environment; one controlled upload was subsequently verified as described in BACKEND_MVP_PROGRESS.md.

A generated test-only 1×1 PNG was uploaded to `pixel-store/prelaunch/7fdb8226-f7df-472f-9736-0d6ff528bf0d` and its public delivery returned HTTP 200. It is not catalog media; retain for reconciliation. No ManagedMedia row or attachment was created.
