import { Trans } from "@lingui/react/macro";
import { normalizeServerUrl } from "@rakazo/contracts/network-host";
import { Button, Field, FieldError, FieldGroup, FieldLabel, Input } from "@rakazo/ui-web";
import type { FormEvent } from "react";
import { useState } from "react";
import { webBrand } from "../../brand";
import { createStoredPreference } from "../../lib/preferences/stored-preference";
import { useInstallPrompt } from "../../pwa/use-install-prompt";
import { AuthFrame } from "./Auth";

const lastServer = createStoredPreference({
  key: "xoomhq:last-custom-server",
  parse: (raw) => normalizeServerUrl(raw ?? ""),
  serialize: (origin) => origin,
});

export default function ServerChooserPage() {
  const existing = lastServer.use();
  const [changing, setChanging] = useState(false);
  const [serverUrl, setServerUrl] = useState("");
  const [invalid, setInvalid] = useState(false);
  const install = useInstallPrompt();
  const editing = changing || existing === null;

  function submit(event: FormEvent) {
    event.preventDefault();
    const origin = editing ? normalizeServerUrl(serverUrl) : existing;
    if (!origin) {
      setInvalid(true);
      return;
    }
    lastServer.set(origin);
    setChanging(false);
    window.location.assign(new URL("/sign-in", origin));
  }

  return (
    <AuthFrame
      onSubmit={submit}
      title={editing ? <Trans>Connect to your server</Trans> : <Trans>Existing server</Trans>}
    >
      <div className="flex w-full flex-col gap-2">
        {editing ? (
          <FieldGroup>
            <Field data-invalid={invalid || undefined}>
              <FieldLabel htmlFor="server-url">
                <Trans>Server URL</Trans>
              </FieldLabel>
              <Input
                id="server-url"
                name="server-url"
                inputMode="url"
                placeholder="https://app.example.com"
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                required
                size="xl"
                value={serverUrl}
                aria-invalid={invalid}
                aria-describedby={invalid ? "server-url-error" : undefined}
                onChange={(event) => {
                  setServerUrl(event.target.value);
                  setInvalid(false);
                }}
              />
              {invalid ? (
                <FieldError id="server-url-error">
                  <Trans>Enter a valid server address. Use HTTPS for public servers.</Trans>
                </FieldError>
              ) : null}
            </Field>
          </FieldGroup>
        ) : (
          <p dir="ltr" className="mb-2 break-all text-center text-body-sm text-muted-foreground">
            {existing}
          </p>
        )}
        <Button type="submit" size="xl">
          <Trans>Continue to server</Trans>
        </Button>
        {existing && (
          <Button
            type="button"
            size="xl"
            variant="text"
            onClick={() => {
              setServerUrl(existing);
              setInvalid(false);
              setChanging(!changing);
            }}
          >
            {editing ? <Trans>Back</Trans> : <Trans>Change server</Trans>}
          </Button>
        )}
        {install ? (
          <Button type="button" size="xl" variant="text" onClick={install}>
            <Trans>Install {webBrand.name}</Trans>
          </Button>
        ) : null}
      </div>
    </AuthFrame>
  );
}
