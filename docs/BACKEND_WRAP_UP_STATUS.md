# Backend MVP wrap-up status

Snapshot 2026-12-24. **Partial implementation; not ready for production delivery.** Local tests do not prove PostgreSQL, Cloudinary, deployed configuration or frontend acceptance. No production database write, upload, migration, environment change or deployment occurred during this batch. See BACKEND_MVP_PROGRESS.md for resumable checkpoints and PRELAUNCH_PUBLIC_INVENTORY.md for actual observed public data.

| Module / Linear | Existing and local evidence | Status, remaining action |
|---|---|---|
| Taxonomy LAP-69/66/54 | Protected taxonomy GET/POST/PATCH, reference checks and soft archive. | Local mocked tests; category/tag association editing is implemented locally; PostgreSQL race tests remain. |
| Media LAP-24/56 | Protected media GET/POST, product/service galleries, category and banner attachment. | Migration `20261224000000_add_managed_media` unapplied. Provider connection and real upload need verified target/access. No physical deletion API. |
| Products LAP-68/90–93 | Existing variants/attributes, local tag and price mutation, galleries. | Owner approved variant publication; actual flag/deployment unknown. Frontend integration and real DB tests pending. |
| Offers LAP-70 | Local protected GET/POST/PATCH, validity/overlap checks. | PostgreSQL concurrency and actual deployed behavior pending; public limit can underfill after invalid entries filtered. |
| Banners/services LAP-71/72 | Local protected CRUD via GET/POST/PATCH, archive, managed media; service gallery. | Actual provider and DB tests pending; banner destinations limited to fixed supported paths. |
| Settings/analytics LAP-73/75 | Local protected GET/PATCH settings and GET aggregate analytics. | DB integration and owner confirmation of live contact/rate pending. |
| Inquiries LAP-22/50 | Existing snapshots and Admin GET/PATCH; 45-second duplicate lookup. | Local PostgreSQL row guard and per-phone limit prepared with an unapplied forward migration; real concurrency and deployed behavior remain unverified. No IP-based limiter. Controlled inquiry plan not run. |
| Catalog/security LAP-100/76/101 | RepeatableRead snapshot local; 10,000 fail-closed cap. Audit now identifies four high entries after the Better Auth update. | Real concurrency untested; dependency advisory remediation unresolved. |
| Data LAP-102/59/39 | Six PDF sources, public inventory, planned manifest and validation. | A scoped hidden-draft create/apply tool, optional complete-offer support and real read-only preview exist; no production population or catalog images. Media, banners, services, settings, tags and publication remain unsupported by the tool. |
| Docs/release LAP-98/99/82 | Local OpenAPI 3.1, 33 operations/Postman, static `/integration/customer`, `/api/version`. | Locally tested only; active custom-domain SHA and flag unknown. Exact BE-01–16 questions unavailable. |

Verification: Prisma validate/generate, typecheck, lint, 150 isolated tests, 33 OpenAPI/Postman parity and local build/HTTP smoke pass with placeholder DB configuration. No real PostgreSQL mutation/concurrency, authenticated production, protected media upload or controlled inquiry test; one cloud-only application transport upload succeeded. Dependency audit flagged Better Auth phone-plugin advisory and transitive MySQL/Prisma Effect paths; remediation not applied.

Release sequence: independently confirm target and recovery point and inspect migration history; verify real PostgreSQL semantics and apply the new forward migration only under the owner's approved safe release procedure; configure Cloudinary and the already-approved `PIXEL_STORE_VARIANT_PUBLICATION=enabled` through authorized Vercel access; review and push commits with owner-controlled release; verify active deployed SHA and contracts; populate only reviewed planned pre-launch content without overwrite; complete Admin and Customer acceptance and controlled inquiry plan. Old applied migrations must never be rewritten.

Linear: evidence and remaining gaps posted to LAP-24, LAP-69, LAP-68, LAP-70, LAP-71, LAP-72, LAP-73, LAP-75, LAP-22, LAP-98, LAP-99, LAP-100, LAP-101, LAP-102, LAP-76 and LAP-82. No issue was marked done or reassigned.

## Neon connector read-only confirmation

The exact owner-specified project/branch/endpoint/database was confirmed through provider metadata, and existing local database variables match its endpoint and database without exposing URLs. Six applied migration checksums match the repository; At that observation ManagedMedia was the sole unrecorded local migration and its table was absent; a second local inquiry-guard migration was subsequently prepared. Current read-only counts: 24 products, 0 requests, 20 categories, 11 brands, 4 tags, 0 attributes/variants/offers/banners and 3 services. A manual 2026-12-22 snapshot is listed; no restoration was tested and present recovery suitability remains an operational decision. No writes occurred. See BACKEND_MVP_PROGRESS.md for precise scope and limitations.

