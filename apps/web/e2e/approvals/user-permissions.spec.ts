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

  await page.goto("/app");
  await page.getByTestId("user-menu-trigger").click();
  const shortcut = page.getByRole("button", { name: "User permissions", exact: true });
  await expect(shortcut).toBeVisible();
  await captureScreenshot(page, testInfo, "user-permissions-account-menu");
  await shortcut.click();
  await expect(page).toHaveURL(/\/admin\/permissions$/);
  await page.getByLabel("Find a user").fill("Lead");
  await page.getByRole("combobox", { name: "User", exact: true }).click();
  await page.getByRole("option", { name: "Example Lead (lead@example.test)" }).click();
  await page.getByRole("combobox", { name: "Role", exact: true }).click();
  await expect(page.getByRole("option", { name: "Owner", exact: true })).toBeVisible();
  await page.getByRole("option", { name: "Super User", exact: true }).click();
  await page.getByRole("switch", { name: "Operations" }).click();
  await page.getByRole("combobox", { name: "Organize bots and sections" }).click();
  await page.getByRole("option", { name: "Disabled", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Organize bots and sections" })).toContainText(
    "Disabled",
  );
  const saved = page.waitForResponse("**/rpc/permissions/save");
  await page.getByRole("button", { name: "Save permissions" }).click();
  expect((await saved).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Save permissions" })).toBeDisabled();
  expect(profile).toEqual({
    role: "super",
    managedSpaceIds: ["operations"],
    tiers: { botRoster: "disabled" },
  });
  await page.getByLabel("Find a user").scrollIntoViewIfNeeded();
  await captureScreenshot(page, testInfo, "user-permissions");
});

test("support connects a subscription and edits the selected user's account approvals", async ({
  page,
}, testInfo) => {
  const email = `support-settings-${Date.now()}@rakazo.test`;
  await signup(page, email, "password12", "Example Support");
  await completeOnboarding(page);
  await page.route("**/rpc/permissions/current", (route) =>
    route.fulfill({
      json: {
        json: {
          enabled: true,
          owner: true,
          canGrantOwner: true,
          canManageUserSettings: true,
          allowed: [],
        },
      },
    }),
  );
  await page.route("**/rpc/permissions/users", (route) =>
    route.fulfill({
      json: { json: [{ id: "staff", name: "Example Staff", email: "staff@example.test" }] },
    }),
  );
  await page.route("**/rpc/permissions/user", (route) =>
    route.fulfill({
      json: {
        json: {
          owner: false,
          profile: { role: "standard", managedSpaceIds: [], tiers: {} },
          spaces: [{ id: "operations", name: "Operations", organization: "Example Company" }],
          revision: null,
        },
      },
    }),
  );
  let saved: unknown;
  let subscription: unknown;
  let finished = false;
  await page.route("**/rpc/supportSettings/execute", (route) => {
    const payload = route.request().postDataJSON().json;
    const { procedure } = payload;
    if (procedure === "autoReview/set") saved = payload;
    if (procedure === "models/list")
      return route.fulfill({
        json: {
          json: [
            {
              provider: "example",
              providerName: "Example",
              subscriptionName: "Example subscription",
              id: "example-model",
              label: "Example model",
              billing: "subscription",
              signIn: "device-code",
            },
          ],
        },
      });
    if (procedure === "models/beginOAuth") {
      subscription = payload;
      return route.fulfill({
        json: {
          json: {
            mode: "device-code",
            loginId: "example-attempt",
            userCode: "ABCD-1234",
            provider: "example",
            verificationUri: "https://example.test/activate",
            expiresInSeconds: 600,
          },
        },
      });
    }
    if (procedure === "models/completeOAuth")
      return route.fulfill({ json: { json: { status: finished ? "ready" : "pending" } } });
    if (procedure === "models/finishOAuth")
      return route.fulfill({ json: { json: { id: "example-connection" } } });
    const output =
      procedure === "autoReview/get" || procedure === "autoReview/set"
        ? {
            mode: saved ? "ask" : "auto",
            enabled: !saved,
            checkerAvailable: true,
            skipApprovals: false,
          }
        : procedure === "models/role"
          ? { primary: null, backups: [] }
          : procedure === "models/organizationConnections/available"
            ? { connections: [], canManage: false, selectedId: null }
            : [];
    return route.fulfill({ json: { json: output } });
  });

  await page.goto("/admin/permissions");
  await page.getByRole("combobox", { name: "User", exact: true }).click();
  await page.getByRole("option", { name: "Example Staff (staff@example.test)" }).click();
  await page.getByRole("button", { name: "Edit user settings" }).click();
  const settings = page.getByTestId("support-user-settings");
  await settings.getByRole("button", { name: "Connect a subscription" }).click();
  const dialog = page.getByRole("dialog", { name: "Connect a subscription" });
  await dialog.getByRole("combobox", { name: "Provider" }).click();
  await page.getByRole("option", { name: "Example subscription" }).click();
  await dialog.getByRole("button", { name: "Start sign-in" }).click();
  await expect(dialog.getByText("ABCD-1234")).toBeVisible();
  expect(subscription).toMatchObject({
    userId: "staff",
    spaceId: "operations",
    procedure: "models/beginOAuth",
    input: { provider: "example", codePage: true },
  });
  await captureScreenshot(page, testInfo, "support-connect-subscription");
  finished = true;
  await expect(dialog).toBeHidden({ timeout: 15_000 });

  await settings.getByRole("combobox", { name: "Settings", exact: true }).click();
  await page.getByRole("option", { name: "Approvals", exact: true }).click();
  const response = page.waitForResponse(
    (res) =>
      res.url().endsWith("/rpc/supportSettings/execute") &&
      res.request().postDataJSON().json.procedure === "autoReview/set",
  );
  await settings.getByRole("button", { name: "Ask", exact: true }).click();
  expect((await response).ok()).toBe(true);
  expect(saved).toEqual({
    userId: "staff",
    spaceId: "operations",
    procedure: "autoReview/set",
    input: { scope: "account", mode: "ask" },
  });
  await expect(
    settings.getByText("Asks before sending, spending or changing anything in your apps."),
  ).toBeVisible();
  await captureScreenshot(page, testInfo, "support-user-settings");
});
