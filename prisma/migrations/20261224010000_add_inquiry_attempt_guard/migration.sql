-- Forward-only, isolated inquiry concurrency and abuse guard; no customer records are changed.
CREATE TABLE "InquiryAttemptGuard" (
  "keyHash" CHAR(64) NOT NULL,
  "attempts" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InquiryAttemptGuard_pkey" PRIMARY KEY ("keyHash"),
  CONSTRAINT "InquiryAttemptGuard_attempts_check" CHECK ("attempts" BETWEEN 1 AND 11)
);
CREATE INDEX "InquiryAttemptGuard_expiresAt_idx" ON "InquiryAttemptGuard"("expiresAt");
