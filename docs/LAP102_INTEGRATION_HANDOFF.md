# LAP-102: verified pre-launch integration data

Observed 2026-12-26 against deployed API commit `edc2b33f3c6a5fc1aba0eabfcf91429aacb9a005`. The 33-operation OpenAPI/Postman contract was not changed. The following families, offers and generated illustrations are **temporary integration data**, not approved commercial products, prices or product photography.

## Customer supplement

All three `GET /api/products/{slug}` responses returned 200 with `variantSelection.enabled: true`. Prices below are integer USD cents. Each row lists `IN_STOCK`, `ON_REQUEST`, `OUT_OF_STOCK` IDs in that order; the first is the default and the unavailable third option is not requestable.

| Slug | Product ID | Variant IDs | Prices |
| --- | --- | --- | --- |
| `pixel-prelaunch-demo-family-a` | `17fdcef9-9f6d-478d-b540-651fc797e63a` | `5c45e4ec-b1c2-403f-929d-beade6379021`, `42eb8707-9763-4bd1-991b-c3659c592e6d`, `c1834bf9-2ed3-4f6d-a527-2bb3b7dfdd51` | 2000, 2500, 3000 |
| `pixel-prelaunch-demo-family-b` | `328d89cb-fa9a-403b-86ee-3c4070be80aa` | `c057a65c-25d9-4c37-bc64-218cb07289d6`, `54ab6d18-e9a7-4de3-8794-77b535ee1d64`, `6277a978-9e0f-4b57-aadf-7d48c8013778` | 3000, 3500, 4000 |
| `pixel-prelaunch-demo-family-c` | `32565bb9-e978-4090-a6f0-a5fb59a3e9cc` | `9bd149aa-209b-405e-8b20-8655f0944674`, `aec56a7f-34ea-45f5-8805-6693bf8fd9e7`, `e2dc81d1-b858-4955-8f84-6bed7777eeb2` | 4000, 4500, 5000 |

Family A's first variant uses a distinct image; the other two use its family cover. The verified filter below returns HTTP 200, total 1, and `redragon-k617`:

`GET /api/catalog?attribute=62bf49dc-bad7-4cf2-b748-558776a8ffe7%3A208bdb44-a537-4063-90fd-ee3ba1dcaddb`

Five existing products returned 200 with one structured attribute and their assigned Cloudinary illustration: `rog-strix-g16`, `gpro-superlight-2`, `redragon-k617`, `kingston-kc3000-1tb`, and `anker-100w-gan`. Their original base prices and availability were preserved. [Example Redragon illustration](https://res.cloudinary.com/eg8a5nuc/image/upload/v1798227563/pixel-store/prelaunch/9335394a-1f2f-44df-9133-404d1c84ca34.png) returned HTTP 200. All 15 approved attached image URLs returned HTTP 200 with image content types.

`GET /api/content` returned five banners: three HERO and two PROMO. At verification time its active offers were Redragon, 3800 → 3500 cents, and Kingston, 8800 → 8200 cents; both run from 2026-12-25 00:00 UTC to 2027-01-24 00:00 UTC. The expired Anker and scheduled G Pro offers were absent from the public active-offer list. The public catalog total was 27; the observed exchange rate was 12500 SYP per USD. Offer visibility changes with server time.

## Admin supplement

An owner-operated isolated browser confirmed protected Admin request GET 200, idempotent media POST replay 200 and two status/note PATCH operations 200 with historical snapshots preserved. The replay created no new provider upload; product mutations were not exercised in that session. No personal browser profile or session material was transferred. Existing endpoint envelopes, optimistic concurrency, cookie authentication and Origin checks are unchanged.

The database now contains 27 products, 9 variants, 5 product-attribute associations, 9 product images, 4 offers, 5 banners, 15 READY media and two retained, marked, CANCELLED synthetic inquiries. The approved 13 inquiry attempts returned two 201, ten 409 duplicate and one 429 rate limit. Concurrent variant requests yielded one success and one duplicate; read-only verification confirmed the server-authoritative simple and variant USD/SYP/rate snapshots. Never contact the synthetic records. The offer rows include expired and scheduled test cases. Preserve the 15 managed media records and do not interpret temporary test content as commercial approval.

Remaining release concerns: the Effect/mysql2 override candidate remains unadopted and vendor compatibility unconfirmed; phone-keyed throttling does not stop rotating-number abuse; backup restoration remains untested. The owner may deliver this supplement to frontend teams after review.
