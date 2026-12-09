import { Trans, useLingui } from "@lingui/react/macro";
import { Button, Dialog, DialogContent, DialogFooter, DialogTitle, Input } from "@rakazo/ui-web";
import { useInfiniteQuery } from "@tanstack/react-query";
import { MessagesSquare } from "lucide-react";
import { useDeferredValue, useId, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { IconTooltip } from "../../../components/IconTooltip";
import { useSave, useSpaceQueries } from "../../../lib/query/query";
import { useSpaceRpc } from "../../../lib/query/space-rpc";
import { errorText } from "../../../lib/query/user-error";

export function BotThreads({
  botId,
  conversationThreadId,
  openThreadIds,
}: {
  botId: string;
  conversationThreadId?: string;
  openThreadIds?: readonly string[];
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim()) || undefined;
  const field = useId();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const input = { botId, q };
  const listKey = queries.threads.listBotThreads.queryKey({ input });
  const list = useInfiniteQuery({
    queryKey: listKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      rpc.threads.listBotThreads({ ...input, before: pageParam }, { signal }),
    getNextPageParam: (page) => page.nextCursor,
    enabled: open,
  });
  function switchThread(id?: string) {
    setOpen(false);
    setSearch("");
    void navigate(id ? `${pathname}?thread=${encodeURIComponent(id)}` : pathname);
  }
  const create = useSave({
    save: (name: string, client) => client.threads.createBotThread({ botId, title: name }),
    stale: [queries.threads.listBotThreads.key()],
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
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSearch("");
        }}
      >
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
          <Input
            aria-label={t`Search threads`}
            type="search"
            placeholder={t`Search threads`}
            value={search}
            maxLength={80}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="flex flex-col items-stretch">
            <Button
              variant="ghost"
              className="justify-start"
              onClick={() => switchThread()}
              aria-current={!conversationThreadId}
            >
              <Trans>Main chat</Trans>
            </Button>
            {q && list.isSuccess && threads.length === 0 ? (
              <p role="status" className="px-3 py-2 text-body-sm text-muted-foreground">
                <Trans>No matching threads</Trans>
              </p>
            ) : null}
            {threads.map((thread) => (
              <Button
                key={thread.id}
                variant="ghost"
                className="justify-between gap-3"
                aria-current={thread.id === conversationThreadId}
                onClick={() => switchThread(thread.id)}
              >
                <span className="truncate" dir="auto">
                  {thread.title}
                </span>
                {thread.id !== conversationThreadId && !openThreadIds?.includes(thread.id) ? (
                  <span aria-hidden="true" className="shrink-0 text-body-sm text-muted-foreground">
                    <Trans>Reopen</Trans>
                  </span>
                ) : null}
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

export function RenameBotThreadDialog({
  thread,
  onClose,
}: {
  thread: { botId: string; id: string; title: string };
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [title, setTitle] = useState(thread.title);
  const trimmed = title.trim();
  const field = useId();
  const queries = useSpaceQueries();
  const rename = useSave({
    save: (name: string, client) =>
      client.threads.renameBotThread({ botId: thread.botId, threadId: thread.id, title: name }),
    stale: [
      queries.threads.listBotThreads.key(),
      queries.threads.sidebarBotThreads.key(),
      queries.threads.get.queryKey({ input: { botId: thread.botId, threadId: thread.id } }),
    ],
    onSaved: onClose,
    closesScreen: true,
    failed: t`Could not rename the thread`,
  });
  const canSave = trimmed && trimmed !== thread.title && !rename.pending;

  return (
    <Dialog open onOpenChange={(open) => !open && !rename.pending && onClose()}>
      <DialogContent showCloseButton={false}>
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSave) rename.run(trimmed);
          }}
        >
          <DialogTitle>
            <Trans>Rename thread</Trans>
          </DialogTitle>
          <label htmlFor={field} className="text-body">
            <Trans>Thread name</Trans>
            <Input
              id={field}
              autoFocus
              maxLength={80}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="mt-2"
            />
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={rename.pending} onClick={onClose}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={!canSave}>
              <Trans>Save</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
