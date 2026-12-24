# Variant public and inquiry contract (LAP-93)

Variant-enabled products remain one catalog family. Their representative price is
the lowest active requestable (`IN_STOCK` or `ON_REQUEST`) variant price. If no
active value is requestable, the lowest active value is retained and the family
is `OUT_OF_STOCK`. Archived values are never public. Catalog price, availability,
sorting, filtering, counts, and pagination use this same family calculation.

Product detail returns `variantSelection`: `axisName`, active ordered `items`,
representative pricing, and `defaultSelectionId`. Each item contains its stable
ID, integer-cent price, stock status, `requestable`, and `imageUrl`; image URL
falls back to the product gallery. The default is the first requestable value by
configured sort order then ID. Simple products have `enabled:false` and require
no selection.

`POST /api/customer-interest` accepts optional `variantId`. It is required for a
variant family, rejected for a simple product, and must identify an active,
requestable value owned by the product. `ON_REQUEST` is accepted. The server
uses current product/variant price and exchange rate; client prices are ignored.
`400 VARIANT_SELECTION_REQUIRED`, `400 INVALID_VARIANT_SELECTION`, and `409
VARIANT_UNAVAILABLE` tell a stale client to refresh the detail response.

Customer requests retain nullable immutable `variantIdSnapshot`,
`variantAxisNameSnapshot`, and `variantValueSnapshot`; the existing USD/SYP/rate
snapshots remain authoritative. Admin request reads return the stored snapshot,
never current variant labels or prices.

Variant publication remains disabled unless `PIXEL_STORE_VARIANT_PUBLICATION`
is set to exactly `enabled`. The owner approved pre-launch activation on 2026-12-24; the actual Vercel setting remains unverified. Verify API, Customer selector (LAP-94/95), and Admin views (LAP-96/97) during coordinated acceptance. Apply migrations in order:
init, account issuer removal, variants, attributes, simplified entry, then
`20261214030000_add_customer_request_variant_snapshots`. All are additive;
existing requests remain valid. Production migrations were applied and verified; see the release runbook.
