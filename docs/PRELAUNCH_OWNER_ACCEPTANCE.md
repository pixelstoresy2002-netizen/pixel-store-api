# Owner-operated final acceptance

LAP-102 content and its 15 approved media records already exist. The owner-operated acceptance completed on 2026-12-26; see [PRELAUNCH_INQUIRY_ACCEPTANCE.md](PRELAUNCH_INQUIRY_ACCEPTANCE.md). **Do not rerun it, repeat content provisioning, create additional media IDs or upload duplicate assets.** The procedure below is retained as an audit record; it requires a new reviewed scope and reconciliation before any future use.

The owner runs `scripts/owner-final-acceptance.mjs` from this repository in a new, nonpersistent Playwright-managed Firefox context. The owner enters credentials directly in the real Admin login. The assistant does not control the owner's personal browser or profile; cookies and credentials stay in the isolated context and are never exported, printed, traced or saved as browser storage. Admin calls originate from the real `https://admin.pixelstoreonline.com` page and preserve the deployed CORS, Origin and authorization checks; no headers or credentials are forged.

Before opening the session, the runner checks the approved manifest and assets, deployed commit, the exact Neon project/branch/endpoint/database and eight migration checksums, zero existing requests for the two synthetic numbers, zero expired guard rows eligible for opportunistic cleanup, the public rate and selected product prices/variant, and a target-matched custom backup receipt no more than 30 minutes old. It repeats those checks after the owner signs in. The archive is sensitive and must remain in the restricted local backup folder. Archive listing is not a tested restore.

The owner runs the following command with the actual fresh receipt path supplied by the operator:

```powershell
Set-Location -LiteralPath 'D:\Work\Projects\pixel-store-api2'
node scripts/owner-final-acceptance.mjs --backup-receipt='<absolute path to fresh .dump.receipt.json>'
```

After login and Enter, the runner verifies Admin access through the request GET, then calls protected `POST /api/admin/media` using the exact previously created media ID and matching approved image. It requires HTTP 200 idempotent replay; this validates authenticated upload endpoint replay, not a new Cloudinary upload. An absent/mismatched READY asset, non-200, CORS error or conflicting result stops the sequence. No media deletion is attempted.

The inquiry sequence is bounded to the previously approved manifest: **at most 13 public POSTs and two synthetic records**. It sends the two variant requests first concurrently, so even if the duplicate guard fails it cannot create a third record before stopping. Only a single success plus duplicate permits the simple-product test. It stops sending duplicate probes well before the 45-second window; if time is insufficient it records the rate-limit check as incomplete. It verifies only the two marked synthetic records and authoritative USD/SYP/rate/variant snapshots through protected Admin GET, then applies `CANCELLED` and the approved test note with each record's `expectedUpdatedAt`. It retains records and stops on any unexpected response, snapshot mismatch or concurrency conflict.

The runner writes only a sanitized per-attempt status receipt under `%LOCALAPPDATA%\PixelStore`; no response bodies, personal information, session cookies, tokens or passwords are saved. If it stops, do not run it again blindly: inspect its status receipt and the two marked records through the authorized Admin interface before deciding how to reconcile. If the deployed Admin UI or CORS policy prevents the protected path, stop and report that blocker; do not transfer cookies, spoof Origin or bypass policy. The local command's success is not evidence until the owner reports its actual output.
