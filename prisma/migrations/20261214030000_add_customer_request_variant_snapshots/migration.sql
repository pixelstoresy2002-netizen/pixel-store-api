-- LAP-93: nullable immutable variant context preserves all historical simple-product requests.
-- No foreign key is intentional: a snapshot must survive later variant archival or deletion.
ALTER TABLE "CustomerRequest"
  ADD COLUMN "variantIdSnapshot" UUID,
  ADD COLUMN "variantAxisNameSnapshot" TEXT,
  ADD COLUMN "variantValueSnapshot" TEXT;

CREATE INDEX "CustomerRequest_variantIdSnapshot_createdAt_idx"
  ON "CustomerRequest"("variantIdSnapshot", "createdAt");
