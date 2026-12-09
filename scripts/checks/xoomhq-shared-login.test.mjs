import assert from "node:assert/strict";
import { test } from "node:test";
import { renderConfig } from "../../infra/shared-login/render-config.mjs";

const issuer = "https://auth.example.com/sso";
const first = {
  id: "first",
  origin: "https://first.example.com",
  googleDomain: "first.example.com",
};
const second = {
  id: "second",
  origin: "https://second.example.com",
  microsoftTenant: "12345678-abcd-4321-abcd-123456789012",
};

test("a customer can use only its own connectors and XoomHQ callback", () => {
  const config = renderConfig({ issuer, deployments: [first, second] });
  assert.deepEqual(
    config.staticClients.map(({ allowedConnectors, redirectURIs, secretEnv }) => ({
      allowedConnectors,
      redirectURIs,
      secretEnv,
    })),
    [
      {
        allowedConnectors: ["first-google"],
        redirectURIs: ["https://first.example.com/api/auth/callback/oidc"],
        secretEnv: "XOOMHQ_CLIENT_SECRET_FIRST",
      },
      {
        allowedConnectors: ["second-microsoft"],
        redirectURIs: ["https://second.example.com/api/auth/callback/oidc"],
        secretEnv: "XOOMHQ_CLIENT_SECRET_SECOND",
      },
    ],
  );
});

test("the two providers use the same fixed upstream callback and enforce customer identity settings", () => {
  const config = renderConfig({
    issuer,
    deployments: [{ ...first, microsoftTenant: second.microsoftTenant }],
  });
  const [google, microsoft] = config.connectors;
  assert.deepEqual(google.config.hostedDomains, [first.googleDomain]);
  assert.equal(microsoft.config.tenant, second.microsoftTenant);
  for (const connector of config.connectors) {
    assert.equal(connector.config.redirectURI, `${issuer}/callback`);
  }
});

test("an empty connector policy is rejected", () => {
  assert.throws(() =>
    renderConfig({ issuer, deployments: [{ ...first, googleDomain: undefined }] }),
  );
});

test("all broker clients retain their own providers and get the same support connector", () => {
  const config = renderConfig({
    issuer,
    supportMicrosoftTenant: second.microsoftTenant,
    deployments: [first, second],
  });
  assert.deepEqual(
    config.staticClients.map(({ allowedConnectors }) => allowedConnectors),
    [
      ["first-google", "xoomhq-support-admin"],
      ["second-microsoft", "xoomhq-support-admin"],
    ],
  );
  const support = config.connectors.find(({ id }) => id === "xoomhq-support-admin");
  assert.equal(support?.type, "microsoft");
  assert.equal(support?.config.tenant, second.microsoftTenant);
  assert.equal(support?.config.clientID, "$XOOMHQ_SUPPORT_MICROSOFT_CLIENT_ID");
  assert.equal(support?.config.redirectURI, `${issuer}/callback`);
});

test("a renamed deployment registers its new origin and port for both sign-in options", () => {
  const origin = "https://new-server.example.com:10000";
  const config = renderConfig({
    issuer,
    supportMicrosoftTenant: second.microsoftTenant,
    deployments: [{ ...first, origin }],
  });
  const [client] = config.staticClients;
  assert.deepEqual(client.redirectURIs, [`${origin}/api/auth/callback/oidc`]);
  assert.deepEqual(client.allowedConnectors, ["first-google", "xoomhq-support-admin"]);
});

test("support sign-in still requires a customer connector and a specific Entra tenant", () => {
  assert.throws(() =>
    renderConfig({ issuer, supportMicrosoftTenant: "common", deployments: [first] }),
  );
  assert.throws(() =>
    renderConfig({
      issuer,
      supportMicrosoftTenant: second.microsoftTenant,
      deployments: [{ ...first, googleDomain: undefined }],
    }),
  );
});

test("an unrestricted Microsoft tenant is rejected", () => {
  assert.throws(() =>
    renderConfig({ issuer, deployments: [{ ...second, microsoftTenant: "common" }] }),
  );
});

test("a duplicate Origin cannot be registered under a second customer", () => {
  assert.throws(() =>
    renderConfig({ issuer, deployments: [first, { ...second, origin: `${first.origin}/` }] }),
  );
});

test("PostgreSQL configuration uses the direct host and verifies the database certificate", () => {
  const config = renderConfig({ issuer, deployments: [first], storage: "postgres" });
  assert.equal(config.storage.type, "postgres");
  assert.equal(config.storage.config.host, "$PGHOST_UNPOOLED");
  assert.equal(config.storage.config.password, "$PGPASSWORD");
  assert.equal(config.storage.config.ssl.mode, "verify-full");
});
