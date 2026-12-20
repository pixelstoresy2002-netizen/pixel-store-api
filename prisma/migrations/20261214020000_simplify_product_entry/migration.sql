-- LAP-92: Arabic remains authoritative; English product content is optional.
-- Existing rows, identifiers, media, offers, variants, attributes, and inquiry
-- snapshots are preserved without rewriting values.
ALTER TABLE "Product" ALTER COLUMN "nameEn" DROP NOT NULL;
ALTER TABLE "Product" ALTER COLUMN "descriptionEn" DROP NOT NULL;
