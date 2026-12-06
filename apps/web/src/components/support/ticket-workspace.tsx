import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Building2,
  Check,
  CircleDashed,
  Clock3,
  LifeBuoy,
  MessageCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Ticket,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import {
  CloseTicketForm,
  CreateTicketForm,
  PlatformTicketUpdateForm,
  ReplyForm,
} from "@/components/support/ticket-forms";
import { apiFetch } from "@/lib/api";
import { FilterChips } from "@/components/ui/filter-chips";
import { SearchInput } from "@/components/ui/search-input";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { useSchoolRole } from "@/components/school/school-role-switcher";

type TicketStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
type TicketPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";

interface TicketSummary {
  id: string;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  category: string | null;
  requestedAccessLevel?: "READ_ONLY" | "MANAGE" | null;
  requestChannel?: "PORTAL" | "PHONE" | "VERBAL" | "IN_PERSON";
  createdAt: string;
  updatedAt: string;
  submittedBy: { id: string; name: string; email: string };
  school?: { id: string; name: string; code: string; subdomain?: string } | null;
  _count: { replies: number };
}

interface TicketListResponse {
  data: TicketSummary[];
  meta: { total: number; page: number; limit: number; totalPages: number };
  counts: { all: number; needsAttention: number; resolved: number };
}

interface TicketDetail extends TicketSummary {
  description: string;
  replies: {
    id: string;
    message: string;
    createdAt: string;
    author: { id: string; name: string; role: string };
  }[];
}

interface TicketWorkspaceProps {
  mode: "school" | "school-local" | "platform";
  renderTicketAction?: (ticket: { id: string; status: TicketStatus; requestedAccessLevel: "READ_ONLY" | "MANAGE" | null; school: { id: string; name: string; subdomain: string } }) => ReactNode;
}

const SUPPORT_REFRESH_INTERVAL_MS = 30_000;
const EMPTY_TICKETS: TicketSummary[] = [];

const statusLabels: Record<TicketStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

const priorityLabels: Record<TicketPriority, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  URGENT: "Urgent",
};

const statusStyles: Record<TicketStatus, string> = {
  OPEN: "support-status-open border-info/20 bg-info/10",
  IN_PROGRESS:
    "support-status-progress border-warning/20 bg-warning/10",
  RESOLVED:
    "support-status-resolved border-success/20 bg-success/10",
  CLOSED:
    "support-status-closed border-border bg-muted",
};

