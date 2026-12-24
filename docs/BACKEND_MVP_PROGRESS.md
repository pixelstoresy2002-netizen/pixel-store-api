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
