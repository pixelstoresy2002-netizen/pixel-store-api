# Candidate technical release selection — review only

This list identifies the independently built technical candidate, not authorization to commit, push, migrate or deploy. It is relative to `main` at `61b5733c001b5ac064149015b334229aaf173420`, which already contains four local commits ahead of `origin/main`. Recheck HEAD and the complete diff before use. Those four commits and every selected file travel together on push.

The current working `package.json` and `scripts/admin-crud-postgres.test.mjs` include unapproved catalog/asset fixtures. Keep them, the working demo manifest, and their related test edits unselected; the release keeps their existing HEAD versions. Because that `package.json` does not include the new isolated recovery and source-guard tests in its default test command, run the focused tests explicitly as well. Existing fixture data already tracked in the four-commit baseline is not removed by this selection.

## Explicit working-tree files to select

```text
.env.example
docs/ADMIN_CRUD_COVERAGE.md
docs/BACKEND_WRAP_UP_STATUS.md
docs/DEPENDENCY_SECURITY.md
docs/FRONTEND_API_HANDOFF.md
docs/HANDOFF_ADMIN_MVP.md
docs/HANDOFF_CUSTOMER_MVP.md
docs/MANAGED_MEDIA_V2.md
docs/TECHNICAL_RELEASE_SELECTION.md
prisma/schema.prisma
prisma/migrations/20261229000000_shared_media_content_identity/migration.sql
scripts/inquiry-postgres.integration.test.mjs
scripts/reconcile-managed-media.mjs
scripts/reconcile-managed-media.test.mjs
scripts/legacy-media-dry-run.mjs
scripts/legacy-media-dry-run.test.mjs
scripts/v10-media-recovery-postgres.test.mjs
scripts/v10-media-recovery-worker.mjs
scripts/v9-inquiry-postgres.test.mjs
src/app/api/admin/media/route.ts
src/app/api/customer-interest/route.ts
src/lib/customer-interest-guard.test.ts
src/lib/customer-interest-route.test.ts
src/lib/customer-interest.ts
src/lib/inquiry-source.ts
src/lib/inquiry-source.test.ts
src/lib/data/admin-media-paths.test.ts
src/lib/data/admin-offer-core.test.ts
src/lib/data/admin-offer-core.ts
src/lib/data/media-reservation.ts
src/lib/media-upload-core.test.ts
src/lib/media-upload-core.ts
src/lib/media-reconciliation-core.ts
src/lib/media-reconciliation-core.test.ts
src/lib/openapi.ts
src/lib/postman-collection.test.ts
```

The `20261228000000_add_media_delete_pending` migration is already in a local commit and is not an uncommitted file to select. Both migrations remain subject to the separate LAP-113 production gate.

## Keep unselected

Leave `package.json`, `scripts/admin-crud-postgres.test.mjs`, `scripts/validate-mvp-manifest.test.mjs`, `data/mvp-demo-manifest.json`, all untracked `data/` review content and `data/reference-assets/`, catalog/review/provisioning scripts, preview HTML and catalog planning documents unselected. Do not select `.env`, secrets, credentials, local PostgreSQL files, database archives, logs, receipts, `.next`, `node_modules` or generated Prisma Client. Do not delete the excluded local work. No `git add .` or `git add -A`.

Suggested commit message after all gates pass: `feat(admin-api): add managed media identity and safe reuse`.

## Verification and release gates

Review every selected diff in GitHub Desktop, including security and contract changes. A fresh temporary HEAD-plus-36-file selection, with no external node_modules junction, passed `npm ci --no-fund --no-audit`, Prisma validation and generation, TypeScript, ESLint, and the project's `npm run build`. The package and lockfile matched HEAD before and after installation. The same clean-install selection passed 192 default Backend tests, eight additional focused tests and 13 OpenAPI/Postman tests. The earlier isolated selected-tree PostgreSQL run passed six Admin and independent-process recovery cases plus one inquiry case. The first earlier attempted build failed because Turbopack rejected an external junction; the successful fresh directory did not touch it. npm warned that install-script approval was not configured for Prisma engines, Prisma and esbuild; generation and build nevertheless succeeded. Tests using local files are not proof of live Cloudinary or production recovery.

Keeping the modified `scripts/admin-crud-postgres.test.mjs` out also leaves its additional real multipart media-route and catalog-fixture regression cases in the local working tree rather than in this candidate. The existing HEAD Admin test and selected dedicated recovery test were run; this selection must not be described as carrying all expanded Admin PostgreSQL test cases. The new focused tests are not included in the retained default `test:backend` script and must be run explicitly.

The two pending media migrations require an explicitly approved target, recent recoverable backup, maintenance/no-write window and drained old upload workers, in the order documented in `MANAGED_MEDIA_V2.md`. Do not push into an auto-deploy path before migration/cutover authorization and readiness are established. The optional source inquiry limiter is disabled unless explicitly enabled after ingress review. Four high audit entries and the owner-operated isolated restore remain open decisions. The inspected local Admin reference `src/lib/backend-version.ts` has a hardcoded exact-SHA allowlist (`9fd944caf246eb821b17c4eaea9adc3ad96c18fa`, `f42833ec64588a6a5d147d881fd910feaaf71123`, `edc2b33f3c6a5fc1aba0eabfcf91429aacb9a005`), so the future Backend commit will fail that local guard until an independently reviewed Admin release accepts it. The deployed Admin version has not been verified in this review. Do not bypass the guard; compare its deployed reviewed SHA set and the backend custom domain's `/api/version` before enabling Admin mutations.
