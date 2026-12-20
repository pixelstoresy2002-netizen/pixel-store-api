-- Adds optional single-axis variants without changing existing product, image,
-- offer, or customer-request rows. This migration is forward-only.
ALTER TABLE "Product" ADD COLUMN "variantAxisName" TEXT;

CREATE TABLE "ProductVariant" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "value" TEXT NOT NULL,
    "normalizedValue" TEXT NOT NULL,
    "priceUsdCents" INTEGER NOT NULL,
    "stockStatus" "StockStatus" NOT NULL,
    "imageId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductVariant_priceUsdCents_nonnegative" CHECK ("priceUsdCents" >= 0),
    CONSTRAINT "ProductVariant_sortOrder_nonnegative" CHECK ("sortOrder" >= 0)
);

CREATE UNIQUE INDEX "ProductVariant_productId_normalizedValue_key"
  ON "ProductVariant"("productId", "normalizedValue");
CREATE INDEX "ProductVariant_productId_isActive_sortOrder_idx"
  ON "ProductVariant"("productId", "isActive", "sortOrder");
CREATE INDEX "ProductVariant_imageId_idx" ON "ProductVariant"("imageId");

ALTER TABLE "ProductVariant"
  ADD CONSTRAINT "ProductVariant_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductVariant"
  ADD CONSTRAINT "ProductVariant_imageId_fkey"
  FOREIGN KEY ("imageId") REFERENCES "ProductImage"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
