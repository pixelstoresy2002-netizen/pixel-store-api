# Backend MVP execution ledger

Initial checkpoint: `ad5bc877a50bc7679b1c58314b9cdfb3c7181233` on clean `main`, matching local `origin/main`. This ledger records work, not release approval.

| Workstream | Initial evidence | Current state / next step |
| --- | --- | --- |
| A taxonomy LAP-69/66/54 | Prisma models exist; no Admin taxonomy routes | Local protected paginated GET /api/admin/taxonomy/{kind} covers categories, brands and use-case-tags; reads include inactive and stable ordering. Local POST/PATCH add guarded create/update and reference-protected soft archive; tag-category association editing and real concurrent PostgreSQL tests remain. |
| B media LAP-24/56 | Existing image tables; no managed upload route; Cloudinary env keys absent | Local managed upload, ownership ledger and product/service/category/banner attachments implemented with mocked transport. `20261224000000_add_managed_media` is unapplied; provider access, actual upload and PostgreSQL testing remain. |
| C products LAP-68/90–93 | Protected products and attributes routes exist | Local PATCH adds price, merchandising and full active-tag association replacement, with enabled-offer conflict validation. Existing isActive:false archives. Existing specifications preserved; product galleries added locally with managed ownership and variant-reference protection. Typed laptop-specific lifecycle coverage remains incomplete. |
| D offers LAP-70 | Offer model/public reads exist | Local GET/POST/PATCH use Serializable overlap checks and disable instead of delete; product writes now Serializable. Public offer validity filtering added. Mocked tests pass; actual PostgreSQL race testing pending. |
| E banners LAP-71 | HomepageBanner model/public reads exist | Local protected GET/POST/PATCH with managed image IDs, safe static destinations and total 5/2 limits; real DB/provider tests pending. |
| F services LAP-72 | StoreService model/public reads exist | Local protected GET/POST/PATCH added with optimistic concurrency, archive and structured content. Local product/service gallery replacement added; real DB and provider tests pending. |
| G settings LAP-73 | SiteSettings/public read and inquiry snapshots exist | Local protected singleton GET/PATCH added with validation and optimistic concurrency. Three isolated tests pass; real PostgreSQL integration pending. |
| H analytics LAP-75/58 | Events/records exist | Local GET /api/admin/analytics now returns real status, product, time-window offer and service counts from one snapshot; two focused tests pass. No revenue metrics. |
| I inquiries LAP-22/50/55 | Customer POST and Admin GET/PATCH exist | Existing lookup enforces a 45-second duplicate window but RepeatableRead alone does not prove concurrent duplicate safety; no distributed general rate limiter was established. Controlled inquiry plan is not executed. |
| J security/catalog/release LAP-23/76/89/99/100/101 | Guards and two-stage catalog exist; catalog reads lack shared snapshot | Catalog stages and filter metadata now share a RepeatableRead transaction; 6 mocked tests pass. PostgreSQL integration still pending. Static `/api/version` now exposes only a full provider build SHA or null; production deployment and provider corroboration pending. No provider production deployment identity confirmed; audit found five high-severity dependency entries (Better Auth phone plugin, mysql2 and Effect/Prisma chains); compatibility and owner-reviewed remediation pending. Other security work pending |
| K data LAP-102/59/39 | Three named product catalog PDFs found in Downloads; no content approvals established | Six source PDFs found and page counts extracted; Redragon page visually inspected. Demo manifest and dry-run-only validator added; coverage and apply tool incomplete. No database or media populated; see MVP_DATA_READINESS.md. |
| Docs and release LAP-98/82/67/88 | OpenAPI/Postman and release docs exist | Update as contracts are implemented; finish verification/handoffs |

Safety: no production writes, migrations, seeds, deployment, Vercel changes, Cloudinary uploads, frontend edits, owner desktop/browser access, or variant-publication activation. Node and npm detected; no `docker`, `psql`, or `pg_isready` command found. Existing six migrations remain untouched. The live deployment SHA was not independently verified in the preceding check.