const priorityStyles: Record<TicketPriority, string> = {
  LOW: "support-priority-low",
  MEDIUM: "support-priority-medium",
  HIGH: "support-priority-high",
  URGENT: "support-priority-urgent",
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function getErrorMessage(error: Error | null) {
  return error?.message ?? "Something went wrong. Please try again.";
}

export function TicketWorkspace({ mode, renderTicketAction }: TicketWorkspaceProps) {
  const queryClient = useQueryClient();
  const { activeRole } = useSchoolRole();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showComposer, setShowComposer] = useState(false);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<TicketStatus | "ALL">("ALL");
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim());
  const basePath = mode === "platform" ? "/support/platform/tickets" : "/support/tickets";
  const createPath = mode === "school-local" ? "/support/school-requests" : basePath;
  const listKey = ["support", mode, "tickets"] as const;
  const detailKey = ["support", mode, "ticket", selectedId] as const;
  const params = new URLSearchParams({ page: String(page), limit: "20" });
  if (status !== "ALL") params.set("status", status);
  if (q) params.set("q", q);

  const ticketsQuery = useQuery({
    queryKey: [...listKey, params.toString()],
    queryFn: () => apiFetch<TicketListResponse>(`${basePath}?${params.toString()}`),
    staleTime: 10_000,
    refetchInterval: SUPPORT_REFRESH_INTERVAL_MS,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
    retry: false,
  });
  const tickets = ticketsQuery.data?.data ?? EMPTY_TICKETS;

  useEffect(() => {
    if (!selectedId && tickets.length) setSelectedId(tickets[0]!.id);
    if (selectedId && !tickets.length) setSelectedId(null);
    if (selectedId && tickets.length && !tickets.some((ticket) => ticket.id === selectedId)) {
      setSelectedId(tickets[0]!.id);
    }
  }, [selectedId, tickets]);

  useEffect(() => {
    const totalPages = ticketsQuery.data?.meta.totalPages;
    if (!ticketsQuery.isPlaceholderData && totalPages !== undefined && page > Math.max(totalPages, 1)) {
      setPage(Math.max(totalPages, 1));
    }
  }, [page, ticketsQuery.data?.meta.totalPages, ticketsQuery.isPlaceholderData]);

  const detailQuery = useQuery({
    queryKey: detailKey,
    queryFn: () => apiFetch<TicketDetail>(`${basePath}/${selectedId}`),
    enabled: !!selectedId,
    staleTime: 10_000,
    refetchInterval: selectedId ? SUPPORT_REFRESH_INTERVAL_MS : false,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const ticket = detailQuery.data;

  const refreshTickets = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: listKey }),
      queryClient.invalidateQueries({ queryKey: detailKey }),
    ]);
  };

  const createMutation = useMutation({
    meta: { silent: true },
    mutationFn: (input: {
      subject: string;
      description: string;
      category: string;
      priority: TicketPriority;
    }) =>
      apiFetch<TicketSummary>(createPath, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: async (created) => {
      setSelectedId(created.id);
      setPage(1);
      setStatus("ALL");
      setSearch("");
      setShowComposer(false);
      await queryClient.invalidateQueries({ queryKey: listKey });
      await queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const replyMutation = useMutation({
    meta: { silent: true },
    mutationFn: (message: string) =>
      apiFetch<TicketDetail>(`${basePath}/${selectedId}/replies`, {
        method: "POST",
        body: JSON.stringify({ message }),
      }),
    onSuccess: async () => {
      await refreshTickets();
    },
  });

  const statusMutation = useMutation({
    meta: { silent: true },
    mutationFn: (input: {
      status: TicketStatus;
      priority?: TicketPriority;
    }) =>
      apiFetch<TicketDetail>(`${basePath}/${selectedId}/status`, {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    onSuccess: refreshTickets,
  });

  const counts = ticketsQuery.data?.counts;
  const canRequestSchoolAccess = mode === "school" && ["owner", "admin", "headteacher"].includes(activeRole ?? "");
  const canClosePlatformRequest = mode === "school" && ["owner", "admin", "headteacher"].includes(activeRole ?? "");

  return (
    <div className="support-workspace space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="support-text-accent text-xs font-semibold uppercase tracking-[0.14em]">
            {mode === "platform" ? "Platform operations" : mode === "school-local" ? "School support" : "School administration"}
          </p>
          <h1 className="support-text-primary mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight">
            <LifeBuoy className="support-text-accent size-6" />
            {mode === "platform" ? "Support desk" : "Support"}
          </h1>
          <p className="support-text-muted mt-1 max-w-2xl text-sm">
            {mode === "platform"
              ? "Respond to school requests, keep each case moving, and close the loop with an auditable timeline."
              : mode === "school-local"
                ? "Contact your school administration and follow replies and progress here."
                : "Raise an issue with the SchoolHub team and follow every reply and status update in one place."}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="support-text-success inline-flex items-center gap-2 rounded-full border border-success/20 bg-success/10 px-3 py-2 text-xs font-semibold">
            <span className="size-2 animate-pulse rounded-full bg-success" />
            Auto-refresh · 30 sec
          </span>
          {mode !== "platform" && (
            <button
              type="button"
              onClick={() => setShowComposer((shown) => !shown)}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:focus-visible:ring-offset-foreground/10"
            >
              <Plus className="size-4" />
              New request
            </button>
          )}
        </div>
      </header>

      {createMutation.isSuccess && (
        <p role="status" className="support-text-success rounded-xl border border-success/20 bg-success/10 px-4 py-3 text-sm font-medium">
          Your support request was submitted. Replies and status changes will appear in its timeline.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCard label="All requests" value={counts?.all ?? 0} icon={Ticket} />
        <SummaryCard label="Needs attention" value={counts?.needsAttention ?? 0} icon={CircleDashed} />
        <SummaryCard
          label="Resolved"
          value={counts?.resolved ?? 0}
          icon={Check}
        />
      </div>

      {showComposer && mode !== "platform" && (
        <CreateTicketForm
          isSubmitting={createMutation.isPending}
          error={createMutation.error && <MutationError error={createMutation.error} />}
          onSubmit={(values) => createMutation.mutateAsync(values)}
          onCancel={() => setShowComposer(false)}
          allowSchoolAccessRequest={canRequestSchoolAccess}
        />
      )}

      <section className="support-inbox-shell grid min-h-[560px] overflow-hidden rounded-2xl border border-border bg-card shadow-sm lg:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.6fr)]">
        <aside className="support-inbox border-b border-border lg:border-b-0 lg:border-r">
          <div className="support-inbox-header flex items-center justify-between border-b border-border/60 px-4 py-3">
            <div>
              <h2 className="support-text-primary text-sm font-semibold">Request inbox</h2>
              <p className="support-text-muted mt-0.5 text-[11px]">{ticketsQuery.data?.meta.total ?? 0} matching conversations</p>
            </div>
            <button
              type="button"
              onClick={() => void refreshTickets()}
              aria-label="Refresh support requests"
              title="Refresh now"
              className="support-refresh-button support-text-muted rounded-lg p-2 hover:bg-muted"
            >
              <RefreshCw className={`size-4 ${ticketsQuery.isFetching ? "animate-spin" : ""}`} />
            </button>
          </div>
          <div className="space-y-3 border-b border-border/60 p-3">
            <SearchInput label="Search support tickets" placeholder="Search subject, details, requester…" value={search} onChange={(value) => { setSearch(value); setPage(1); }} />
            <FilterChips
              label="Filter support tickets by status"
              value={status}
              onChange={(value) => { setStatus(value); setPage(1); }}
              options={[
                { value: "ALL", label: "All" },
                { value: "OPEN", label: "Open" },
                { value: "IN_PROGRESS", label: "In progress" },
                { value: "RESOLVED", label: "Resolved" },
                { value: "CLOSED", label: "Closed" },
              ]}
            />
          </div>
          {ticketsQuery.isPending ? (
            <div className="support-text-muted p-6 text-sm">Loading requests…</div>
          ) : ticketsQuery.error ? (
            <InlineError message={`Requests could not be loaded: ${getErrorMessage(ticketsQuery.error)}`} />
          ) : !tickets.length ? (
            <div className="px-5 py-12 text-center">
              <LifeBuoy className="support-text-soft mx-auto mb-3 size-8" />
              <p className="support-text-primary text-sm font-semibold">{q || status !== "ALL" ? "No matching requests" : "No requests yet"}</p>
              <p className="support-text-muted mt-1 text-xs">
              {q || status !== "ALL" ? "Try changing the search or status filter." : mode !== "platform" ? "Create a request and your school administration will respond here." : "School requests will appear here."}
              </p>
            </div>
          ) : (
            <div className="max-h-[650px] overflow-y-auto p-2">
              {tickets.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  aria-current={selectedId === item.id ? "true" : undefined}
                  className={`support-ticket-row mb-1 w-full rounded-xl border p-3 text-left transition ${
                    selectedId === item.id
                    ? "support-ticket-selected border-primary/20 bg-primary/10 shadow-sm"
                      : "border-transparent hover:border-border hover:bg-muted/50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="support-text-primary line-clamp-2 text-sm font-semibold">{item.subject}</span>
                    {item._count.replies > 0 && (
                      <span className="support-text-muted inline-flex shrink-0 items-center gap-1 text-[10px] font-medium">
                        <MessageCircle className="size-3" /> {item._count.replies}
                      </span>
                    )}
                  </div>
                  {mode === "platform" && item.school && (
                    <span className="support-text-muted mt-1.5 flex items-center gap-1 truncate text-[11px]">
                      <Building2 className="size-3" /> {item.school.name}
                    </span>
                  )}
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <StatusBadge status={item.status} />
                    <span className={`text-[10px] font-semibold ${priorityStyles[item.priority]}`}>{priorityLabels[item.priority]}</span>
                  </div>
                  <p className="support-text-muted mt-2 truncate text-[10px]">{formatDate(item.updatedAt)}</p>
                </button>
              ))}
            </div>
          )}
          {ticketsQuery.data?.meta && ticketsQuery.data.meta.totalPages > 1 && (
            <nav aria-label="Support ticket pages" className="flex items-center justify-between gap-2 border-t border-border/60 p-3">
              <span className="support-text-muted text-[11px]">Page {page} of {ticketsQuery.data.meta.totalPages}</span>
              <div className="flex gap-2">
                <button type="button" disabled={page <= 1 || ticketsQuery.isFetching} onClick={() => setPage((current) => current - 1)} className="support-refresh-button rounded-lg border border-border px-2.5 py-1.5 text-xs disabled:opacity-50">Previous</button>
                <button type="button" disabled={page >= ticketsQuery.data.meta.totalPages || ticketsQuery.isFetching} onClick={() => setPage((current) => current + 1)} className="support-refresh-button rounded-lg border border-border px-2.5 py-1.5 text-xs disabled:opacity-50">Next</button>
              </div>
            </nav>
          )}
        </aside>

        <div className="support-conversation min-w-0">
          {!selectedId ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center p-8 text-center">
              <span className="support-text-accent mb-3 flex size-12 items-center justify-center rounded-2xl bg-primary/10">
                <MessageCircle className="size-5" />
              </span>
              <h2 className="support-text-primary text-sm font-semibold">Choose a conversation</h2>
              <p className="support-text-muted mt-1 max-w-sm text-xs leading-relaxed">Select a request from the inbox to review its history and continue the conversation.</p>
            </div>
          ) : detailQuery.isPending && !ticket ? (
            <div className="support-text-muted p-8 text-sm">Loading conversation…</div>
          ) : detailQuery.error && !ticket ? (
            <InlineError message={`Conversation could not be loaded: ${getErrorMessage(detailQuery.error)}`} />
          ) : ticket ? (
            <div className="flex h-full min-h-[560px] flex-col">
              <header className="support-conversation-header border-b border-border/60 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    {mode === "platform" && ticket.school && (
                      <p className="support-text-accent mb-1 flex items-center gap-1.5 text-[11px] font-medium">
                        <Building2 className="size-3.5" /> {ticket.school.name} · {ticket.school.code}
                      </p>
                    )}
                    <h2 className="support-text-primary text-lg font-bold tracking-tight">{ticket.subject}</h2>
                    <p className="support-text-muted mt-1 text-xs">
                      {ticket.category ?? "General"} · Opened by {ticket.submittedBy.name} · {formatDate(ticket.createdAt)}
                    </p>
                  </div>
                  <StatusBadge status={ticket.status} />
                    {mode === "platform" && ticket.school?.subdomain && renderTicketAction?.({
                        id: ticket.id,
                        status: ticket.status,
                        requestedAccessLevel: ticket.requestedAccessLevel ?? null,
                        school: { id: ticket.school.id, name: ticket.school.name, subdomain: ticket.school.subdomain },
                      })}
                </div>
                {mode === "platform" && (
                  <PlatformTicketUpdateForm
                    key={ticket.id}
                    status={ticket.status}
                    priority={ticket.priority}
                    isSubmitting={statusMutation.isPending}
                    error={statusMutation.error && <MutationError error={statusMutation.error} />}
                    successMessage={statusMutation.isSuccess && (
                      <p role="status" className="support-text-success basis-full text-xs font-medium">
                        Ticket updates saved. The activity timeline has been refreshed.
                      </p>
                    )}
                    onSubmit={(values) => statusMutation.mutateAsync(values)}
                  />
                )}
                {canClosePlatformRequest && ticket.status === "RESOLVED" && (
                  <CloseTicketForm
                    isSubmitting={statusMutation.isPending}
                    onSubmit={() => statusMutation.mutateAsync({ status: "CLOSED" })}
                  />
                )}
                {canClosePlatformRequest && statusMutation.error && <MutationError error={statusMutation.error} />}
                {canClosePlatformRequest && statusMutation.isSuccess && (
                  <p role="status" className="support-text-success mt-2 text-xs font-medium">Ticket updates saved. The activity timeline has been refreshed.</p>
                )}
              </header>

              <div className="support-timeline flex-1 space-y-4 overflow-y-auto bg-muted/70 p-4 sm:p-5">
                <article className="support-request-card rounded-xl border border-primary/20 bg-card p-4 shadow-sm">
                  <div className="support-text-primary mb-2 flex items-center gap-2 text-xs font-semibold">
                    <span className="support-text-accent flex size-7 items-center justify-center rounded-full bg-primary/15">
                      {ticket.submittedBy.name.slice(0, 1).toUpperCase()}
                    </span>
                    Initial request
                    <span className={`ml-auto text-[10px] ${priorityStyles[ticket.priority]}`}>{priorityLabels[ticket.priority]} priority</span>
                  </div>
                  <p className="support-text-body whitespace-pre-wrap text-sm leading-6">{ticket.description}</p>
                </article>
                {ticket.replies.map((item) => {
                  const isPlatformReply = item.author.role === "superAdmin";
                  const isActivity = /^(Status|Priority) changed /.test(item.message);
                  return (
                    <article
                      key={item.id}
                      className={`support-message max-w-[92%] rounded-xl border p-3.5 shadow-sm ${
                        isActivity
                          ? "support-message-activity mx-auto border-border bg-muted/80"
                          : isPlatformReply
                            ? "support-message-platform ml-auto border-primary/20 bg-primary/10"
                            : "support-message-school mr-auto border-border bg-card"
                      }`}
                    >
                      <div className="support-text-secondary mb-1.5 flex items-center gap-2 text-[11px] font-semibold">
                        {isActivity ? <ShieldCheck className="support-text-muted size-3.5" /> : <span>{item.author.name}</span>}
                        {isActivity && <span>Ticket activity · {item.author.name}</span>}
                        {!isActivity && isPlatformReply && <span className="support-text-accent rounded-full bg-primary/15 px-1.5 py-0.5 text-[9px] uppercase tracking-wide">Support</span>}
                        <time className="support-text-muted ml-auto flex items-center gap-1 text-[10px] font-normal">
                          <Clock3 className="size-3" /> {formatDate(item.createdAt)}
                        </time>
                      </div>
                      <p className="support-text-body whitespace-pre-wrap text-sm leading-6">{item.message}</p>
                    </article>
                  );
                })}
                {ticket.status === "CLOSED" && (
                  <p className="support-closed-notice support-text-muted mx-auto flex max-w-max items-center gap-1.5 rounded-full bg-muted-foreground/20 px-3 py-1.5 text-[11px]">
                    <Check className="size-3.5" /> This conversation is closed
                  </p>
                )}
              </div>

              {ticket.status !== "CLOSED" ? (
                <ReplyForm
                  isSubmitting={replyMutation.isPending}
                  error={
                    <>
                      {replyMutation.error && <MutationError error={replyMutation.error} />}
                      {replyMutation.isSuccess && (
                        <p role="status" className="support-text-success mt-2 text-xs font-medium">
                          Reply sent. It is now part of this request’s timeline.
                        </p>
                      )}
                    </>
                  }
                  onSubmit={(message) => replyMutation.mutateAsync(message)}
                  placeholder={mode === "platform" ? "Reply to the school…" : "Add a message or share an update…"}
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {ticketsQuery.isFetching && !ticketsQuery.isPending && (
        <p className="support-text-muted flex items-center justify-end gap-1.5 text-[10px]" aria-live="polite">
          <RefreshCw className="size-3 animate-spin" /> Checking for updates
        </p>
      )}
      {detailQuery.isError && ticket && (
        <p role="status" className="support-text-warning text-xs">
          Could not refresh this conversation; showing the most recently loaded details.
        </p>
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
}) {
  return (
    <div className="support-summary-card flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
      <span className="support-text-accent flex size-9 items-center justify-center rounded-lg bg-primary/10">
        <Icon className="size-4" />
      </span>
      <div>
        <p className="support-text-primary text-lg font-bold">{value}</p>
        <p className="support-text-muted text-[11px]">{label}</p>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <span className={`inline-flex max-w-max items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-semibold ${statusStyles[status]}`}>
      {status === "RESOLVED" || status === "CLOSED" ? <Check className="size-3" /> : <CircleDashed className="size-3" />}
      {statusLabels[status]}
    </span>
  );
}

function InlineError({ message }: { message: string }) {
  return (
    <div role="alert" className="support-text-danger flex items-start gap-2 p-5 text-xs">
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

function MutationError({ error }: { error: Error }) {
  return (
    <p role="alert" className="support-text-danger mt-2 flex items-center gap-1.5 text-xs">
      <AlertCircle className="size-3.5 shrink-0" />
      {getErrorMessage(error)}
    </p>
  );
}
