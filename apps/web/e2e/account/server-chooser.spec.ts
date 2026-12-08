import { expect, test } from "@playwright/test";
import { captureScreenshot } from "../helpers/helpers";

test("the web app remembers and can change the custom server", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 840 });
  const firstServer = "https://first.example.test";
  const secondServer = "https://second.example.test";
  await page.route("https://*.example.test/sign-in", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Customer sign-in</h1>" }),
  );
  await page.goto("/connect");
  const address = page.getByRole("textbox", { name: "Server URL" });
  const continueToServer = page.getByRole("button", { name: "Continue to server" });
  await expect(page.getByRole("heading", { name: "Connect to your server" })).toBeVisible();
  await expect(page.getByText(/sign in to .*cloud/i)).toHaveCount(0);
  await captureScreenshot(page, testInfo, "connect-to-server");
  await address.fill("first.example.test");
  await continueToServer.click();
  await expect(page).toHaveURL(`${firstServer}/sign-in`);

  await page.goBack();
  await page.reload();
  const existing = page.getByRole("heading", { name: "Existing server" });
  const change = page.getByRole("button", { name: "Change server" });
  await expect(existing).toBeVisible();
  await expect(page.getByText(firstServer, { exact: true })).toBeVisible();
  await expect(address).toHaveCount(0);
  await captureScreenshot(page, testInfo, "existing-server");

  await change.click();
  await expect(address).toHaveValue(firstServer);
  await address.fill("http://second.example.test");
  await continueToServer.click();
  await expect(
    page.getByText("Enter a valid server address. Use HTTPS for public servers."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(existing).toBeVisible();
  await continueToServer.click();
  await expect(page).toHaveURL(`${firstServer}/sign-in`);

  await page.goBack();
  await change.click();
  await address.fill(secondServer);
  await continueToServer.click();
  await expect(page).toHaveURL(`${secondServer}/sign-in`);
  await page.goBack();
  await expect(existing).toBeVisible();
  await expect(page.getByText(secondServer, { exact: true })).toBeVisible();
});