The local release now requires two pending migrations in order: `20261224000000_add_managed_media` and `20261224010000_add_inquiry_attempt_guard`. Neither is applied. Do not deploy guard-dependent runtime ahead of the second migration.

Read-only Prisma diff against the independently verified current database shows only the two additive tables and indexes after matching the existing truncated ProductAttribute index name in Prisma. This does not validate unsupported check constraints or execute migrations.

Final local check for this checkpoint: Prisma validation/generation, TypeScript, ESLint, 150 isolated tests, focused OpenAPI/Postman contracts and production build passed. The remaining four high npm-audit entries are documented in DEPENDENCY_SECURITY.md.

Local continuation checkpoints: `03fb22f` tag/category associations; `c39c391` Better Auth compatible update; `4891648` inquiry safety guard and additive migration; `872bff3` Admin laptop specifications. These changes have not been deployed. Provider-only application upload test succeeded, but the managed-media API and database row were not exercised. Exact remaining scope includes guarded idempotent data provisioning, real PostgreSQL concurrency acceptance, current recovery point, remaining dependency risk, Vercel configuration/deployment and owner-coordinated release.

Neon Free currently permits one manual snapshot and the existing Dec 22 snapshot occupies it. Six-hour history retention exists, but restoration is untested. Establish a fresh suitable recovery capability without deleting that snapshot or changing plans absent the required owner decision.

A phone-only database guard does not prevent clients varying phone numbers. Verify the deployed proxy topology and existing WAF before selecting a trusted-source distributed control; arbitrary forwarded headers are not trusted.

The scoped provisioning tool now previews or creates deterministic hidden product drafts and, when explicitly selected with a complete offer manifest, offers on those drafts. Its current manifest has an undated offer and cannot use that scope. Mocked coverage passes; no real provisioning writes have run, and media, banners, services, settings, tags and publication remain outside this tool. Full MVP provisioning and a usable Customer handoff are therefore not complete.

Later checkpoint: a fresh custom-format Neon backup was created outside the repository and archive listing passed; restore has not been tested. All eight migrations and two real PostgreSQL integration scenarios passed on a disposable loopback-only local database, not production. A separate offer proposal now has explicit dated windows and passed a read-only Neon preview. No proposed data or media has been applied to the pre-launch environment. See BACKEND_MVP_PROGRESS.md for recovery evidence and precise scope.

A forced local PostgreSQL serialization conflict revealed and fixed a missing retry classification for Prisma's nested adapter SQLSTATE `40001`. The regression now passes on real local PostgreSQL; the fix is local only and requires the normal release and hosted acceptance checks.

API-only release checkpoint 2026-12-25: six applied Neon migration checksums match, two additive migrations are pending, and current counts are 24 products and zero inquiries. Fresh direct PostgreSQL archive at 00:19:26 UTC passed archive listing; restore remains untested. Six-hour history is configured. The old manual snapshot's provider timestamp conflicts with its display name, so its recovery point is not established. API release readiness is separate from full content readiness. Migration requires explicit operational approval and current recovery/maintenance verification; Vercel environment and live auth compatibility are not independently verified. No deployment or production writes have occurred.

Latest checkpoint: both migrations were subsequently applied successfully and `/api/version` reports deployed `edc2b33f3c6a5fc1aba0eabfcf91429aacb9a005`. The owner authorized the reviewed content manifest but protected operations have not run: an actual permitted Admin session and verified production configuration are unavailable. Customer's 15 existing service-image URLs returned 200 on its own origin. A newer 17:15 UTC backup passed archive listing, but local restoration was blocked before execution by automated policy review. Security overrides were tested only in an isolated sandbox; the current production advisories remain. Customer/Admin final integration acceptance and commercial launch are not complete.

The owner has since confirmed the Vercel Cloudinary variables and publication flag are configured and will operate protected Admin steps personally. The actual runtime effect and authenticated flow still need verification; no data/media mutations have occurred.

The production catalog query also passed a real local PostgreSQL RepeatableRead regression with a concurrent variant-price change. The documented 10,000-family limit has mock coverage only; no large production or local load test was performed.

An owner-operated isolated Playwright session checker and manual Admin procedure are prepared. The checker performs no mutations; the complete approved manifest is not yet automated and no owner login or production content acceptance has occurred. A security override patch exists for review only, with no project dependency change. The owner-operated local restore procedure is documented; the prior local restore attempt remains blocked by policy and unverified. No final frontend handoff or commercial-launch approval is claimed.
