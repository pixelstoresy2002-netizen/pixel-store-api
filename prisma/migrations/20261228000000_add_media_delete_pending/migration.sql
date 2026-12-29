-- Preserve existing media while allowing recoverable provider deletion.
-- The check is replaced atomically; no records are modified or removed.
BEGIN;
ALTER TABLE "ManagedMedia" DROP CONSTRAINT "ManagedMedia_status_check";
ALTER TABLE "ManagedMedia" ADD CONSTRAINT "ManagedMedia_status_check"
  CHECK ("status" IN ('PENDING', 'READY', 'DELETE_PENDING'));
COMMIT;
