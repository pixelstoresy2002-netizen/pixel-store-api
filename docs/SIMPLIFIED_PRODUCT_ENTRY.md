# Simplified product entry (LAP-92)

`POST /api/admin/products` remains protected by the API-host Better Auth
session, `ADMIN_EMAILS` allowlist, and exact Admin origin validation. It returns
the usual `{ requestId, data: { item } }` success envelope or the established
safe error envelope.

## Create

Required fields are `slug`, Arabic `nameAr`, integer `priceUsdCents`,
`categoryId`, and `brandId`. `sku` is optional: omit it (or send an empty
string) and the API generates an internal `PXL-...` identifier. The database
unique constraint remains authoritative. Generated SKU collisions are retried a
bounded number of times; a final collision returns `409 PRODUCT_CONFLICT`.

Explicit SKUs remain supported for backward compatibility. They are never
regenerated during ordinary PATCH operations and product IDs and slugs remain
canonical identifiers.

```json
{
  "slug": "gaming-laptop-16",
  "nameAr": "حاسوب ألعاب 16 بوصة",
  "priceUsdCents": 129900,
  "categoryId": "550e8400-e29b-41d4-a716-446655440001",
  "brandId": "550e8400-e29b-41d4-a716-446655440002"
}
```

`descriptionAr` is optional on initial creation for compatibility with the
existing basic-product endpoint; when omitted it starts as `nameAr`. Arabic
description updates remain non-empty when supplied.

## Arabic-first content and PATCH semantics

`nameEn` and `descriptionEn` are optional. Missing, `null`, or empty-string
English values are stored as `null`; the API never invents a translation.
Public product, featured-product, and offer-product presentation falls back to
Arabic when English content is absent. Existing supplied translations are kept.

PATCH omission preserves the stored field. To clear optional English content,
send `null` or an empty string. Arabic name and any supplied Arabic description
must be non-empty.

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440010",
  "expectedUpdatedAt": "2026-12-14T12:00:00.000Z",
  "nameEn": null,
  "descriptionEn": ""
}
```

The response item keeps the existing Admin DTO shape. Its bilingual display
fields use Arabic as the English display fallback; the Admin editor should keep
the optional English inputs blank unless a merchant supplies a translation.
All existing `variantConfiguration` and `attributeConfiguration` PATCH rules,
transactionality, and optimistic concurrency remain unchanged.

## Errors and deployment

Invalid input is `400 VALIDATION_ERROR`; missing category/brand is `404
INVALID_REFERENCE`; duplicate explicit SKU/slug or exhausted generated-SKU
retry is `409 PRODUCT_CONFLICT`. Authentication and origin failures remain
`401`/`403`.

The required additive migration is
`20261214020000_simplify_product_entry`, after the initial migration, account
issuer removal, `20261214000000_add_product_variants`, and
`20261214010000_add_product_attributes`. It only makes `Product.nameEn` and
`Product.descriptionEn` nullable. Do not apply migrations until the normal
deployment review; it preserves all existing product, offer, media, variant,
attribute, and customer-request data.

## LAP-96 Admin handoff

When this API version is deployed, remove mandatory SKU, English name, and
English description validation from the Admin form. Submit only the required
Arabic-first create fields. Keep an optional advanced SKU field only if needed
for legacy inventory imports; do not display a generated SKU as merchant input.
For PATCH, omit untouched English fields and send `null` to clear one. Continue
to send the last API `updatedAt` value and render 409 conflicts for refresh.
