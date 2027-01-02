# Backend MVP closure checkpoint

Service image migration was completed on 2026-12-28: all 15 approved existing
ManagedMedia assets were reused without new uploads, and only the public ID and
URL of each existing ServiceImage association were updated. Original Cloudinary
downloads matched all approved SHA-256 values; optimized delivery passed image
decoding and visual-difference checks. Read-only verification confirmed the
three public service DTOs, preserved image IDs, service associations, bilingual
alt text and ordering; product and banner media matched prior public evidence.
Admin and Customer browser rendering acceptance remains pending. The fresh
pre-operation backup passed archive listing and checksum checks; restore remains
untested. See `SERVICE_IMAGE_MIGRATION_PLAN.md` for details.

Final pre-launch integration release: on 2026-12-27, the custom domain's `/api/version` reported `f42833ec64588a6a5d147d881fd910feaaf71123` from `VERCEL_GIT_COMMIT_SHA`. The published Customer guide matched the release source, used `/api/version` rather than a fixed SHA, and all four public links returned HTTP 200. Published OpenAPI and generated Postman matched the source with 33 operations each. LAP-98 was returned to Done after this live verification. This is pre-launch integration acceptance, not commercial launch approval; the open decisions below remain.

On 2026-12-26, the deployed custom domain's `/api/version` reported `3aac5d78c763e7a0d5a36015e32cdd0285644aed` from `VERCEL_GIT_COMMIT_SHA`; independent Vercel control-plane metadata was not available in this verification. All eight migrations were applied before the release. The owner-authorized LAP-102 content transaction completed. Fresh public reads verified 27 products, three temporary variant families / nine options with unchanged IDs, five enriched products, two currently visible timed offers, five banners and 15 reachable Cloudinary images. Four timed offers exist in the prior provisioning evidence; inactive offers are not observable through the public endpoint. The approved illustrations and offers are pre-launch test content, not commercial photography or approved prices. See `LAP102_INTEGRATION_HANDOFF.md` for observed IDs and examples.

The custom domain returned HTTP 200 for `/api/version`, `/api/health`, `/docs`, `/openapi.json`, `/postman-collection.json` and `/integration/customer`. Published OpenAPI 3.1 and Postman each contain 33 matching operations and exactly matched the release source; Swagger is configured read-only. The customer handoff served by release `3aac5d7` named the preceding commit and linked to a relative document that returned 404; the subsequent `f42833e` release corrected both, as verified above.

The deployed OpenAPI/Postman contract has 33 operations. No API contract change is included in this closure work. Customer reports 54/54 isolated tests, four live read-only scenarios, nine local inquiry/missing-rate scenarios and contract parity. The owner-operated isolated browser completed Admin acceptance on 2026-12-26: request GET 200, media idempotency replay 200 without a new upload, and two request cancellation/note PATCH operations 200 with snapshots preserved. This validates the protected replay path, not a fresh provider upload.

The bounded owner-operated runner is `scripts/owner-final-acceptance.mjs`. Its completed receipt recorded exactly 13 inquiry attempts: two HTTP 201, ten HTTP 409 duplicate responses, and one HTTP 429 rate limit. Concurrent variant attempts produced one success and one duplicate. Read-only Neon verification confirmed exactly two marked synthetic requests, both CANCELLED, with the expected simple and variant USD/SYP/rate snapshots. The records are retained and must never be contacted. The runner uses the genuine Admin origin, a fresh nonpersistent Firefox context and in-memory session; it stops on unexpected results and does not delete records. See `PRELAUNCH_OWNER_ACCEPTANCE.md`.

Final local checks passed: Prisma validate/generate with placeholder database configuration, TypeScript, ESLint, 166/166 backend tests, 19/19 focused OpenAPI/Postman/session tests, and production build. Three PostgreSQL integration tests passed on a newly created loopback-only synthetic instance for inquiry concurrency, catalog snapshot consistency and draft/offer atomicity; the instance was stopped. LAP-102's full-scope and simulated-latency PostgreSQL tests passed in its preceding checkpoint.

## Open decisions and limits

- `npm audit --omit=dev` reports four high entries: Effect 3.20.0 and mysql2 3.24.4 plus their Prisma parent entries. A separately tested override candidate to Effect 3.22.1/mysql2 3.25.0 is in `security-override-candidate.patch`; Prisma 7.10.1 pins the older versions, so vendor compatibility is not established. It remains unapplied. See `DEPENDENCY_SECURITY.md` for applicability and owner decision.
- The deployed inquiry limit is keyed by normalized phone; rotating numbers bypass it. A local optional source limit is disabled by default and not deployed. Before enabling it, verify the real Vercel ingress and proxy topology, shared-network impact and WAF policy; see `DEPENDENCY_SECURITY.md`. It does not stop distributed-address abuse and is not an edge DDoS defense. No Vercel rule or configuration was changed.
- The newest pre-acceptance database archive passed checksum and archive listing; restoration remains untested. A prior local restore/cleanup attempt was rejected by automatic policy review before execution, `blocked by policy`; it was not retried. The owner-operated isolated procedure is `OWNER_LOCAL_RESTORE_PROCEDURE.md`.
- The catalog remains bounded at 10,000 matching families, failing closed. Representative pricing, ordering and shared-snapshot behavior have isolated tests; no large-scale production benchmark was performed.

Backend implementation, populated-data reads, the approved inquiry sequence and protected Admin GET/PATCH/media-replay acceptance are complete within their tested scope. A fresh authenticated provider upload was not exercised. Supported dependency remediation or explicit risk acceptance and owner-reviewed recovery/abuse decisions remain open. Commercial launch is a separate owner decision and is not established by this checkpoint. Earlier chronological notes remain in `BACKEND_MVP_PROGRESS.md`.
