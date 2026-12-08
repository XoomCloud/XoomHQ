import { Trans, useLingui } from "@lingui/react/macro";
import { Button, Dialog, DialogContent, DialogTitle, Input } from "@rakazo/ui-web";
import { useInfiniteQuery } from "@tanstack/react-query";
import { MessagesSquare } from "lucide-react";
import { useId, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { IconTooltip } from "../../../components/IconTooltip";
import { useSave, useSpaceQueries } from "../../../lib/query/query";
import { rpc } from "../../../lib/query/rpc";
import { errorText } from "../../../lib/query/user-error";

export function BotThreads({
  botId,
  conversationThreadId,
}: {
  botId: string;
  conversationThreadId?: string;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const field = useId();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const listKey = useSpaceQueries().threads.listBotThreads.queryKey({ input: { botId } });
  const list = useInfiniteQuery({
    queryKey: listKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      rpc.threads.listBotThreads({ botId, before: pageParam }, { signal }),
    getNextPageParam: (page) => page.nextCursor,
    enabled: open,
  });
  function switchThread(id?: string) {
    setOpen(false);
    void navigate(id ? `${pathname}?thread=${encodeURIComponent(id)}` : pathname);
  }
  const create = useSave({
    save: (name: string, client) => client.threads.createBotThread({ botId, title: name }),
    stale: [listKey],
    onSaved: ({ id }) => switchThread(id),
    failed: t`Could not create the thread`,
  });
  const threads = list.data?.pages.flatMap((page) => page.threads) ?? [];
  return (
    <>
      <IconTooltip label={t`Threads`}>
        <Button
          variant="floating"
          size="icon-lg"
          aria-label={t`Threads`}
          data-active={conversationThreadId ? "" : undefined}
          className="app-no-drag"
          onClick={() => setOpen(true)}
        >
          <MessagesSquare strokeWidth={1.75} className="size-4.5" />
        </Button>
      </IconTooltip>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogTitle>
            <Trans>Threads</Trans>
          </DialogTitle>
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (title.trim() && !create.pending) create.run(title.trim());
            }}
          >
            <label htmlFor={field}>
              <Trans>Thread name</Trans>
            </label>
            <div className="flex gap-2">
              <Input
                id={field}
                value={title}
                maxLength={80}
                onChange={(event) => setTitle(event.target.value)}
              />
              <Button disabled={!title.trim() || create.pending} type="submit">
                <Trans>New thread</Trans>
              </Button>
            </div>
          </form>
          {list.error || create.error ? (
            <p role="alert">{errorText(list.error ?? create.error)}</p>
          ) : null}
          <div className="flex flex-col items-stretch">
            <Button
              variant="ghost"
              className="justify-start"
              onClick={() => switchThread()}
              aria-current={!conversationThreadId}
            >
              <Trans>Main chat</Trans>
            </Button>
            {threads.map((thread) => (
              <Button
                key={thread.id}
                variant="ghost"
                className="justify-start"
                aria-current={thread.id === conversationThreadId}
                onClick={() => switchThread(thread.id)}
              >
                <span className="truncate" dir="auto">
                  {thread.title}
                </span>
              </Button>
            ))}
            {list.hasNextPage ? (
              <Button
                variant="ghost"
                disabled={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                <Trans>Load more</Trans>
              </Button>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
