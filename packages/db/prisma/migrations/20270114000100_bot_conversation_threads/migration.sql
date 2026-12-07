ALTER TABLE "threads" ADD COLUMN "conversationBotId" TEXT, ADD COLUMN "conversationTitle" TEXT;

ALTER TABLE "threads" ADD CONSTRAINT "threads_conversationBotId_fkey"
  FOREIGN KEY ("conversationBotId") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "threads_conversationBotId_createdAt_id_idx"
  ON "threads" ("conversationBotId", "createdAt", "id");
