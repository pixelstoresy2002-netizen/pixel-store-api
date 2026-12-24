# Backend MVP execution ledger

Initial checkpoint: `ad5bc877a50bc7679b1c58314b9cdfb3c7181233` on clean `main`, matching local `origin/main`. This ledger records work, not release approval.

| Workstream | Initial evidence | Current state / next step |
| --- | --- | --- |
| A taxonomy LAP-69/66/54 | Prisma models exist; no Admin taxonomy routes | Local protected paginated GET /api/admin/taxonomy/{kind} covers categories, brands and use-case-tags; reads include inactive and stable ordering. Create/update/archive remain unimplemented. |
| B media LAP-24/56 | Existing image tables; no managed upload route; Cloudinary env keys absent | Not implemented; external upload authorization and namespace needed |
| C products LAP-68/90–93 | Protected products and attributes routes exist | Partial; lifecycle, tag and image support remain |
| D offers LAP-70 | Offer model/public reads exist | Admin mutation/list absent |
| E banners LAP-71 | HomepageBanner model/public reads exist | Admin mutation/list absent |
| F services LAP-72 | StoreService model/public reads exist | Local protected GET/POST/PATCH added with optimistic concurrency, archive and structured content. Gallery mutation/media remains blocked; real DB tests pending. |
| G settings LAP-73 | SiteSettings/public read and inquiry snapshots exist | Local protected singleton GET/PATCH added with validation and optimistic concurrency. Three isolated tests pass; real PostgreSQL integration pending. |
| H analytics LAP-75/58 | Events/records exist | Local GET /api/admin/analytics now returns real status, product, time-window offer and service counts from one snapshot; two focused tests pass. No revenue metrics. |
| I inquiries LAP-22/50/55 | Customer POST and Admin GET/PATCH exist | Review abuse limits, transitions, retention |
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
- `a6626b3`: protected service GET/POST/PATCH including soft archive; gallery mutation remains unimplemented.

The initial `.env` contains `DATABASE_URL` and `DATABASE_URL_UNPOOLED`; neither value was printed or used to connect. Cloudinary key names were not present. No local database, media or production content was populated.