## Local checkpoints

- `c8dbe18`: catalog RepeatableRead snapshot, six mocked tests.
- `2705cce`: protected dashboard aggregates; two focused tests.
- `84cb632`: protected singleton settings GET/PATCH; three focused tests.
- `860e1f7`: static provider build identity endpoint, null if unavailable.
- `7492a54`: protected taxonomy reads plus explicitly incomplete synthetic manifest and dry-run-only validator.
- `a6626b3`: protected service GET/POST/PATCH including soft archive; service gallery replacement added subsequently.

The initial `.env` contains `DATABASE_URL` and `DATABASE_URL_UNPOOLED`; neither value was printed or used to connect. Cloudinary key names were not present. No local database, media or production content was populated.

## Owner-approved pre-launch change (2026-12-24)

Owner approved pre-launch use of the current deployed environment and activation using `PIXEL_STORE_VARIANT_PUBLICATION=enabled`. Approval does not prove that the setting is active. No Vercel project link or CLI was found; production configuration and release identity remain unverified. Do not bypass the publication gate. Temporary clearly tracked pre-launch data is allowed; database target and backup must be verified before any writes, which have not occurred. No isolated environment is required by the owner, though the release risks and lack of PostgreSQL race testing remain. No owner desktop/browser access is permitted.

ManagedMedia migration `20261224000000_add_managed_media` is newly prepared locally and unapplied. It creates only a new ownership table and indexes. No migration or production write has been executed.

## Final local verification checkpoint

- `prisma validate` and `prisma generate`: pass with process-scoped localhost placeholder URLs, no database access.
- `npm run typecheck`, `npm run lint`: pass; `npm run test:backend`: 136/136 pass. OpenAPI 3.1: 33 operations, 33 Postman items, all local references resolve and operations match. `npm run build`: pass using placeholder URL. Local HTTP: health/version/docs/OpenAPI/Postman/customer handoff 200; unauthenticated media GET 401.
- Cloudinary implementation uses Basic authentication as documented by the provider; actual provider integration is not verified. ManagedMedia migration and sha256 fingerprint are unapplied. PENDING uploads require manual reconciliation; optional idempotency key avoids duplicate provider calls. No remote deletion endpoint is provided.
- `/integration/customer` and new API contracts are local and not yet publicly deployed. Current live `/api/version` is 404, hence active production SHA is not independently known.
- Finish real database-backed inquiry concurrency/rate limiting, tag-category association editing, complete validated provisioning and real deployment/acceptance. Resolve BE-01–BE-16 once the actual numbered questions are available; the Linear summary does not contain their exact text.

- `0ba1330`: managed media, banner operations, galleries, customer handoff, manifest plan and release documents. Linear comments were posted to LAP-24/69/68/70/71/72/73/75/22/98/99/100/101/102/76/82; no statuses changed.

## Neon read-only preflight after connector availability (2026-12-24)

Neon metadata independently identifies project `billowing-salad-56258743` / Pixel-Store, default branch `br-fancy-glitter-bbmo607e` / main, endpoint `ep-ancient-wave-bbbzve00` on that branch and database `neondb`. Without disclosing URLs, both existing local database variables parse to that endpoint and database; DATABASE_URL is pooled and DATABASE_URL_UNPOOLED is direct.

Read-only SQL reports 24 products and 0 customer requests; 20 categories, 11 brands, 4 use-case tags, 0 definitions/values, 0 variants, 0 offers, 0 banners and 3 services. All six historical migration records have finished, none rolled back, and their checksums match the local migration files. The only local migration not recorded is `20261224000000_add_managed_media`; its table is absent. This is not a complete Prisma schema drift check.

