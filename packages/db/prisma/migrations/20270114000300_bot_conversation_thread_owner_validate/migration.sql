-- Validate in a separate migration so ordinary reads and writes can continue during the scan.
ALTER TABLE "threads" VALIDATE CONSTRAINT "threads_owner_chk";
