-- Adds canonical technical attributes after the LAP-90 variant migration.
-- Existing products and legacy extraSpecs JSON remain untouched.
CREATE TABLE "AttributeDefinition" (
    "id" UUID NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "nameEn" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AttributeDefinition_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AttributeValue" (
    "id" UUID NOT NULL,
    "attributeDefinitionId" UUID NOT NULL,
    "normalizedValue" TEXT NOT NULL,
    "valueAr" TEXT NOT NULL,
    "valueEn" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AttributeValue_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductAttribute" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "attributeDefinitionId" UUID NOT NULL,
    "attributeValueId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProductAttribute_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductAttribute_sortOrder_nonnegative" CHECK ("sortOrder" >= 0)
);

CREATE UNIQUE INDEX "AttributeDefinition_normalizedName_key" ON "AttributeDefinition"("normalizedName");
CREATE UNIQUE INDEX "AttributeValue_attributeDefinitionId_normalizedValue_key" ON "AttributeValue"("attributeDefinitionId", "normalizedValue");
CREATE INDEX "AttributeValue_attributeDefinitionId_idx" ON "AttributeValue"("attributeDefinitionId");
CREATE UNIQUE INDEX "ProductAttribute_productId_attributeDefinitionId_key" ON "ProductAttribute"("productId", "attributeDefinitionId");
CREATE INDEX "ProductAttribute_productId_sortOrder_idx" ON "ProductAttribute"("productId", "sortOrder");
CREATE INDEX "ProductAttribute_attributeDefinitionId_attributeValueId_productId_idx" ON "ProductAttribute"("attributeDefinitionId", "attributeValueId", "productId");

ALTER TABLE "AttributeValue" ADD CONSTRAINT "AttributeValue_attributeDefinitionId_fkey"
  FOREIGN KEY ("attributeDefinitionId") REFERENCES "AttributeDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductAttribute" ADD CONSTRAINT "ProductAttribute_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductAttribute" ADD CONSTRAINT "ProductAttribute_attributeDefinitionId_fkey"
  FOREIGN KEY ("attributeDefinitionId") REFERENCES "AttributeDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductAttribute" ADD CONSTRAINT "ProductAttribute_attributeValueId_fkey"
  FOREIGN KEY ("attributeValueId") REFERENCES "AttributeValue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
