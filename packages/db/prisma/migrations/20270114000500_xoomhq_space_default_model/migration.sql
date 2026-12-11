ALTER TABLE "spaces" ADD COLUMN "defaultModelConnectionId" TEXT;

ALTER TABLE "spaces" ADD CONSTRAINT "spaces_defaultModelConnectionId_fkey"
  FOREIGN KEY ("defaultModelConnectionId") REFERENCES "organization_model_connections"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
