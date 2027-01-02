-- Additive reservation tables: legacy hashes are intentionally not trusted or backfilled.
CREATE TABLE "MediaContentIdentity" (
  "cloudName" TEXT NOT NULL,
  "sha256" CHAR(64) NOT NULL,
  "mediaId" UUID NOT NULL,
  CONSTRAINT "MediaContentIdentity_pkey" PRIMARY KEY ("cloudName", "sha256"),
  CONSTRAINT "MediaContentIdentity_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "ManagedMedia"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MediaContentIdentity_mediaId_key" ON "MediaContentIdentity"("mediaId");
CREATE TABLE "MediaUploadKey" (
  "id" UUID NOT NULL,
  "mediaId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MediaUploadKey_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MediaUploadKey_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "ManagedMedia"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "MediaUploadKey_mediaId_idx" ON "MediaUploadKey"("mediaId");

-- Preserve every attachment and its ID. Permit sharing across owners while
-- retaining uniqueness inside each gallery and indexes for reference checks.
DROP INDEX "ProductImage_publicId_key";
DROP INDEX "ServiceImage_publicId_key";
DROP INDEX "Category_imagePublicId_key";
DROP INDEX "Brand_logoPublicId_key";
DROP INDEX "HomepageBanner_imagePublicId_key";
CREATE UNIQUE INDEX "ProductImage_productId_publicId_key" ON "ProductImage"("productId", "publicId");
CREATE UNIQUE INDEX "ServiceImage_serviceId_publicId_key" ON "ServiceImage"("serviceId", "publicId");
CREATE INDEX "ProductImage_publicId_idx" ON "ProductImage"("publicId");
CREATE INDEX "ServiceImage_publicId_idx" ON "ServiceImage"("publicId");
CREATE INDEX "Category_imagePublicId_idx" ON "Category"("imagePublicId");
CREATE INDEX "Brand_logoPublicId_idx" ON "Brand"("logoPublicId");
CREATE INDEX "HomepageBanner_imagePublicId_idx" ON "HomepageBanner"("imagePublicId");
