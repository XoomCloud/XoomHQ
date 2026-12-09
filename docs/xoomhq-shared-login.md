# Shared sign-in for XoomHQ servers

XoomHQ's built-in OpenID Connect connection supports a shared [Dex](https://dexidp.io/)
login service. Each XoomHQ server has a separate client ID and secret, an exact HTTPS return
address, and a choice of Google Workspace, Microsoft Entra, or both. Users open their own
server and choose **Continue with Company SSO**. Dex offers the providers configured for that server.
XoomHQ creates and stores the app session on the customer's deployment.

## Register the two provider apps once

Choose the broker's public HTTPS issuer, such as `https://auth.example.com`. Both providers
use its exact callback, `https://auth.example.com/callback`. If the broker is mounted on
a path such as `https://auth.example.com/sso`, include `/sso` in the callback as well.

- **Google Auth Platform.** Create an External audience and an OAuth client of type **Web
  application**. Add the broker callback under **Authorized redirect URIs**. For a pilot in
  Testing, add the Google Workspace accounts used for the test to **Test users**. For general
  use, publish the app and complete the applicable branding and domain verification.
  [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server)
- **Microsoft Entra.** Create a Web app registration in your own tenant. Select **Accounts in
  any organizational directory** and add the broker callback under **Redirect URIs**. Grant
  Microsoft Graph delegated **User.Read** and create a client secret. Record the secret
  **value**. Each customer's consent policy determines whether an administrator must approve
  their use of the app. [Microsoft multitenant app setup](https://learn.microsoft.com/en-us/entra/identity-platform/howto-convert-app-to-be-multi-tenant)

## Run the broker

From `infra/shared-login`, copy `deployments.example.json` to `deployments.json` and set the
public issuer and first deployment. Use a stable ID per deployment. Its `origin` is the exact
HTTPS address of the XoomHQ server, including a port if used. Set `googleDomain` to its Google
Workspace hosted domain and `microsoftTenant` to its Entra **Directory (tenant) ID**. Omit the
provider the customer does not use. Confirm the domain and tenant ID with their administrator.

Create an operator-only `broker.env` file using the unquoted fields below. Generate each XoomHQ
client secret independently with `openssl rand -hex 32`. The environment key uses the
deployment ID in uppercase with underscores in place of hyphens.

```dotenv
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
MICROSOFT_CLIENT_ID=
MICROSOFT_CLIENT_SECRET=
XOOMHQ_CLIENT_SECRET_EXAMPLE_COMPANY=
```

```sh
chmod 600 broker.env
node --env-file=broker.env render-config.mjs deployments.json > dex.json.tmp && mv dex.json.tmp dex.json
chmod 644 dex.json
docker compose -p xoomhq-shared-login up -d
```

Point the public HTTPS ingress for the issuer at `127.0.0.1:5556`. Route the full issuer path
to Dex, including its prefix when using one. Check that
`<issuer>/.well-known/openid-configuration` is reachable from the customer's server and
advertises the exact issuer URL. Mount the persistent `state` volume on a machine with
encrypted storage and include it in backups so signing keys survive recreation.

## Run the broker on Vercel with PostgreSQL

Create a separate Container project and connect a dedicated Neon PostgreSQL database to its
production environment. Deploy the files in `infra/shared-login/vercel` as the project root.
Set the function region to match the database and set `PORT=5556`.

Set `"storage": "postgres"` and the broker's HTTPS issuer in `deployments.json`. Render the
configuration using the same command as for Compose. Upload the result as the sensitive
`XOOMHQ_DEX_CONFIG` environment variable. Set the provider credentials and each server's
broker client secret as separate environment variables. Keep the rendered configuration and
credential files outside the deployment source.

Dex connects to `PGHOST_UNPOOLED` using `PGDATABASE`, `PGUSER`, and `PGPASSWORD`. The
configuration uses TLS with certificate verification. PostgreSQL holds the broker's signing
keys and login state across container restarts. Verify that the issuer at
`/.well-known/openid-configuration` matches the configured domain and that the public keys
at `/keys` stay the same after a redeployment. Check that the configured callback is
reachable without a Vercel team login before testing each provider from a pilot server.

## Wire each customer server into the broker

1. Add the deployment in `deployments.json` and add its own secret in `broker.env`.
   Use the exact public HTTPS origin the users enter, including its port if it uses a
   non-default one. The renderer registers `<origin>/api/auth/callback/oidc` for that
   client. If the hostname or port changes, update the deployment entry, re-render,
   and deploy the new broker configuration before distributing the new URL.
   For a Compose broker, run `docker compose -p xoomhq-shared-login up -d --force-recreate`.
   For Vercel, update `XOOMHQ_DEX_CONFIG` in Production and create a new deployment.
2. Set the following in that XoomHQ server's environment and restart its API. If the server
   already uses OIDC, use a staging instance for the pilot. Changing the issuer on an existing
   deployment requires users to link the new provider from their existing account.

   ```dotenv
   OIDC_ISSUER=https://auth.example.com
   OIDC_NAME="Company SSO"
   OIDC_CLIENT_ID=example-company
   OIDC_CLIENT_SECRET=<value of XOOMHQ_CLIENT_SECRET_EXAMPLE_COMPANY from broker.env>
   OIDC_ALLOW_SIGNUP_BYPASS=false
   OIDC_REAUTHENTICATION_ENABLED=false
   AUTH_PASSWORD_ENABLED=false
   ```

   Set `OIDC_REAUTHENTICATION_ENABLED=false` for Dex. Broker sign-in can reuse the
   upstream Google or Microsoft session, so it cannot serve as fresh identity proof for
   sensitive actions. Configure transactional email for confirmation codes for users
   who signed up through SSO and have no local password.

3. Set the deployment's [signup and allowlist settings](self-host-accounts.md#who-can-sign-up).
   For a pilot, allow only the exact test email addresses. On an existing password
   deployment, link users and confirm an admin can sign in through SSO before switching
   to SSO-only. Existing users can use **Link SSO** from account settings while password
   sign-in is still enabled. Invite new accounts into the appropriate XoomHQ organization.
   From the actual customer URL, click each provider button, including **XoomCloud Support**.
   Seeing the provider chooser alone does not verify the callback registration. Complete
   each tested login and confirm it returns to the correct server. Verify that a user
   outside the allowlist cannot create an account and that the wrong provider tenant or
   Workspace is rejected.

The provider registrations stay on the broker. Email and calendar connectors use separate
permissions. To disable broker sign-in on an existing deployment, restore its previous OIDC
settings or unset the broker OIDC settings and restart the API.

## Support sign-in across deployments

Register a dedicated single-tenant Microsoft Entra web app with the broker's `/callback` URL.
In its enterprise application, require assignment and assign the named support user
individually. Keep the support app credentials separate from the customer Microsoft app.
Set `supportMicrosoftTenant` in the broker's `deployments.json` to the support tenant's
directory ID. Set `XOOMHQ_SUPPORT_MICROSOFT_CLIENT_ID` and
`XOOMHQ_SUPPORT_MICROSOFT_CLIENT_SECRET` on the broker and redeploy its rendered configuration.
The renderer adds **XoomCloud Support** to every registered deployment's sign-in choices.

Store the two identity settings below in shared private deployment configuration and apply them
alongside each server's usual broker settings. These values are identical across deployments.
The support app secret stays on the broker and each server still has a distinct OIDC client
ID and secret.

```dotenv
OIDC_SUPPORT_EMAIL=support@example.com
OIDC_SUPPORT_USER_ID=<Entra user object ID>
AUTH_PASSWORD_ENABLED=false
```

Use broker-only sign-in on these servers. XoomHQ requires matching email, verified email claim,
connector and Entra object ID for the support account. During initial sign-in with registration
enabled, the bound account can join without an entry in `SIGNUP_ALLOWLIST`. It receives
server-admin access through the linked identity without an entry in `RAKAZO_ADMIN_EMAILS`.
Organization and Space memberships are managed separately by their owners.

For an existing deployment, verify the support email has no pre-existing local account before
enabling it. Test the support account and each customer provider on a pilot server. To revoke
access centrally, remove the Entra assignment, then revoke active sessions on each server.
Remove the support identity settings on any server where the role must be withdrawn immediately.

For the first pilot, use a regular browser. Google blocks OAuth in embedded sign-in
windows. Validate the desktop system-browser handoff before rolling out Google sign-in
to Electron users. [Google OAuth policies](https://developers.google.com/identity/protocols/oauth2/policies)
