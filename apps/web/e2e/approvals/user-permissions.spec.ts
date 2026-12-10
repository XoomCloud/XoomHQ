import { expect, test } from "@playwright/test";
import type { AccessProfile } from "@rakazo/contracts";
import { captureScreenshot, completeOnboarding, signup } from "../helpers/helpers";

test("an Owner edits a user's role, managed Space and individual permission", async ({
  page,
}, testInfo) => {
  const email = `permissions-owner-${Date.now()}@rakazo.test`;
  await signup(page, email, "password12", "Example Owner");
  await completeOnboarding(page);

  let profile: AccessProfile = { role: "standard", managedSpaceIds: [], tiers: {} };
  let revision: string | null = null;
  await page.route("**/rpc/permissions/current", (route) =>
    route.fulfill({
      json: { json: { enabled: true, owner: true, canGrantOwner: true, allowed: [] } },
    }),
  );
  await page.route("**/rpc/permissions/users", (route) =>
    route.fulfill({
      json: { json: [{ id: "lead", name: "Example Lead", email: "lead@example.test" }] },
    }),
  );
  await page.route("**/rpc/permissions/user", (route) =>
    route.fulfill({
      json: {
        json: {
          owner: false,
          profile,
          revision,
          spaces: [{ id: "operations", name: "Operations", organization: "Example Company" }],
        },
      },
    }),
  );
  await page.route("**/rpc/permissions/save", (route) => {
    profile = route.request().postDataJSON().json.profile;
    revision = "2026-10-02T09:00:00.000Z";
    return route.fulfill({ json: { json: { revision } } });
  });

  await page.goto("/admin/permissions");
  await page.getByLabel("Find a user").fill("Lead");
  await page.getByRole("combobox", { name: "User", exact: true }).click();
  await page.getByRole("option", { name: "Example Lead (lead@example.test)" }).click();
  await page.getByRole("combobox", { name: "Role", exact: true }).click();
  await expect(page.getByRole("option", { name: "Owner", exact: true })).toBeVisible();
  await page.getByRole("option", { name: "Super User", exact: true }).click();
  await page.getByRole("switch", { name: "Operations" }).click();
  await page.getByRole("combobox", { name: "Organize bots and sections" }).click();
  await page.getByRole("option", { name: "Standard", exact: true }).click();
  const saved = page.waitForResponse("**/rpc/permissions/save");
  await page.getByRole("button", { name: "Save permissions" }).click();
  expect((await saved).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Save permissions" })).toBeDisabled();
  expect(profile).toEqual({
    role: "super",
    managedSpaceIds: ["operations"],
    tiers: { botRoster: "standard" },
  });
  await page.getByLabel("Find a user").scrollIntoViewIfNeeded();
  await captureScreenshot(page, testInfo, "user-permissions");
});