Neon lists the existing manual snapshot created 2026-12-22 11:38:24 UTC with recovery point named 11:38:19 UTC. Its listing is not a restore test or proof that the age of this recovery point meets current release needs. No snapshot, migration, data write, restore or branch was created. The prelaunch manifest's accessories and redragon references match active records; the proposed demo brand and two proposed product slugs were absent at observation. Reverify all immediately before any application; the create-only application tool remains unimplemented.

## Cloudinary owner setup checkpoint

Owner provided cloud name `eg8a5nuc` and authorized a controlled upload after configuring the three Cloudinary environment variables. Local .env lacked all three at the initial check; no secret values were requested or printed. `scripts/cloudinary-connectivity.mjs` prepares a one-image provider test with an ignored receipt saved before network access. Four new tests cover missing or mismatched configuration, verified delivery, uncertain upload, and receipt-write failure; the full isolated suite passed 140/140. Mock tests do not establish real provider connectivity or prove the managed Admin/DB path. No real upload has been executed.

## Cloudinary connector read-only check

The Cloudinary connector successfully listed an existing `main-sample` asset with a delivery URL under cloud `eg8a5nuc`, independently confirming the connected cloud name. A public GET of that asset returned 200 with an image content type. This verifies the connector and public delivery only; it does not verify the application's local credentials, Vercel environment, write permission, or the Admin upload path. No upload or deletion was performed, and no image rights for catalog use are inferred from the sample. Local `.env` still lacked the required three values when last checked.

## Controlled Cloudinary application transport test

After local application variables were configured, one application-transport test uploaded a generated black 1×1 PNG (70 bytes) with no third-party content. Public ID `pixel-store/prelaunch/7fdb8226-f7df-472f-9736-0d6ff528bf0d`; asset ID `78fa1ef2449a6dd46aa613cee92097fc`; verified HTTPS delivery HTTP 200 at `https://res.cloudinary.com/eg8a5nuc/image/upload/v1798108820/pixel-store/prelaunch/7fdb8226-f7df-472f-9736-0d6ff528bf0d.png`. An ignored local receipt records it; retain the asset, do not attach or delete it. This was a cloud-only check through the actual application transport and a file receipt, not a protected API/ManagedMedia database test. No database write occurred; Vercel application credentials remain unverified.

## Taxonomy association implementation

Protected tag GET now returns category IDs; tag POST/PATCH can connect or completely replace active category IDs, with empty array clearing and omitted property preserving existing links. Serializable mutation preserves the existing version check. Isolated tests cover create, invalid/duplicate IDs, replace, clear, omit and stale versions; PostgreSQL concurrency remains unverified. No schema migration is required for the pre-existing many-to-many relation.

## Local inquiry guard package (not deployed)

Prepared `20261224010000_add_inquiry_attempt_guard`, additive and unapplied, following ManagedMedia. The real local service now takes a PostgreSQL row lock using a parameterized upsert keyed by HMAC of the normalized phone, then reads product/offer/settings/duplicate and persists snapshots in the same RepeatableRead transaction. A serialization conflict retries the entire transaction up to three times and otherwise fails closed. Duplicate identity is normalized phone + product + selected variant for 45 seconds. Ten format-valid attempts per normalized phone per fixed 15-minute window are allowed; later attempts return 429 with Retry-After 900. This does not limit clients that vary phone numbers. Cleanup is opportunistic, at most 20 guard rows expired for more than a day per attempt; it never removes inquiries and idle systems retain old guards until another attempt. Request body is capped at 8192 bytes. Unit tests mock PostgreSQL; real PostgreSQL correctness and concurrent requests are NOT verified. The local runtime requires this new table and a configured BETTER_AUTH_SECRET of at least 32 characters, and must not deploy before migration.

Better Auth was updated locally in `c39c391` from 1.7.12 to 1.7.32 with matching internal packages; focused auth tests and TypeScript pass. npm audit now reports four high entries, not five. See DEPENDENCY_SECURITY.md; live auth acceptance remains unverified.

## Current read-only migration preflight

