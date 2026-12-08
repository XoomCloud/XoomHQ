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
