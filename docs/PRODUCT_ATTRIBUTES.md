# Flexible product attributes (LAP-91)

The protected attribute reference endpoint, ID-based writes, and `createMissing` option described below are pending backend deployment. Existing production supports text-based PATCH without this option.

Technical attributes are informational specifications, not selectable variants.
They use protected `PATCH /api/admin/products`, Better Auth, exact Admin-origin
validation, JSON envelopes, and `expectedUpdatedAt` optimistic concurrency.

## Admin contract

`GET /api/admin/products?q=<sku>` returns paginated product DTOs; select the matching product by `id` because `q` is a search, not an exact ID lookup. Each `data.items[]` contains `updatedAt`, `attributes`, and `variants`. An attribute is `{id, definitionId, valueId, name:{ar,en}, value:{ar,en}, sortOrder, createdAt, updatedAt}`. `id` identifies the product association, not the shared definition or value. English attribute labels can be null. There is no Admin product-by-ID endpoint.

`GET /api/admin/attributes?page=1&limit=20` requires an approved Admin session and returns `{requestId,data:{items,pagination}}`. Each item is `{definitionId,valueId,name:{ar,en},value:{ar,en}}`. Pages cover canonical values, including those not used by public products; definitions without values do not appear. Default page size is 20, maximum 50. Paginate through `totalPages`. IDs are stable; labels may not be unique across languages.

Example reference response (UUIDs are placeholders):

```json
{
  "requestId": "example-request-id",
  "data": {
    "items": [{"definitionId":"33333333-3333-4333-8333-333333333333","valueId":"44444444-4444-4444-8444-444444444444","name":{"ar":"الاتصال","en":"Connectivity"},"value":{"ar":"لاسلكي","en":null}}],
    "pagination": {"page":1,"limit":20,"total":1,"totalPages":1}
  }
}
```

For example, `GET /api/admin/products?q=PXL-1` returns a `data.items` array. An attribute in the matching product looks like:

```json
{"id":"22222222-2222-4222-8222-222222222222","definitionId":"33333333-3333-4333-8333-333333333333","valueId":"44444444-4444-4444-8444-444444444444","name":{"ar":"الاتصال","en":"Connectivity"},"value":{"ar":"لاسلكي","en":null},"sortOrder":0,"createdAt":"2026-12-14T12:00:00.000Z","updatedAt":"2026-12-14T12:00:00.000Z"}
```

For an existing product, send the **complete** intended association list via `PATCH /api/admin/products` with its last `updatedAt` as `expectedUpdatedAt`:

```json
{
  "id": "11111111-1111-4111-8111-111111111111",
  "expectedUpdatedAt": "2026-12-14T12:00:00.000Z",
  "attributeConfiguration": {
    "items": [{
      "id": "22222222-2222-4222-8222-222222222222",
      "definitionId": "33333333-3333-4333-8333-333333333333",
      "valueId": "44444444-4444-4444-8444-444444444444",
      "sortOrder": 0
    }]
  }
}
```

The optional item `id` must be an association belonging to this product; omit it to create an association. The selected value must belong to the selected definition. Each definition may occur only once per product. Keep every association that should remain: omitted association IDs are removed. To remove all, send `"attributeConfiguration":{"items":[]}`; to remove one, send the full list without that item. Shared definitions and values are not deleted. Omit `attributeConfiguration` entirely to leave associations untouched; `null` is invalid. `extraSpecs`, variants, and unrelated fields remain unchanged when omitted. POST product creation does not accept attributes: save them with PATCH after creation.

Text-based items remain supported: `{nameAr,valueAr,sortOrder,nameEn?,valueEn?,id?}`. Names and values are trimmed and whitespace-normalized for canonical matching. Arabic name/value are required, limited to 80/160 characters; English is optional, nullable and similarly bounded. Existing canonical text is reused and existing English translations are not modified. For compatibility with existing Admin clients, omitting `createMissing` or sending `true` allows creation of a missing shared definition or value. Send `"createMissing":false` to reject missing canonical text with `400 INVALID_ATTRIBUTE`. Creating a new value under an existing definition is rejected when both supplied and stored English definition labels are nonempty and differ after normalization. Callers should prefer IDs from the reference endpoint. There is no standalone shared definition/value administration or translation-editing API.

At most 40 items are accepted. Malformed payloads, duplicate normalized text names or repeated definition IDs return `400 VALIDATION_ERROR`. A foreign/repeated association ID, missing definition/value, a value belonging to a different definition, a mixed text/ID duplicate definition, missing text with `createMissing:false`, or a conflicting English definition label when creating a value returns `400 INVALID_ATTRIBUTE`. A stale `expectedUpdatedAt` or uniqueness conflict returns `409 PRODUCT_CONFLICT`; refresh and retry. For example:

```json
{"requestId":"example-request-id","error":{"code":"INVALID_ATTRIBUTE","message":"Attribute association identifiers are invalid."}}
```

```json
{"requestId":"example-request-id","error":{"code":"PRODUCT_CONFLICT","message":"Product changed or SKU/slug already exists."}}
```

All writes are transactional. The success envelope contains the reloaded `data.item` product DTO with updated association IDs and timestamps. List/query count and page reads are separate, so concurrent changes can shift pagination.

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