Verified provider branch and direct .env endpoint/database match. All six applied migration checksums match the local files; the unapplied local migrations in order are ManagedMedia then InquiryAttemptGuard. `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` initially reported a ProductAttribute index rename. PostgreSQL catalog confirmed that the historical long name was truncated and the existing index has exactly the expected columns. Added an explicit Prisma `map` for that existing 63-character name, with no database or historical-migration changes; repeat read-only diff then showed only the two planned tables and their indexes. Prisma diff does not cover all unsupported database objects/check constraints, and this does not test migration execution or rollback. The Dec 22 manual snapshot remains listed; no fresh recovery point was created or restore tested.

Current checkpoint verification: 149/149 isolated tests, Prisma validate/generate, TypeScript, ESLint, focused OpenAPI/Postman checks, and production build with placeholder database configuration passed. Earlier counts above are historical.

Local Admin product list/mutation DTOs and PATCH now support typed laptop specs with partial changes, omission preservation and null removal; no migration is needed. Legacy extraSpecs and omitted attributes/variants remain unchanged. Focused mocked tests exercise the transaction; PostgreSQL acceptance remains pending.

Current full test suite after laptop-spec changes: 150/150 passed; earlier test counts are historical. Local commits `03fb22f`, `c39c391`, `4891648`, and `872bff3` are not deployed. At that checkpoint the next independent work was a guarded provisioning apply path; the subsequent draft-only implementation is recorded below. Full-scope provisioning and real PostgreSQL concurrency checks remain.

## Draft-only provisioning progress

`scripts/provision-prelaunch-drafts.mjs` now supports guarded, create-only, idempotent draft-product provisioning via the actual product mutation cores, and an explicitly selected scope for fully specified offers on those hidden drafts via the actual offer core. Both use deterministic identities and one Serializable transaction. The present offer plan lacks dates and fails closed if the offer scope is selected. The tool cannot apply media, banners, services, settings, tags, public publication, or existing-record updates. A genuine Neon READ ONLY dry-run verified the target and six historical migration checksums, planned two hidden products, three variants, one demo brand and one attribute definition/value/association, and returned manifest SHA-256 `73bac82d1215db0ff0790845af6885729f29f53b5b7b792b27e9c3c0091bd485`. The demo brand would be active and potentially visible; products would be hidden. Mocked tests cover collisions, rollback and resumption; no apply has run and actual PostgreSQL write behavior remains unverified. Both new migrations must be applied before apply. Free-plan snapshot quota and the untested six-hour PITR restore require a recovery decision; no snapshot was deleted or plan changed.

This checkpoint passed Prisma validation and generation, TypeScript, ESLint, 160/160 isolated backend tests, 12/12 focused public/OpenAPI/Postman tests, and a production build with placeholder database URLs. These are local results; release, media attachment, live provisioning, PostgreSQL concurrency checks and Customer acceptance remain pending. Offer support uses synthetic test fixtures only and does not complete the planned public dataset.

## Recovery and local PostgreSQL checkpoint

On 2026-12-24 a fresh custom-format `pg_dump` was taken from independently confirmed project `billowing-salad-56258743`, branch `br-fancy-glitter-bbmo607e`, endpoint `ep-ancient-wave-bbbzve00`, database `neondb`, using PostgreSQL 18.7. The archive is outside the repository in the current user's ACL-restricted LocalAppData `PixelStore/private-backups` directory. Its creation started at `2026-12-24T17:25:15.674Z`; SHA-256 is `c106b8a209bc1ba31672579d6d4ed065659581ea453e9dfbc9b42b2730d21dfc`. `pg_restore --list` succeeded; restoration itself has not been tested. The archive contains database data and must be stored and handled as sensitive. Six-hour PITR is time-limited; independently verify an immediate point in Neon just before an authorized migration. Do not restore into production without a separate recovery decision.

