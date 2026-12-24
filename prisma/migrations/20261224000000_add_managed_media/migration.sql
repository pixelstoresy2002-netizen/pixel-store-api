-- Forward-only ownership ledger. No existing media or product records are changed.
CREATE TABLE "ManagedMedia" (
  "id" UUID NOT NULL,
  "publicId" TEXT NOT NULL,
  "url" TEXT,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "sha256" CHAR(64) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ManagedMedia_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ManagedMedia_sizeBytes_check" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 3145728),
  CONSTRAINT "ManagedMedia_status_check" CHECK ("status" IN ('PENDING', 'READY'))
);
CREATE UNIQUE INDEX "ManagedMedia_publicId_key" ON "ManagedMedia"("publicId");
CREATE INDEX "ManagedMedia_status_createdAt_idx" ON "ManagedMedia"("status", "createdAt");
