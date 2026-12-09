import { expect, test } from "@playwright/test";
import {
  activeBotId,
  captureScreenshot,
  completeOnboarding,
  rpc,
  signup,
} from "../helpers/helpers";

test("a bot's named thread keeps its own transcript across navigation and reload", async ({
  page,
}, testInfo) => {
  await signup(page, `bot-threads-${Date.now()}@rakazo.test`, "password12", "Sample");
  await completeOnboarding(page);
  await rpc(page, "onboarding/dismissFocus", { botId: activeBotId(page) });

  const composer = page.getByRole("combobox", { name: /Message/ });
  const transcript = page.getByTestId("transcript");
  async function send(text: string) {
    await composer.fill(text);
    const response = page.waitForResponse("**/rpc/threads/send");
    await composer.press("Enter");
    expect((await response).ok()).toBe(true);
    await expect(transcript.getByText(text, { exact: true })).toBeVisible();
  }

  await send("Main chat message");
  await page.getByRole("button", { name: "Threads", exact: true }).click();
  await page.getByLabel("Thread name").fill("Quarterly planning");
  await page.getByRole("button", { name: "New thread", exact: true }).click();
  await expect(page).toHaveURL(/[?&]thread=/);
  await expect(page.getByTestId("bot-settings-trigger")).toHaveText("Quarterly planning");
  await expect(transcript.getByText("Main chat message", { exact: true })).toHaveCount(0);
  await send("Quarterly planning message");
  await page.reload();
  await expect(transcript.getByText("Quarterly planning message", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Threads", exact: true }).click();
  const threads = page.getByRole("dialog", { name: "Threads" });
  await expect(
    threads.getByRole("button", { name: "Quarterly planning", exact: true }),
  ).toBeVisible();
  await captureScreenshot(page, testInfo, "bot-thread-switcher");
  await threads.getByRole("button", { name: "Main chat", exact: true }).click();
  await expect(transcript.getByText("Main chat message", { exact: true })).toBeVisible();
  await expect(transcript.getByText("Quarterly planning message", { exact: true })).toHaveCount(0);
});

test("a thread started from the composer shows replies in the sidebar and can be closed", async ({
  page,
}, testInfo) => {
  await signup(page, `sidebar-thread-${Date.now()}@rakazo.test`, "password12", "Sample");
  await completeOnboarding(page);
  const botId = activeBotId(page);
  await rpc(page, "onboarding/dismissFocus", { botId });

  const composer = page.getByRole("combobox", { name: /Message/ });
  const request = "Plan the quarterly review. Include a short agenda.";
  const title = "Plan the quarterly review";
  await composer.fill(request);
  await captureScreenshot(page, testInfo, "bot-thread-composer-action");
  await page.getByRole("button", { name: "Start thread with this message", exact: true }).click();
  await expect(page).toHaveURL(/[?&]thread=/);
  const threadId = new URL(page.url()).searchParams.get("thread")!;
  const header = page.getByTestId("bot-settings-trigger");
  const transcript = page.getByTestId("transcript");
  const row = page.locator(`[data-sidebar-thread="${threadId}"]`);
  const botRow = page.locator(`[data-roster-bot-id="${botId}"]`);
  await expect(header).toHaveText(title);
  await expect(row).toHaveAttribute("aria-current", "page");
  await expect(transcript.getByText(request, { exact: true })).toBeVisible();
  await expect(botRow).not.toHaveAttribute("aria-current", "page");

  // The active chat on this device is main while another message comes into the saved thread.
  await botRow.click();
  await expect(page).not.toHaveURL(/[?&]thread=/);
  await expect(transcript.getByText(request, { exact: true })).toHaveCount(0);
  await rpc(page, "threads/send", {
    botId,
    threadId,
    text: "Write the agenda as bullets",
    clientNonce: "sidebar-thread-followup",
  });
  await expect(row).toHaveAttribute("data-roster-unread", "true");
  await expect(botRow).not.toHaveAttribute("data-roster-unread", "true");
  await captureScreenshot(page, testInfo, "bot-thread-sidebar-unread");

  await row.click();
  await expect(header).toHaveText(title);
  await expect(row).not.toHaveAttribute("data-roster-unread", "true");
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename thread" }).click();
  const rename = page.getByRole("dialog", { name: "Rename thread" });
  const renamed = "Quarterly % Review";
  await rename.getByLabel("Thread name").fill(renamed);
  await rename.getByRole("button", { name: "Save" }).click();
  await expect(rename).toHaveCount(0);
  await expect(header).toHaveText(renamed);
  await expect(row).toHaveText(renamed);
  await expect(transcript.getByText(request, { exact: true })).toBeVisible();
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Close thread" }).click();
  await expect(page).not.toHaveURL(/[?&]thread=/);
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(row).toHaveCount(0);

  // Put the renamed thread beyond the first page and match its literal percent sign.
  for (let index = 0; index < 30; index++) {
    await rpc(page, "threads/createBotThread", { botId, title: `Quarterly notes ${index}` });
  }
  await page.getByRole("button", { name: "Threads", exact: true }).click();
  const selector = page.getByRole("dialog", { name: "Threads" });
  const result = selector.getByRole("button", { name: renamed, exact: true });
  await expect(selector.getByRole("button", { name: "Load more" })).toBeVisible();
  await expect(result).toHaveCount(0);
  await selector
    .getByRole("searchbox", { name: "Search threads" })
    .fill("plan the quarterly review");
  await expect(selector.getByText("No matching threads")).toBeVisible();
  await selector.getByRole("searchbox", { name: "Search threads" }).fill("quarterly %");
  await expect(result.getByText("Reopen")).toBeVisible();
  await expect(
    selector.getByRole("button", { name: "Quarterly notes 0", exact: true }),
  ).toHaveCount(0);
  await captureScreenshot(page, testInfo, "bot-thread-search");
  await result.click();
  await expect(row).toHaveAttribute("aria-current", "page");
  await expect(header).toHaveText(renamed);
  await expect(transcript.getByText(request, { exact: true })).toBeVisible();
});
