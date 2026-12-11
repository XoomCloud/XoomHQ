CREATE TABLE "sso_access_grants" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "spaceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_access_grants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sso_access_grants_email_normalized" CHECK ("email" = lower(btrim("email")))
);

CREATE INDEX "sso_access_grants_email_idx" ON "sso_access_grants"("email");
CREATE INDEX "sso_access_grants_organizationId_spaceId_idx"
    ON "sso_access_grants"("organizationId", "spaceId");
CREATE UNIQUE INDEX "sso_access_grants_email_organizationId_spaceId_key"
    ON "sso_access_grants"("email", "organizationId", "spaceId") NULLS NOT DISTINCT;

ALTER TABLE "sso_access_grants" ADD CONSTRAINT "sso_access_grants_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sso_access_grants" ADD CONSTRAINT "sso_access_grants_spaceId_organizationId_fkey"
    FOREIGN KEY ("spaceId", "organizationId") REFERENCES "spaces"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
