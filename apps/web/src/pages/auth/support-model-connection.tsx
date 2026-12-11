import { Trans, useLingui } from "@lingui/react/macro";
import { providerDisplayName } from "@rakazo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldLabel,
  OptionSelect,
  toast,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorNotice } from "../../components/ErrorNotice";
import { SubscriptionSignInSteps } from "../../components/models/SubscriptionSignInSteps";
import { PageLoading } from "../../components/PageLoading";
import { useCopyText } from "../../lib/copy-text";
import { useModelOAuthSignIn } from "../../lib/models/use-model-oauth-signin";
import { useSpaceQueries } from "../../lib/query/query";
import { errorDetails } from "../../lib/query/user-error";

export function SupportModelConnection({ userLabel }: { userLabel: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="secondary" />}>
        <Trans>Connect a subscription</Trans>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Connect a subscription</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans>
              Sign in at the provider with the subscription account for {userLabel}. If another
              account is active there, switch accounts before approving.
            </Trans>
          </DialogDescription>
        </DialogHeader>
        {open ? <SubscriptionForm onConnected={() => setOpen(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function SubscriptionForm({ onConnected }: { onConnected: () => void }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const catalog = useQuery(queries.models.list.queryOptions());
  const [provider, setProvider] = useState<string | null>(null);
  const [codeCopied, copyCode] = useCopyText();
  const signIn = useModelOAuthSignIn({
    onError: (message) => toast.error(message),
    onFinished: async () => {
      await queryClient.invalidateQueries({ queryKey: queries.models.key() });
      toast.success(t`Subscription connected`);
      onConnected();
    },
  });

  if (catalog.isError)
    return (
      <ErrorNotice error={errorDetails(catalog.error, t`Could not load subscription providers`)} />
    );
  if (catalog.isPending) return <PageLoading />;
  const providers = new Map(
    catalog.data.filter((entry) => entry.signIn).map((entry) => [entry.provider, entry]),
  );
  const selected = provider ? providers.get(provider) : undefined;
  const start = () => {
    if (selected) void signIn.startSubscriptionSignIn({ provider: selected.provider });
  };
  if (!providers.size)
    return (
      <p className="text-body-sm text-muted-foreground">
        <Trans>No subscription providers are available.</Trans>
      </p>
    );

  return (
    <>
      <Field>
        <FieldLabel htmlFor="support-subscription-provider">
          <Trans>Provider</Trans>
        </FieldLabel>
        <OptionSelect
          id="support-subscription-provider"
          value={provider}
          placeholder={t`Choose a provider`}
          options={Array.from(providers.values(), (entry) => ({
            value: entry.provider,
            label: providerDisplayName(entry, "sign-in"),
          }))}
          disabled={signIn.oauthPending || Boolean(signIn.oauth)}
          onValueChange={setProvider}
        />
      </Field>
      {selected ? (
        <SubscriptionSignInSteps
          oauth={signIn.oauth}
          setup={selected.signInSetup}
          startLabel={<Trans>Start sign-in</Trans>}
          starting={signIn.oauthPending}
          onStart={start}
          onRestart={() => {
            signIn.cancelOAuthAttempt("replaced");
            start();
          }}
          codeCopied={codeCopied}
          onCopyCode={copyCode}
          pasteCode={signIn.pasteCode}
          onPasteCodeChange={signIn.setPasteCode}
          onSubmitCode={() => void signIn.submitOAuthCode()}
          onPageOpened={() => signIn.reportSignInStep("page_opened")}
        />
      ) : null}
    </>
  );
}
