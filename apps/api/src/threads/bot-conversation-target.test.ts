import type { Actor } from "@rakazo/contracts";
import { threadSendInput } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { IsolationError } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { resolveThreadTarget } from "./thread-target.js";

const actor = { spaceId: "space-one", userId: "user-one" } as Actor;
const bot = { id: "bot-one", thread: { id: "main-thread" } };

function database(child: { id: string; conversationTitle: string } | null = null) {
  const findChild = vi.fn().mockResolvedValue(child);
  const prisma = {
    bot: { findFirst: vi.fn().mockResolvedValue(bot) },
    thread: { findFirst: findChild },
  } as unknown as PrismaClient;
  return { prisma, findChild };
}

describe("bot conversation thread targeting", () => {
  it("continues to use the main thread for existing clients", async () => {
    const { prisma, findChild } = database();
    await expect(resolveThreadTarget(prisma, actor, { botId: bot.id })).resolves.toMatchObject({
      threadId: "main-thread",
    });
    expect(findChild).not.toHaveBeenCalled();
  });

  it("scopes explicit child lookup to the requested bot and authenticated Space", async () => {
    const child = { id: "child-thread", conversationTitle: "Project update" };
    const { prisma, findChild } = database(child);
    await expect(
      resolveThreadTarget(prisma, actor, { botId: bot.id, threadId: child.id }),
    ).resolves.toMatchObject({
      threadId: child.id,
      conversationTitle: child.conversationTitle,
    });
    expect(findChild).toHaveBeenCalledWith({
      where: { id: child.id, spaceId: actor.spaceId, conversationBotId: bot.id },
      select: { id: true, conversationTitle: true },
    });
  });

  it("rejects an unavailable child without falling back to the main thread", async () => {
    const { prisma } = database();
    await expect(
      resolveThreadTarget(prisma, actor, { botId: bot.id, threadId: "another-bots-thread" }),
    ).rejects.toBeInstanceOf(IsolationError);
    expect(
      threadSendInput.safeParse({ groupId: "group-one", threadId: "child-thread", text: "Hello" })
        .success,
    ).toBe(false);
  });
});
