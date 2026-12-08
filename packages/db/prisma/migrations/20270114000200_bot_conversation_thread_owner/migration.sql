-- A named conversation has a bot owner without using the bot's unique main thread slot.
ALTER TABLE "threads" DROP CONSTRAINT "threads_owner_chk";
ALTER TABLE "threads" ADD CONSTRAINT "threads_owner_chk" CHECK (
  num_nonnulls("botId", "groupId", "externalConversationId", "helperBotId", "conversationBotId") = 1
) NOT VALID;
