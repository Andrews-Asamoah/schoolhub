import { MESSAGE_RECIPIENT_GROUPS, type MessageRecipientGroup } from "@schoolhub/shared";
import { toast } from "@/components/ui/toaster";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Inbox, LoaderCircle, Mail, MailOpen, MessageSquare, Plus, Reply, Search, Send, UserRound, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { PortalModal } from "./portal-modal";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { apiFetch } from "@/lib/api";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { FormattedMessageBody, MessageBodyField, legacyMessagePlainText } from "@/components/ui/message-body-field";
import { InlineError } from "@/components/ui/inline-error";

interface MessageContact {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: string;
  roles: string[];
}
interface MessageRecipientReceipt {
  id: string;
  recipientId: string;
  isRead: boolean;
  readAt: string | null;
  recipient?: { id: string; name: string; email: string } | null;
}
interface SchoolMessage {
  id: string;
  subject: string;
  body: string;
  bodyHtml?: string | null;
  createdAt: string;
  sender: { id: string; name: string; email: string; image: string | null };
  recipients: MessageRecipientReceipt[];
  _count?: { recipients: number };
}
const RECIPIENT_GROUP_LABELS: Record<MessageRecipientGroup, string> = {
  student: "Students",
  guardian: "Guardians",
  teacher: "Teachers",
};

function sentRecipientLabel(message: SchoolMessage, fallback: string) {
  const count = message._count?.recipients ?? message.recipients.length;
  if (count > message.recipients.length) return `${count.toLocaleString()} recipients`;
  return message.recipients.map(({ recipient }) => recipient?.name).filter(Boolean).join(", ") || fallback;
}

type Folder = "inbox" | "sent";

const roleLabel = (role: string) => role.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const dateTime = (date: string) => new Intl.DateTimeFormat("en-GH", { dateStyle: "medium", timeStyle: "short" }).format(new Date(date));

