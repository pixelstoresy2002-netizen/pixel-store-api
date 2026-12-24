# MVP data and media readiness

## Source inventory (2026-12-24)

Six catalog PDFs are present in `C:/Users/Qualiflow/Downloads`: A4tech Gaming Products (2 pages), Razer (1), Redragon (3), SanDisk (4), Xiaomi/Redmi (2), and Others (1). All have extractable text. The Redragon first page was visually inspected: it lists models and specifications. These are candidate source documents, not proof of owner approval of current stock, prices, image rights or public publication. Exact rows have not been reconciled into a production manifest. Source PDFs remain outside Git.

`prisma/seed.ts` and `prisma/seed-data.ts` contain prototype data and a direct `DATABASE_URL` seed. Do not run the seed against production or an unverified target. The Customer repository contains frontend fixtures/assets; their legal ownership and current business accuracy have not been established. The previously observed 24 production products and zero requests are historical counts, not a new database observation.

## Prepared local fixture

`data/mvp-demo-manifest.json` is explicitly synthetic and incomplete: two categories, one brand, one use-case tag, two fictional products (one simple and one variant family), and zero images. UUIDs are placeholders, not foreign keys. It has no settings, offers, banners, services or inquiries yet. `node --experimental-strip-types scripts/validate-mvp-manifest.mjs --dry-run` validates product payloads with the production creation schema, checks demo-only identities and duplicate slugs, and prints counts. It does not connect to any database or apply records; `--apply` is rejected. It is a validator, not a production-ready provisioning tool. Production approval is not implied by passing it.

No approved real content manifest, image ownership manifest, Cloudinary upload or database population has been completed. No target was populated in this task. Local PostgreSQL/Docker tooling was not found on PATH; no isolated target has been identified or authorized.

## Required before actual population

1. Reconcile source rows, categories, variants and product descriptions with the owner; obtain current approved prices, availability, offers and dates. Do not infer prices from examples.
2. Obtain verified store contact details and exchange rate, plus licensed product images, service content and banner destinations. Record provenance and Cloudinary ownership; no media has yet been uploaded.
3. Implement and review a create-only, idempotent provisioner with target verification, relation resolution, explicit conflict reporting and no overwrite/delete. Expand fixtures for the remaining workflows and verify them against an approved disposable target.
4. For production, separately verify the exact target, current backup/recovery readiness, migration history and a reviewed dry-run. Obtain specific authorization for the exact approved records and media before writing. Never apply synthetic inquiries or reset, seed or delete live data.
