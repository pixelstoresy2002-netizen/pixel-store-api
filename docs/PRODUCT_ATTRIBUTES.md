# Flexible product attributes (LAP-91)

Technical attributes are informational specifications, not selectable variants.
They use protected `PATCH /api/admin/products`, Better Auth, exact Admin-origin
validation, JSON envelopes, and `expectedUpdatedAt` optimistic concurrency.

## Admin contract

`attributeConfiguration.items` is the complete ordered list for a product.
Existing association IDs retain that association; omit an existing ID to remove
only that association. Shared canonical definitions and values are never deleted.

```json
{
  "id": "product-uuid",
  "expectedUpdatedAt": "2026-12-14T12:00:00.000Z",
  "attributeConfiguration": {
    "items": [
      {
        "id": "existing-product-attribute-uuid",
        "nameAr": "الاتصال",
        "nameEn": "Connectivity",
        "valueAr": "لاسلكي",
        "valueEn": "Wireless",
        "sortOrder": 0
      },
      { "nameAr": "الواجهة", "valueAr": "USB 3.2", "sortOrder": 1 }
    ]
  }
}
```

Arabic `nameAr` and `valueAr` are required; English fields are optional and
clients fall back to Arabic. Whitespace is normalized; normalized names must be
unique per product. The maximum is 40 attributes per product, names are 80
characters, and values are 160 characters. Invalid associations return `400
INVALID_ATTRIBUTE`; identity/concurrency conflicts return `409 PRODUCT_CONFLICT`.

## Customer contract

Public product DTOs include ordered attributes with stable association,
definition, and value UUIDs plus `{ ar, en }` labels. `GET /api/catalog` accepts
repeated `attribute={definitionId}:{valueId}`. Values for the same definition
are ORed; different definitions are ANDed. The API accepts at most 20 pairs,
across 10 definitions and 20 values per definition; malformed pairs are ignored.
Attribute filters combine with category, brand, search, availability, price, and
pagination filters. The catalog response exposes bounded `attributeFilters`
metadata: at most 40 applicable definitions and 100 values each. LAP-95 should
use those stable UUIDs, never labels, as filter identifiers.

## Compatibility and migration

Existing `extraSpecs` JSON is preserved in the legacy public `specs` field. New
Admin writes use only relational attributes; products without attributes return
an empty array. Migration order is the initial migration, account issuer removal,
`20261214000000_add_product_variants`, then
`20261214010000_add_product_attributes`. Variant-aware public prices and inquiries are implemented. Publication remains gated until coordinated frontend compatibility is approved.
