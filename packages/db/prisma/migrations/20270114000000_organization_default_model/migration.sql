ALTER TABLE "organization" ADD COLUMN "defaultModelConnectionId" TEXT;

ALTER TABLE "organization" ADD CONSTRAINT "organization_defaultModelConnectionId_fkey"
  FOREIGN KEY ("defaultModelConnectionId") REFERENCES "organization_model_connections"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
