# Controlled inquiry acceptance — completed

On 2026-12-26 the owner operated `owner-final-acceptance.mjs` in a nonpersistent isolated Firefox context. The reviewed manifest's limit was 13 public inquiry POSTs and at most two clearly marked synthetic records; both limits were met. No credentials, cookies, tokens or real customer information were recorded.

| Check | Observed result |
| --- | --- |
| Authenticated Admin request GET | HTTP 200 from the genuine Admin origin |
| Existing managed-media idempotency replay | HTTP 200; no new Cloudinary upload |
| Two concurrent variant requests | One HTTP 201 and one HTTP 409 `DUPLICATE_REQUEST` |
| Simple product and duplicate/rate limit | One HTTP 201, nine HTTP 409 duplicates and one HTTP 429 `RATE_LIMITED` |
| Admin status/note updates | Two HTTP 200 PATCH responses; both marked records CANCELLED |
| Snapshot verification | Simple: 3500 USD cents, rate 12500, `437500` SYP, null variant. Variant: 2000 cents, rate 12500, `250000` SYP, approved ID/axis/value |

The runner verified the snapshots through authenticated Admin DTOs, then read-only Neon aggregate checks confirmed exactly two marked records, both CANCELLED, with one matching simple snapshot and one matching variant snapshot. The two records are retained and must never be contacted or deleted without separate authorization. No fresh authenticated provider upload was performed; replay acceptance must not be represented as one. The guard limits normalized phone, so changing phone numbers remains an abuse limitation.

The sanitized execution receipt is outside Git in the owner's LocalAppData; it records statuses and phases, not response bodies, session material or customer details. The pre-acceptance custom PostgreSQL backup passed SHA-256 and archive listing; restoration has not been tested.