export function MessagesWorkspace() {
  const queryClient = useQueryClient();
  const [folder, setFolder] = useState<Folder>("inbox");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [recipientSearch, setRecipientSearch] = useState("");
  const [recipientFilter, setRecipientFilter] = useState<MessageRecipientGroup | null>(null);
  const [sendToGroup, setSendToGroup] = useState(false);
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  // Names of chosen recipients, so they stay visible when the search changes.
  const [recipientNames, setRecipientNames] = useState<Record<string, string>>({});
  const [body, setBody] = useState("");


  const [historySearch, setHistorySearch] = useState("");
  const debouncedHistorySearch = useDebouncedValue(historySearch.trim());
  const debouncedRecipientSearch = useDebouncedValue(recipientSearch.trim());
  const pageOptions = (mailbox: Folder) => ({
    queryKey: ["messages", mailbox, debouncedHistorySearch],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }: { pageParam: string | null }) => {
      const params = new URLSearchParams({ search: debouncedHistorySearch, limit: "30" });
      if (pageParam) params.set("cursor", pageParam);
      return apiFetch<{ items: SchoolMessage[]; nextCursor: string | null; unreadCount: number }>(`/messages/${mailbox}/page?${params}`);
    },
    getNextPageParam: (last: { nextCursor: string | null }) => last.nextCursor,
    retry: false as const,
  });
  const inboxQuery = useInfiniteQuery(pageOptions("inbox"));
  const sentQuery = useInfiniteQuery({ ...pageOptions("sent"), enabled: folder === "sent" });
  const contactsQuery = useQuery({
    queryKey: ["messages", "recipients", debouncedRecipientSearch, recipientFilter],
    queryFn: () => {
      const params = new URLSearchParams({ search: debouncedRecipientSearch });
      if (recipientFilter) params.set("group", recipientFilter);
      return apiFetch<MessageContact[]>(`/messages/recipients?${params}`);
    },
    enabled: composeOpen,
    retry: false,
  });

  const groupsQuery = useQuery({
    queryKey: ["messages", "recipient-groups"],
    queryFn: () => apiFetch<{ group: MessageRecipientGroup; count: number }[]>("/messages/recipient-groups"),
    enabled: composeOpen,
    retry: false,
  });
  const filteredGroup = groupsQuery.data?.find(({ group }) => group === recipientFilter);
  const bulkGroup = sendToGroup ? filteredGroup : undefined;

  const sendMutation = useMutation({
    mutationFn: (payload: { recipientIds?: string[]; recipientGroup?: MessageRecipientGroup; subject: string; bodyHtml: string }) => apiFetch<SchoolMessage>("/messages", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: async (message) => {
      setComposeOpen(false);
      setSubject("");
      setBody("");
      setSelectedRecipients([]);
      setRecipientSearch("");

      const count = message._count?.recipients ?? 1;
      toast.success(count > 1 ? `Message sent to ${count.toLocaleString()} recipients.` : "Message sent.");
      setFolder("sent");
      setSelectedId(message.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["messages"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
    },
    meta: { silent: true },
  });

  const readMutation = useMutation({
    mutationFn: (id: string) => apiFetch<{ success: boolean }>(`/messages/${id}/read`, { method: "PATCH" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["messages", "inbox"] }),
  });

  const items = (folder === "inbox" ? inboxQuery.data : sentQuery.data)?.pages.flatMap(page => page.items) ?? [];
  const query = folder === "inbox" ? inboxQuery : sentQuery;
  const selected = items.find((item) => item.id === selectedId) ?? items[0] ?? null;
  const contacts = contactsQuery.data ?? [];
  const sentRecipientCount = selected?._count?.recipients ?? selected?.recipients.length ?? 0;
  const unreadCount = inboxQuery.data?.pages[0]?.unreadCount ?? 0;

  function changeFolder(next: Folder) {
    setFolder(next);
    setSelectedId(null);

  }

  function openMessage(message: SchoolMessage) {
    setSelectedId(message.id);
    if (folder === "inbox" && message.recipients.some((receipt) => !receipt.isRead)) {
      readMutation.mutate(message.id);
    }
  }

  function openComposer(recipients: string[], nextSubject: string) {
    setSelectedRecipients(recipients);
    setRecipientSearch("");
    setRecipientFilter(null);
    setSendToGroup(false);
    setSubject(nextSubject);
    setBody("");
    setComposeOpen(true);
  }

  function composeReply(message: SchoolMessage) {
    const replyId = message.sender.id;
    setRecipientNames((names) => ({ ...names, [replyId]: message.sender.name }));
    openComposer([replyId], message.subject.startsWith("Re: ") ? message.subject : `Re: ${message.subject}`);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sendMutation.isPending) return;

    if (sendToGroup ? !bulkGroup?.count : selectedRecipients.length === 0) {
      toast.error("Choose at least one recipient.");
      return;
    }
    if (!body) {
      toast.error("Write a message before sending.");
      return;
    }
    sendMutation.mutate({
      ...(bulkGroup ? { recipientGroup: bulkGroup.group } : { recipientIds: selectedRecipients }),
      subject: subject.trim(),
      bodyHtml: body,
    });
  }

  return (
    <div className="space-y-4">
      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex items-start gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><MessageSquare className="size-5" /></span><div><h2 className="text-sm font-semibold text-foreground">School messages</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Send private messages to permitted members of your school. Recipient access is restricted to your active school and role.</p></div></div>
        <button type="button" onClick={() => openComposer([], "")} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Plus className="size-4" />New message</button>
      </section>


      {query.isError && <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />}

      <section className="grid min-h-[460px] overflow-hidden rounded-2xl border border-border bg-card shadow-sm lg:grid-cols-[minmax(260px,0.85fr)_minmax(0,1.5fr)]">
        <div className={`min-w-0 border-border lg:block lg:border-r ${selectedId ? "hidden" : ""}`}>
          <div className="flex items-center gap-1 border-b border-border p-2">
            <button type="button" onClick={() => changeFolder("inbox")} aria-pressed={folder === "inbox"} className={`inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold ${folder === "inbox" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}><Inbox className="size-4" />Inbox{unreadCount > 0 && <span className={`rounded-full px-1.5 py-0.5 text-xs ${folder === "inbox" ? "bg-primary-foreground/15" : "bg-muted"}`}>{unreadCount}</span>}</button>
            <button type="button" onClick={() => changeFolder("sent")} aria-pressed={folder === "sent"} className={`inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold ${folder === "sent" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}><Send className="size-4" />Sent</button>
          </div>
          <label className="block p-3 text-xs font-semibold">Search message history
            <input aria-label="Search message history" value={historySearch} onChange={event => {setHistorySearch(event.target.value);setSelectedId(null);}} className="mt-1 w-full rounded-lg border border-input bg-background p-2" />
          </label>
          <div className="max-h-[620px] overflow-y-auto">
            {query.isPending ? <div className="flex items-center justify-center gap-2 p-10 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Loading messages…</div>
            : items.length === 0 ? <EmptyState icon={Mail} title={folder === "inbox" ? "Your inbox is empty" : "No sent messages"} description={folder === "inbox" ? "Messages sent to you by school members will appear here." : "Messages you send will be listed here."} compact className="m-3" />
            : items.map((item) => <button key={item.id} type="button" onClick={() => openMessage(item)} className={`block w-full border-b border-border px-4 py-3.5 text-left transition hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${selected?.id === item.id ? "bg-primary/5" : ""}`}><div className="flex items-start justify-between gap-2">{folder === "inbox" && item.recipients.some((receipt) => !receipt.isRead) && <span className="mt-1 size-2 shrink-0 rounded-full bg-primary"><span className="sr-only">Unread</span></span>}<p className={`line-clamp-1 flex-1 text-xs ${folder === "inbox" && item.recipients.some((receipt) => !receipt.isRead) ? "font-bold text-foreground" : "font-medium text-foreground"}`}>{folder === "inbox" ? item.sender.name : sentRecipientLabel(item, "Recipients")}</p><time className="shrink-0 text-xs text-muted-foreground">{new Intl.DateTimeFormat("en-GH", { dateStyle: "short" }).format(new Date(item.createdAt))}</time></div><p className="mt-1 truncate text-sm font-semibold text-foreground">{item.subject}</p><p className="mt-1 line-clamp-2 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{item.bodyHtml ? item.body : legacyMessagePlainText(item.body)}</p></button>)}
          </div>
          {query.hasNextPage && <button type="button" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()} className="m-3 rounded-lg border border-border px-4 py-2 text-xs font-semibold">{query.isFetchingNextPage ? "Loading…" : "Load older messages"}</button>}
        </div>

        <div className={`min-w-0 p-4 sm:p-6 lg:block ${selectedId ? "" : "hidden"}`}>
          {/* Narrow screens show the list or one message, never both stacked. */}
          <button type="button" onClick={() => setSelectedId(null)} className="mb-4 inline-flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold text-foreground hover:bg-muted lg:hidden"><ArrowLeft className="size-4" aria-hidden="true" />Back to {folder === "inbox" ? "inbox" : "sent"}</button>
          {!selected ? <EmptyState icon={MailOpen} title="Select a message" description="Choose a message from your inbox or sent folder to read it." className="h-full" />
          : <article className="space-y-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{folder === "inbox" ? "From" : "Sent by you"}</p><h2 className="mt-1 text-lg font-bold text-foreground">{selected.subject}</h2></div>{folder === "inbox" && <button type="button" onClick={() => composeReply(selected)} className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold text-foreground hover:bg-muted"><Reply className="size-4" />Reply</button>}</div><div className="flex flex-wrap items-center gap-2 border-b border-border pb-4 text-xs text-muted-foreground"><span className="flex size-8 items-center justify-center rounded-full bg-muted text-foreground"><UserRound className="size-4" /></span><div className="min-w-0"><p className="font-semibold text-foreground">{folder === "inbox" ? selected.sender.name : "You"}</p><p>{folder === "inbox" ? selected.sender.email : `To: ${sentRecipientLabel(selected, "Recipients")}`}</p></div><time className="ml-auto">{dateTime(selected.createdAt)}</time></div><FormattedMessageBody value={selected.body} html={selected.bodyHtml} className="break-words text-sm leading-7 text-foreground" /><div className="border-t border-border pt-3 text-xs text-muted-foreground">{folder === "inbox" ? (selected.recipients.some((receipt) => receipt.isRead) ? "Read" : "Unread") : `Sent to ${sentRecipientCount.toLocaleString()} recipient${sentRecipientCount === 1 ? "" : "s"}`}</div></article>}
        </div>
      </section>

      <PortalModal isOpen={composeOpen} onClose={() => setComposeOpen(false)} title="New message" description="Messages are private to the sender and selected recipients within this school." maxWidth="2xl" footer={<><button type="button" onClick={() => setComposeOpen(false)} className="h-10 rounded-lg border border-border px-4 text-xs font-semibold text-foreground hover:bg-muted">Cancel</button><button type="submit" form="school-message-compose" disabled={sendMutation.isPending} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60">{sendMutation.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}{sendMutation.isPending ? "Sending…" : bulkGroup ? `Send to ${bulkGroup.count.toLocaleString()}` : "Send message"}</button></>} >
        <form id="school-message-compose" onSubmit={submit} className="space-y-4">

          <div className="space-y-2">
            <label htmlFor="message-recipient-search" className="text-xs font-semibold text-foreground">
              Recipients <span className="font-normal text-muted-foreground">
                ({bulkGroup ? bulkGroup.count.toLocaleString() : `${selectedRecipients.length}/25`})
              </span>
            </label>
            {!bulkGroup && selectedRecipients.length > 0 && (
              <ul aria-label="Selected recipients" className="flex flex-wrap gap-1.5">
                {selectedRecipients.map((id) => (
                  <li key={id}>
                    <button type="button" onClick={() => setSelectedRecipients((current) => current.filter((entry) => entry !== id))}
                      aria-label={`Remove ${recipientNames[id] ?? "recipient"}`}
                      className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20">
                      {recipientNames[id] ?? "Recipient"}<X className="size-3" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div role="group" aria-label="Filter recipients" className="flex flex-wrap gap-1.5">
              {[null, ...MESSAGE_RECIPIENT_GROUPS].map((group) => (
                <button
                  key={group ?? "all"}
                  type="button"
                  aria-pressed={recipientFilter === group}
                  onClick={() => {
                    if (recipientFilter === group) return;
                    setRecipientFilter(group);
                    setSendToGroup(false);
                  }}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${recipientFilter === group ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}
                >
                  {group ? RECIPIENT_GROUP_LABELS[group] : "All contacts"}
                </button>
              ))}
            </div>
            {filteredGroup && (
              <label className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs">
                <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={sendToGroup}
                  disabled={filteredGroup.count === 0} onChange={(event) => setSendToGroup(event.target.checked)} />
                <span>
                  <span className="block font-semibold">Send to all eligible {RECIPIENT_GROUP_LABELS[filteredGroup.group].toLowerCase()} ({filteredGroup.count.toLocaleString()})</span>
                  <span className="mt-1 block text-muted-foreground">Includes everyone you can message in this group, across all search results.</span>
                </span>
              </label>
            )}
            {recipientFilter && groupsQuery.isError && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                Group counts could not load.
                <button type="button" onClick={() => void groupsQuery.refetch()} className="font-semibold text-primary underline">Retry</button>
              </div>
            )}
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input id="message-recipient-search" value={recipientSearch} onChange={(event) => setRecipientSearch(event.target.value)}
                placeholder="Search school members…" className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </div>
            <div className="max-h-48 overflow-y-auto rounded-lg border border-border">
              {contactsQuery.isPending ? <div className="p-4 text-xs text-muted-foreground">Loading school members…</div>
              : contactsQuery.isError ? <div role="alert" className="p-4 text-xs text-destructive">{contactsQuery.error.message}</div>
              : contacts.length === 0 ? <div className="p-4 text-xs text-muted-foreground">No permitted recipients match this search.</div>
              : contacts.map((contact) => <label key={contact.id} className="flex items-center gap-3 border-b border-border px-3 py-2.5 last:border-b-0 hover:bg-muted/50">
                <input type="checkbox" checked={Boolean(bulkGroup) || selectedRecipients.includes(contact.id)}
                  disabled={Boolean(bulkGroup) || (!selectedRecipients.includes(contact.id) && selectedRecipients.length >= 25)}
                  onChange={(event) => {
                    setRecipientNames((names) => ({ ...names, [contact.id]: contact.name }));
                    setSelectedRecipients((current) => event.target.checked ? [...current, contact.id] : current.filter((id) => id !== contact.id));
                  }}
                  className="size-4 shrink-0 accent-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-foreground">{contact.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{contact.email} · {roleLabel(contact.role)}</span>
                </span>
              </label>)}
            </div>
          </div>
          <label className="grid gap-1.5 text-xs font-semibold text-foreground">Subject<input value={subject} onChange={(event) => setSubject(event.target.value)} required minLength={2} maxLength={160} placeholder="What is this message about?" className="h-10 rounded-lg border border-input bg-background px-3 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring" /></label>
          <MessageBodyField id="school-message-body" label="Message" value={body} onChange={setBody} required />
          <InlineError error={sendMutation.error} />
        </form>
      </PortalModal>
    </div>
  );
}
