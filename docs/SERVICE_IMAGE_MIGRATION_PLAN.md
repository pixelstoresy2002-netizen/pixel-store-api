# Service image migration — associations completed

## Verified continuation — 2026-12-28

Cloudinary's documented `fl_original` URL flag returns the stored original
without Optimize by default delivery changes. All 15 original downloads matched
the approved SHA-256 and byte size. Separately, all 15 normal delivery URLs
returned HTTP 200, decoded as 1280×840 PNGs, and passed the operational visual
comparison against the originals on white and black backgrounds (mean per-channel
difference at most 3/255 and at most 1% of channel differences over 32/255).
These are conservative automated checks, not a substitute for frontend review.
See https://cloudinary.com/documentation/optimize_by_default_settings and
https://cloudinary.com/documentation/transformation_reference.

After renewed owner authorization, a fresh target-verified PostgreSQL archive
passed listing and checksum checks; restoration remains untested. The bounded
`service-image-association-resume.mjs` transaction reused all 15 existing READY
records, made zero uploads and changed exactly 15 ServiceImage links. Independent
read-only verification confirmed every original image ID, service association,
alt text and order, and all three public service DTOs returned the matching
absolute URLs. The public gallery images of 27 products and all five banner
image URLs matched the prior recorded evidence. Admin and Customer visual
acceptance remains separate and pending. OpenAPI and Postman remain 33 operations.
The receipt is `%LOCALAPPDATA%/PixelStore/service-image-association-receipt-1798479302803.json`.

## Execution checkpoint — 2026-12-28

The owner approved the exact manifest, image appearance, direct method and
maintenance window, and authorized a fresh PostgreSQL archive. The archive was
created with TLS certificate verification, passed `pg_restore --list`, and its
SHA-256 was recorded; recovery has not been tested. The target and manifest
were verified and the read-only dry run passed. Synthetic PostgreSQL tests
verified rollback, identity preservation and idempotent updates.

One production attempt uploaded all 15 approved PNGs and created 15 matching
READY ManagedMedia rows. It stopped **before** the ServiceImage transaction,
during delivery verification; the sanitized receipt did not capture the exact
underlying error. A subsequent read-only check found all 15 delivery URLs returned
HTTP 200 `image/png`, but their delivered bytes did not match the manifest's
upload hashes. A read-only database comparison verified
that all 15 original ServiceImage IDs, associations, URLs, public IDs, alt text
and sort orders remain unchanged. The provider reports the first original at
101324 bytes and a derived `f_auto` PNG at 35598 bytes, matching the observed
delivery length. The mechanism selecting that derivative was not established.
No uploads were repeated and the byte-integrity gate was retained for original
assets using `fl_original`; normal optimized delivery was checked separately as
described above. Earlier failed-attempt receipt:
`%LOCALAPPDATA%/PixelStore/service-image-receipt-1798472274982.json`.

The exact proposed records, original image hashes, prepared PNG hashes and sizes,
and proposed ManagedMedia UUIDs/public IDs are in
`data/service-image-migration-manifest.json`. The manifest was subsequently
approved as documented above. Its PNG directory is local to
the preparing workstation; the contact sheet there is for visual review only.

## Evidence and format

The 15 original SVG files in `pixel-store-design/public/assets/services` were
byte-identical to the corresponding public Customer assets on 2026-12-27, with
HTTP 200 and `image/svg+xml`. Direct SVG upload is rejected by the existing
managed upload validator. The proposed PNGs are rasterizations of those exact
source bytes, at 1280×840, not new illustrations. The fixed fontconfig setup
maps `monospace` to Windows Consolas; font metrics and rasterization can differ
from a browser's SVG rendering. The contact sheet was reviewed, but all outputs
need owner visual approval. An earlier local rasterization without this font
mapping clipped text and must not be used. No security restriction was changed.

The Cloudinary image inventory returned 76 assets without a continuation
cursor; none had the same byte size as any original SVG or proposed PNG. No
current ManagedMedia SHA-256 matched the prepared PNG hashes. This rules out
byte-identical image uploads in that inventory, not visually equivalent assets
in other Cloudinary resource types or externally managed systems.

## Proposed write scope and prerequisites

Production identity: project `billowing-salad-56258743`, branch
`br-fancy-glitter-bbmo607e`, database `neondb`, Cloudinary cloud `eg8a5nuc`.
The owner must separately approve the exact manifest and the direct privileged
method below, an active maintenance window, and verified current backup/recovery
readiness. This is not authenticated Admin API write acceptance. Recheck the
manifest and image SHA-256 values, provider inventory and database baseline
immediately before any authorized operation.

1. Use the existing server-side managed-media upload validation and transport
   with the manifest's fixed UUIDs and corresponding exact PNG bytes. Reserve at
   most 15 ManagedMedia records; only reuse an existing record when UUID,
   public ID, content SHA-256, MIME, byte size, READY status and URL all match.
   Verify each returned HTTPS Cloudinary URL and READY record. A failed upload
   can leave a PENDING record or provider asset; stop and reconcile without
   deleting assets or blindly retrying.
2. In one separately reviewed transaction, lock and compare all 15 existing
   ServiceImage rows and their services against the manifest and current
   service update versions; also verify each proposed media record is READY,
   belongs to this cloud and has the expected matching content hash and URL.
   Abort on drift, missing/duplicate rows, foreign ownership or any mismatch.
   Update **only** the matched ServiceImage `publicId` and `url` to those of its
   corresponding READY ManagedMedia. Assert exactly 15 matching rows and verify
   the final relationships before commit. Preserve image IDs, service IDs,
   alt text, sort order, service fields, and all other records.
3. Re-read all rows and service DTOs; fetch all 15 new image URLs and verify
   content type and identity. Arrange genuine authorized Admin and Customer
   rendering checks separately; do not claim they passed without executing them.

The current Admin gallery PATCH keeps existing image IDs without changing their
media, but adding a media ID creates a new ServiceImage row. It therefore cannot
meet the requirement to retain all 15 IDs on its own. The initial guarded upload
workflow is `scripts/service-image-migration-run.mjs`; its core was verified on
an isolated synthetic PostgreSQL instance with injected rollback, preservation
and idempotent in-place update checks. After that workflow stopped during delivery
verification, `scripts/service-image-association-resume.mjs` performed the
association-only continuation with the original and optimized checks above.
A provider failure may leave PENDING media and requires manual reconciliation.
A successful list of an archive does not prove restore.
ServiceImage has no ManagedMedia foreign key; matching the authoritative READY
`publicId` and `url` is necessary. No Prisma schema migration is indicated.

The owner approved this exact manifest and the direct method subject to visual
review, a verified current backup and an active maintenance window; those gates
must be checked immediately before execution. Do not touch existing product or
banner assets, or delete Cloudinary objects during reconciliation.