PostgreSQL 18.7 was obtained as a portable official binary with its published SHA-256 verified; no persistent service was installed. All eight migrations applied successfully to a newly created loopback-only local synthetic database, not Neon. `scripts/inquiry-postgres.integration.test.mjs` passed against two independent Prisma pools: two concurrent same-phone requests produced one success and one duplicate, snapshots survived a variant rename/price change, the 11th attempt was limited, expiration reset the counter and cleanup was bounded to 20 old guards. `scripts/provision-prelaunch-postgres.integration.test.mjs` passed on actual local PostgreSQL: hidden products and offers were created, identical replay skipped, and a later conflict rolled the transaction back. Synthetic test data remains only in the stopped local test cluster. These checks do not prove hosted serverless topology or force a specific serialization error/retry; production migrations and writes remain pending.

Follow-up forced actual row contention across two PostgreSQL connections. This exposed Prisma's real `P2010` adapter error shape, with SQLSTATE `40001` nested under `meta.driverAdapterError.cause.originalCode`, which the earlier retry check missed. The local inquiry core now recognizes that exact serialization code and retains the three-attempt limit; unrelated SQLSTATEs still fail closed. The forced-conflict test now confirms a real retry yields one successful inquiry and one duplicate. This is not yet deployed or verified on hosted serverless instances.

After this fix, the full isolated backend suite passed 161/161, focused OpenAPI/Postman/public contracts 12/12, and both local PostgreSQL integration scenarios passed. Prisma validate/generate, TypeScript, ESLint, the production build with placeholder URLs and `git diff --check` passed. The local PostgreSQL instance was stopped after testing.

## API release operational checkpoint (2026-12-25)

The current Neon project/branch/endpoint/database identity was independently rechecked; six migration records are successful and their checksums match the repository, the two additive ManagedMedia and InquiryAttemptGuard migrations are pending, and a Prisma read-only diff shows only those tables and indexes. The observed baseline remains 24 products and zero requests. Prisma diff does not cover all database check constraints. No Neon migration or data write was performed.

A new PostgreSQL custom-format backup was made at `2026-12-25T00:19:26.371Z` from the verified direct target. Its SHA-256 is `25cb659aee0b5f83d5ad50a9e7099ed5f3cd8e2475fda2b844992a9d0040650c`; `pg_restore --list` passed. The sensitive archive and receipt are outside Git in the current user's ACL-restricted LocalAppData `PixelStore/private-backups`. Restoration remains untested. Neon reports six-hour history retention, not a verified restore. Its existing manual snapshot's name says 2026-12-22 11:38:19 UTC but its provider `timestamp` field reports 2026-12-11 17:37:32 UTC; do not assume either indicates a current usable recovery point. Verify recovery and maintenance conditions immediately before an authorized migration.

Release separation: an API-only deployment does not require completed demo content, but does require both migrations before the new runtime, verified Vercel secrets and existing authentication configuration, acceptance of documented residual advisory/abuse risks, and explicit operational authorization. No Vercel connector, linked project or CLI is currently available to inspect Production variables or deployment identity. The owner already approved variant publication; that approval does not establish that the flag is configured. Auth unit/contract tests pass; actual deployed login/session compatibility remains unverified.

`data/prelaunch-offer-proposal.json` supplies explicit temporary expired, active and scheduled UTC offer windows. A real Neon read-only preview for `draft-products-and-offers` succeeded with SHA-256 `4df3f808302ba58d9929093e8990bd86562b63a984bbe3a145a5d47ea0ec803b`. Both products remain planned as hidden, while the temporary new brand would be active and visible. The windows expire with time and must be rechecked immediately before any approval. `data/prelaunch-media-proposal.json` records one original AI-generated generic technology illustration (SHA-256 `5f742d4d13694c3749a40da059f1e4d374106a6b9d6a5949a909313c024e76a7`), stored locally under the ignored assets directory; it has not been uploaded or linked. Product, service and banner media associations and full-scope provisioning are still unimplemented. Nothing in these proposals is a production application or Customer handoff.
