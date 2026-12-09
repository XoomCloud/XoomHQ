import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const deploymentIdPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const dnsLabel = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const domainPattern = new RegExp(`^(?:${dnsLabel}\\.)+${dnsLabel}$`, "i");
const tenantPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const supportConnectorId = "xoomhq-support-admin";

function httpsUrl(value, label, allowPath = false) {
  if (typeof value !== "string") throw new Error(`${label} must be an HTTPS URL`);
  const url = URL.parse(value);
  if (
    url?.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (!allowPath && url.pathname !== "/")
  ) {
    throw new Error(`${label} must be an HTTPS URL without credentials, query, or fragment`);
  }
  return allowPath ? url.href.replace(/\/+$/, "") : url.origin;
}

function brokerStorage(type) {
  if (type === undefined || type === "sqlite3") {
    return { type: "sqlite3", config: { file: "/var/dex/shared-login.db" } };
  }
  if (type !== "postgres") throw new Error("Storage must be sqlite3 or postgres");
  return {
    type: "postgres",
    config: {
      host: "$PGHOST_UNPOOLED",
      database: "$PGDATABASE",
      user: "$PGUSER",
      password: "$PGPASSWORD",
      port: 5432,
      connectionTimeout: 10,
      maxOpenConns: 2,
      maxIdleConns: 1,
      connMaxLifetime: 300,
      ssl: { mode: "verify-full", caFile: "/etc/ssl/certs/ca-certificates.crt" },
    },
  };
}

export function renderConfig(input) {
  const issuer = httpsUrl(input?.issuer, "Issuer", true);
  const storage = brokerStorage(input.storage);
  if (!Array.isArray(input?.deployments) || input.deployments.length === 0) {
    throw new Error("Configure at least one deployment");
  }

  const origins = new Set();
  const ids = new Set();
  const connectors = [];
  const staticClients = [];
  const redirectURI = `${issuer}/callback`;

  for (const deployment of input.deployments) {
    const { id, googleDomain, microsoftTenant } = deployment ?? {};
    if (typeof id !== "string" || id.length > 50 || !deploymentIdPattern.test(id) || ids.has(id)) {
      throw new Error(
        "Every deployment needs a unique lowercase ID with letters, numbers, or hyphens",
      );
    }
    const origin = httpsUrl(deployment.origin, `Origin for ${id}`);
    if (origins.has(origin)) throw new Error(`Duplicate XoomHQ origin for ${id}`);
    origins.add(origin);
    ids.add(id);

    const allowedConnectors = [];
    if (googleDomain !== undefined) {
      if (typeof googleDomain !== "string" || !domainPattern.test(googleDomain)) {
        throw new Error(`Invalid Google Workspace domain for ${id}`);
      }
      const connectorId = `${id}-google`;
      allowedConnectors.push(connectorId);
      connectors.push({
        type: "google",
        id: connectorId,
        name: "Google",
        config: {
          clientID: "$GOOGLE_CLIENT_ID",
          clientSecret: "$GOOGLE_CLIENT_SECRET",
          redirectURI,
          hostedDomains: [googleDomain.toLowerCase()],
          promptType: "select_account",
        },
      });
    }
    if (microsoftTenant !== undefined) {
      if (typeof microsoftTenant !== "string" || !tenantPattern.test(microsoftTenant)) {
        throw new Error(`Microsoft tenant for ${id} must be a directory ID`);
      }
      const connectorId = `${id}-microsoft`;
      allowedConnectors.push(connectorId);
      connectors.push({
        type: "microsoft",
        id: connectorId,
        name: "Microsoft",
        config: {
          clientID: "$MICROSOFT_CLIENT_ID",
          clientSecret: "$MICROSOFT_CLIENT_SECRET",
          redirectURI,
          tenant: microsoftTenant.toLowerCase(),
          promptType: "select_account",
          scopes: ["User.Read"],
        },
      });
    }
    // Dex interprets an empty list as allowing all connectors.
    if (allowedConnectors.length === 0) throw new Error(`Enable a sign-in provider for ${id}`);

    staticClients.push({
      id,
      name: "XoomHQ",
      secretEnv: `XOOMHQ_CLIENT_SECRET_${id.toUpperCase().replaceAll("-", "_")}`,
      redirectURIs: [`${origin}/api/auth/callback/oidc`],
      allowedConnectors,
      ssoSharedWith: [],
    });
  }

  const config = {
    issuer,
    storage,
    web: { http: "0.0.0.0:5556" },
    frontend: { issuer: "XoomHQ" },
    oauth2: {
      grantTypes: ["authorization_code"],
      responseTypes: ["code"],
      skipApprovalScreen: true,
      pkce: { enforce: true, codeChallengeMethodsSupported: ["S256"] },
    },
    expiry: { idTokens: "5m" },
    enablePasswordDB: false,
    staticClients,
    connectors,
  };
  return input.supportMicrosoftTenant === undefined
    ? config
    : addSupportConnector(config, input.supportMicrosoftTenant);
}

export function addSupportConnector(config, tenant) {
  if (typeof tenant !== "string" || !tenantPattern.test(tenant)) {
    throw new Error("The Microsoft support tenant must be a directory ID");
  }
  if (config.connectors.some(({ id }) => id === supportConnectorId)) {
    throw new Error("The Microsoft support connector is already configured");
  }
  const staticClients = config.staticClients.map((client) => {
    if (!client.allowedConnectors?.length) {
      throw new Error(`Configure a connector allowlist for ${client.id}`);
    }
    return { ...client, allowedConnectors: [...client.allowedConnectors, supportConnectorId] };
  });
  return {
    ...config,
    staticClients,
    connectors: [
      ...config.connectors,
      {
        type: "microsoft",
        id: supportConnectorId,
        name: "XoomCloud Support",
        config: {
          clientID: "$XOOMHQ_SUPPORT_MICROSOFT_CLIENT_ID",
          clientSecret: "$XOOMHQ_SUPPORT_MICROSOFT_CLIENT_SECRET",
          redirectURI: `${config.issuer}/callback`,
          tenant: tenant.toLowerCase(),
          promptType: "select_account",
          scopes: ["User.Read"],
        },
      },
    ],
  };
}

function checkCredentials(config, env) {
  const credentials = config.connectors.flatMap(({ config: { clientID, clientSecret } }) => [
    clientID.slice(1),
    clientSecret.slice(1),
  ]);
  for (const key of new Set(credentials)) {
    if (!env[key]?.trim()) throw new Error(`Set ${key} in broker.env`);
  }

  const secrets = new Set();
  for (const { secretEnv } of config.staticClients) {
    const secret = env[secretEnv];
    if (!secret || !/^[a-f0-9]{64}$/.test(secret) || secrets.has(secret)) {
      throw new Error(`Set ${secretEnv} to a unique secret generated with openssl rand -hex 32`);
    }
    secrets.add(secret);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const input = JSON.parse(readFileSync(process.argv[2] ?? "deployments.json", "utf8"));
    const config = renderConfig(input);
    checkCredentials(config, process.env);
    process.stdout.write(`${JSON.stringify(config, null, 2)}\n`);
  } catch (error) {
    // A JSON parse error can contain fragments of operator input.
    console.error(error instanceof SyntaxError ? "Invalid deployments JSON" : error.message);
    process.exitCode = 1;
  }
}
