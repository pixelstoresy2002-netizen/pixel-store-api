# Verified public pre-launch inventory

Read-only HTTP observation on 2026-12-24. This is a snapshot, not a claim that records are approved final commercial inventory. No database or authenticated API was accessed. Recheck before use.

- `GET https://api.pixelstoreonline.com/api/health` returned 200 `{ "status": "ok" }`.
- `GET /api/catalog?limit=100` returned 200, total 24, 24 simple families, and `attributeFilters: []`. No public variant family was observed.
- `GET /api/content?section=catalog&section=homepage&section=offers&section=services&section=settings` returned 200: 0 offers, 0 banners, 3 services and public settings. No active-offer product can currently be named from that response.
- `GET /api/version` returned 404 on the current deployment. The local endpoint is not evidence of the active production SHA.

## Public product slugs

`rog-strix-g16`, `thinkpad-t14-used`, `redragon-k617`, `razer-huntsman-v3`, `gpro-superlight-2`, `hyperx-cloud-3`, `moondrop-aria-2`, `pny-rtx-4070-super`, `ryzen-7800x3d`, `pcbuild-pixel-nebula`, `lenovo-loq-15`, `asus-zephyrus-g14-used`, `asus-vivobook-15`, `logitech-mx-keys-s`, `logitech-pebble-k380s`, `mx-master-3s`, `redragon-m916`, `razer-hammerhead`, `asus-tuf-b650`, `kingston-ddr5-32gb`, `kingston-kc3000-1tb`, `psu-850w-gold`, `case-panoramic-argb`, `anker-100w-gan`. Product detail `GET /api/products/rog-strix-g16` returned 200 with `data.item`, integer `priceUsdCents:149000` and an empty gallery; its primary image `cat-laptops` is a frontend visual key, not an HTTPS image URL. Price and availability are observed values, not approved current business facts.

## Services and media

Public service slugs: `cooling-solutions`, `hardware-maintenance`, `security-cameras`. `GET /api/services/cooling-solutions` returned 200. Its `/assets/services/cooling-1.svg` resolves to 200 `image/svg+xml` on `https://pixelstoreonline.com`, but returns 404 on the API origin. Relative service paths must be resolved against the Customer origin; no ownership or license conclusion follows from availability. At that public-data observation no catalog Cloudinary image had been verified; a later test-only upload is documented in BACKEND_MVP_PROGRESS.md.

## Catalog identifiers and examples

Public catalog metadata includes category UUID `64fa542b-9889-476a-9738-30e7f09cc6e0` (`laptops`) and brand UUID `107a7978-39f1-452e-8a9a-844ae30bb738` (`asus`). Catalog query parameters use **slugs**, not these metadata UUIDs:

- `GET /api/catalog?category=laptops&brand=asus&availability=IN_STOCK&minPriceUsd=100&maxPriceUsd=2000` returned 200, total 3 at observation time.
- `GET /api/catalog?availability=ON_REQUEST` returned 200, total 1 (`pcbuild-pixel-nebula`).
- `GET /api/catalog?onlyOffers=1` returned 200, total 0.
- `GET /api/catalog?sort=price-asc&limit=2` returned 200, total 24.

No actual attribute definition/value IDs were returned in `attributeFilters`, so no real attribute-filter combination can yet be supplied. Once actual IDs exist, use repeated `attribute=<definition-uuid>%3A<value-uuid>` parameters: OR within a definition and AND across definitions. Do not substitute invented IDs as live examples.

## Public settings and currency

At observation, settings returned store name `بيكسل ستور — PIXEL STORE` / `PIXEL STORE`, `usdToSypRate: 12500` SYP per USD, phone `+963 933 811 106`, `whatsapp:null`, `email:null`, empty Arabic/English address, and null Facebook/Instagram. Values are observed pre-launch data; the exchange rate and contacts need current owner review before commercial use. Do not infer WhatsApp availability. Server inquiry snapshots convert USD cents with integer arithmetic: `(usdCents * usdToSypRate + 50) / 100`, integer division, rounding half up to whole SYP. Existing snapshots do not change when settings change.

The observed `data.settings` object was:

```json
{
  "storeName": {"ar":"بيكسل ستور — PIXEL STORE","en":"PIXEL STORE"},
  "storeDescription": {"ar":"أجهزة لابتوب، قطع كمبيوتر، تجميعات مكتبية، وملحقات الألعاب والعمل","en":"Laptops, PC Components, Custom Builds, & Gaming / Office Peripherals"},
  "usdToSypRate":12500,
  "contact":{"phone":"+963 933 811 106","whatsapp":null,"email":null,"address":{"ar":"","en":""},"facebook":null,"instagram":null}
}
```

## Subsequent read-only verification

Public HTTP checks returned 200 for health, docs, OpenAPI, Postman, catalog, `rog-strix-g16`, content and `cooling-solutions`; the published OpenAPI reported version 3.1.0 and 14 operations. `/api/version` and `/integration/customer` returned 404, and anonymous `GET /api/admin/attributes` returned 401 `ADMIN_AUTH_REQUIRED`. Catalog still returned total 24 with zero attribute filters; content returned zero offers, three services and rate 12500. Customer-origin OPTIONS for inquiry returned 204 with its exact allowed origin and Content-Type/Authorization headers. These checks do not identify the active deployment SHA or exercise an inquiry mutation.
