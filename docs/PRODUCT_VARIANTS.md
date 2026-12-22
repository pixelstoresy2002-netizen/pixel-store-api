# Single-axis product variants (LAP-90)

The initial-configuration POST described below is pending backend deployment; confirm the deployed API version before using it in production.

Admin manages variants through `PATCH /api/admin/products`, using the same
allowlisted Better Auth session, exact Admin origin validation, JSON envelope,
and `expectedUpdatedAt` optimistic concurrency as other product changes.

## Create a hidden variant product

`POST /api/admin/products` creates the product and initial variants in one transaction. It always sets `isActive: false` when `variantConfiguration` is supplied, even if publication is enabled. Simple-product POSTs without this field retain their existing behavior. Use active category and brand UUIDs:

```json
{
  "slug": "sample-variant-product",
  "nameAr": "منتج متعدد الخيارات",
  "priceUsdCents": 1000,
  "categoryId": "11111111-1111-4111-8111-111111111111",
  "brandId": "22222222-2222-4222-8222-222222222222",
  "variantConfiguration": {
    "enabled": true,
    "axisName": "Capacity",
    "variants": [{ "value": "64 GB", "priceUsdCents": 1000, "stockStatus": "ON_REQUEST", "sortOrder": 0, "isActive": true }]
  }
}
```

An initial configuration must be enabled, have at least one active value and unique normalized values. Omit variant IDs and `imageId` at creation: a new product has no owned images. Invalid input returns `400 VALIDATION_ERROR` before persistence. After creation, use the returned product and variant IDs and `updatedAt` in a PATCH. An image may only be attached if it already belongs to that product. Initial `priceUsdCents` is the required product-level price; variant prices determine the representative price. New products have no offers; existing product offers must be disabled before enabling variants.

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

Variant-aware catalog, detail, and inquiry paths are implemented. While
`PIXEL_STORE_VARIANT_PUBLICATION` is disabled, publishing variant-enabled
products is rejected with `409 VARIANT_PUBLIC_RELEASE_REQUIRED`. Enabling
variants with an active offer returns `409 VARIANT_OFFER_CONFLICT`.

Customer requests store `variantIdSnapshot`, `variantAxisNameSnapshot`, and
`variantValueSnapshot`, alongside the existing USD, SYP, and rate snapshots.
See [the public variant and inquiry contract](VARIANT_PUBLIC_AND_INQUIRY_CONTRACT.md).
