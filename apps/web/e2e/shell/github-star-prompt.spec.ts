import { expect, test } from "@playwright/test";
import {
  activeBotId,
  captureScreenshot,
  clickAndWaitForRpc,
  completeOnboarding,
  rpc,
  signup,
} from "../helpers/helpers";

test("chat does not show the star prompt from an earlier build", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await signup(page, `star-prompt-${Date.now()}@rakazo.test`, "password12", "Sample");
  await completeOnboarding(page);
  await rpc(page, "onboarding/dismissFocus", { botId: activeBotId(page) });
  await page.evaluate(() => localStorage.setItem("rakazo.githubStarPrompt.sent", "5"));

  const composer = page.getByRole("combobox", { name: /Message/ });
  await composer.fill("What should I work on today?");
  await clickAndWaitForRpc(
    page,
    page.getByRole("button", { name: "Send", exact: true }),
    "threads/send",
  );
  await expect(page.getByRole("complementary", { name: "Star on GitHub" })).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByTestId("transcript").getByText("What should I work on today?", {
      exact: true,
    }),
  ).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("rakazo.githubStarPrompt.sent"))).toBe("5");
  await expect(page.getByRole("complementary", { name: "Star on GitHub" })).toHaveCount(0);
  await expect(page.locator('a[href*="github.com/"]')).toHaveCount(0);
  await captureScreenshot(page, testInfo, "chat-without-github-prompt");
});
