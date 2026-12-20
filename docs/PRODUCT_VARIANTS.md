# Single-axis product variants (LAP-90)

Admin manages variants through `PATCH /api/admin/products`, using the same
allowlisted Better Auth session, exact Admin origin validation, JSON envelope,
and `expectedUpdatedAt` optimistic concurrency as other product changes.

## Request

Supply the product `id`, the `updatedAt` value most recently returned by the
API, and a complete configuration update. An existing variant retains its
identity only when its `id` is included; omit `id` only to create a new value.

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "expectedUpdatedAt": "2026-12-14T10:00:00.000Z",
  "variantConfiguration": {
    "enabled": true,
    "axisName": "Capacity",
    "variants": [
      {
        "id": "550e8400-e29b-41d4-a716-446655440002",
        "value": "64 GB",
        "priceUsdCents": 800,
        "stockStatus": "IN_STOCK",
        "sortOrder": 0,
        "isActive": true
      },
      {
        "value": "128 GB",
        "priceUsdCents": 1200,
        "stockStatus": "OUT_OF_STOCK",
        "imageId": "550e8400-e29b-41d4-a716-446655440001",
        "sortOrder": 1,
        "isActive": true
      }
    ]
  }
}
```

`priceUsdCents` is an integer USD-cent amount. There is no editable SYP price.
`imageId`, when supplied, must identify an existing ProductImage owned by the
same product. Values are normalized (trimmed, collapsed whitespace, case-folded)
and must be unique per product, including archived values. `sortOrder` followed
by stable `id` determines display order. Set `isActive: false` to archive a
variant; never delete a value that may later be referenced by a request.

## Responses and safety rules

The returned product DTO includes:

```json
{
  "variants": {
    "enabled": true,
    "axisName": "Capacity",
    "items": [{ "id": "...", "value": "64 GB", "priceUsdCents": 800, "stockStatus": "IN_STOCK", "imageId": null, "imageUrl": null, "sortOrder": 0, "isActive": true }],
    "representative": { "priceUsdCents": 800, "stockStatus": "IN_STOCK", "hasAvailableVariant": true }
  }
}
```

All values are written in one transaction. A stale `expectedUpdatedAt`, unique
SKU/slug/value collision, or zero-row conditional product update returns `409
PRODUCT_CONFLICT`. Invalid variant data returns `400 INVALID_VARIANT`; an image
that is missing or belongs to another product returns `404
INVALID_VARIANT_IMAGE`.

To disable variants, first archive every active value, then submit
`{ "enabled": false }`; otherwise the API returns `409
VARIANT_DISABLE_CONFLICT`.

## Availability and release gate

`IN_STOCK` values are preferred; `ON_REQUEST` values remain requestable; an
`OUT_OF_STOCK` value is unavailable. The representative family price is the
lowest active requestable value. When none are requestable, it is the lowest
active value and the family is `OUT_OF_STOCK`. Simple products continue to use
their product-level price and stock status.

Until LAP-93 makes public catalog/detail/inquiry contracts variant-aware, the
API rejects enabling variants on an active product with `409
VARIANT_PUBLIC_RELEASE_REQUIRED`. It also rejects enabling when any offer is
enabled with `409 VARIANT_OFFER_CONFLICT`; offers are product-level and cannot
safely price individual variants. Configure variants only on an inactive,
offer-free product until the public release work is complete.

## LAP-93 dependency

This task deliberately leaves public catalog cards, product-detail selection, and
`POST /api/customer-interest` on the existing simple-product contract. LAP-93
must expose active variants, use the representative pricing rule above, require
an eligible selected variant for a variant-enabled inquiry, and save immutable
`variantIdSnapshot`, `variantAxisNameSnapshot`, `variantValueSnapshot`, and
`variantPriceUsdCentsSnapshot` fields. Existing CustomerRequest price/product
snapshots remain untouched and valid.
