import { FormSelect } from "@/components/forms/form-controls";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, KeyRound, LoaderCircle, MessageCircle, RefreshCw, Search, UserRoundSearch } from "lucide-react";
import { authClient, useSession } from "@/lib/auth-client";
import { apiFetch } from "@/lib/api";
import { getTenantSubdomain } from "@/lib/tenant-subdomain";
import { setSchoolUserSupportAccess } from "@/lib/school-user-support-access";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { FilterChips } from "@/components/ui/filter-chips";

type Status = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
type Channel = "PORTAL" | "PHONE" | "VERBAL" | "IN_PERSON";
type IdentityCheck = "SCHOOL_ID" | "KNOWN_PHONE" | "IN_PERSON_RECOGNITION" | "STAFF_CONFIRMATION" | "OTHER";

interface SchoolUser { id: string; name: string; email: string; phone: string | null; role: string; }
interface CaseSummary {
  id: string; subject: string; status: Status; priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  category: string | null; createdAt: string; updatedAt: string;
  submittedBy: { id: string; name: string; email: string };
  _count: { replies: number };
}
interface CaseDetail extends CaseSummary {
  description: string; requestChannel: Channel; identityCheck: IdentityCheck | null;
  identityCheckNotes: string | null; identityVerifiedAt: string | null;
  createdBy: { id: string; name: string };
  replies: { id: string; message: string; createdAt: string; author: { id: string; name: string; role: string } }[];
}
interface CasesResponse { data: CaseSummary[]; meta: { total: number; page: number; limit: number; totalPages: number }; }
interface TempCredentials { loginEmail: string; loginId?: string; temporaryPassword: string; mustChangePassword: true; }

const channelLabels: Record<Channel, string> = { PORTAL: "Support page", PHONE: "Phone call", VERBAL: "Verbal request", IN_PERSON: "In person" };
const checkLabels: Record<IdentityCheck, string> = {
  SCHOOL_ID: "School ID checked", KNOWN_PHONE: "Known phone number", IN_PERSON_RECOGNITION: "Recognized in person",
  STAFF_CONFIRMATION: "Confirmed by school staff", OTHER: "Other school-approved check",
};

function messageOf(error: unknown) { return error instanceof Error ? error.message : "Something went wrong. Please try again."; }

export function SchoolUserSupportDesk() {
  const client = useQueryClient();
  const { data: session } = useSession();
  const [page, setPage] = useState(1);
  const [caseSearch, setCaseSearch] = useState("");
  const [caseStatus, setCaseStatus] = useState<Status | "ALL">("ALL");
  const [startingSupport, setStartingSupport] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("General");
  const [requesterUserId, setRequesterUserId] = useState("");
  const [requestChannel, setRequestChannel] = useState<Channel>("PHONE");
  const [identityCheck, setIdentityCheck] = useState<IdentityCheck>("KNOWN_PHONE");
  const [identityCheckNotes, setIdentityCheckNotes] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [reply, setReply] = useState("");
  const [assistReason, setAssistReason] = useState("");
  const [credentials, setCredentials] = useState<TempCredentials | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [requestedAccessLevel, setRequestedAccessLevel] = useState<"READ_ONLY" | "MANAGE" | "">("");
  const userQuery = useDebouncedValue(userSearch.trim());
  const caseQuery = useDebouncedValue(caseSearch.trim());
  const caseParams = new URLSearchParams({ page: String(page), limit: "15" });
  if (caseStatus !== "ALL") caseParams.set("status", caseStatus);
  if (caseQuery) caseParams.set("q", caseQuery);

  const usersQuery = useQuery({
    queryKey: ["support", "school-users", userQuery],
    queryFn: () => apiFetch<SchoolUser[]>(`/support/school-users?q=${encodeURIComponent(userQuery)}`),
    enabled: showForm,
    staleTime: 30_000,
    retry: false,
  });
  const casesQuery = useQuery({
    queryKey: ["support", "school-cases", page, caseStatus, caseQuery],
    queryFn: () => apiFetch<CasesResponse>(`/support/school-cases?${caseParams.toString()}`),
    staleTime: 10_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  useEffect(() => {
    const totalPages = casesQuery.data?.meta.totalPages;
    if (totalPages !== undefined && page > Math.max(totalPages, 1)) setPage(Math.max(totalPages, 1));
  }, [casesQuery.data?.meta.totalPages, page]);
  const caseDetailQuery = useQuery({
    queryKey: ["support", "school-case", selectedId],
    queryFn: () => apiFetch<CaseDetail>(`/support/school-cases/${selectedId}`),
    enabled: !!selectedId,
    staleTime: 10_000,
    refetchInterval: selectedId ? 30_000 : false,
    retry: false,
  });

  const createMutation = useMutation({
    meta: { silent: true },
    mutationFn: () => apiFetch<CaseSummary>("/support/school-cases", {
      method: "POST",
      body: JSON.stringify({
        requesterUserId, subject, description, category,
        priority: "MEDIUM", requestChannel, identityCheck, identityCheckNotes, recordRequestConfirmed: confirmed,
      }),
    }),
    onSuccess: async (created) => {
      setSelectedId(created.id); setShowForm(false); setSubject(""); setDescription(""); setCategory("General"); setIdentityCheckNotes("");
      setUserSearch(""); setCaseSearch(""); setCaseStatus("ALL"); setPage(1);
      setRequesterUserId(""); setConfirmed(false); setFeedback("Support case recorded. The user’s password or account credentials were not stored in the case.");
      await client.invalidateQueries({ queryKey: ["support", "school-cases"] });
      await client.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
  const replyMutation = useMutation({
    meta: { silent: true },
    mutationFn: () => apiFetch<CaseDetail>(`/support/school-cases/${selectedId}/replies`, { method: "POST", body: JSON.stringify({ message: reply }) }),
    onSuccess: async () => { setReply(""); await client.invalidateQueries({ queryKey: ["support", "school-case", selectedId] }); await client.invalidateQueries({ queryKey: ["support", "school-cases"] }); },
  });
  const statusMutation = useMutation({
    meta: { silent: true },
    mutationFn: (status: "IN_PROGRESS" | "RESOLVED" | "CLOSED") => apiFetch(`/support/school-cases/${selectedId}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ["support", "school-case", selectedId] }); await client.invalidateQueries({ queryKey: ["support", "school-cases"] }); },
  });
  const escalateMutation = useMutation({
    meta: { silent: true },
    mutationFn: () => apiFetch(`/support/school-cases/${selectedId}/escalate`, {
      method: "POST", body: JSON.stringify({ requestedAccessLevel: requestedAccessLevel || null }),
    }),
    onSuccess: async () => {
      setFeedback("Escalated to SchoolHub. The requester will receive updates in their Support page.");
      await Promise.all([client.invalidateQueries({ queryKey: ["support", "school-case", selectedId] }), client.invalidateQueries({ queryKey: ["support", "school-cases"] }), client.invalidateQueries({ queryKey: ["notifications"] })]);
    },
  });
  const resetMutation = useMutation({
    meta: { silent: true },
    mutationFn: () => apiFetch<TempCredentials>(`/support/school-cases/${selectedId}/reset-login`, { method: "POST" }),
    onSuccess: (result) => { setCredentials(result); setFeedback("A temporary password was issued. Share it only with the verified user; they must choose a new password at sign-in."); },
  });

  const cases = casesQuery.data?.data ?? [];
  const activeCase = caseDetailQuery.data;
  const availableUsers = usersQuery.data ?? [];

  async function startImpersonation() {
    if (!activeCase || assistReason.trim().length < 10 || startingSupport) return;
    setStartingSupport(true);
    setError(null); setFeedback(null);
    const subdomain = getTenantSubdomain();
    if (!subdomain) { setError("The school portal could not confirm the active school. Return to the school workspace and try again."); setStartingSupport(false); return; }
    let authorizationId: string | undefined;
    try {
      const access = await apiFetch<{ id: string; targetUserId: string; expiresAt: string }>(`/support/school-cases/${activeCase.id}/impersonation`, {
        method: "POST", body: JSON.stringify({ reason: assistReason.trim() }),
      });
      authorizationId = access.id;
      const result = await authClient.admin.impersonateUser({ userId: access.targetUserId });
      if (result.error) {
        throw new Error(result.error.message ?? "User support access could not be started.");
      }
      authorizationId = undefined;
      setSchoolUserSupportAccess({
        id: access.id,
        actorName: session?.user.name ?? "School administrator",
        targetName: activeCase.submittedBy.name,
        ticketId: activeCase.id,
        subdomain,
        reason: assistReason.trim(),
        expiresAt: access.expiresAt,
      });
      window.location.assign(`/dashboard?school=${encodeURIComponent(subdomain)}`);
    } catch (cause) {
      if (authorizationId) {
        await apiFetch(`/support/school-user-impersonations/${authorizationId}/end`, { method: "POST" }).catch(() => undefined);
      }
      setError(messageOf(cause));
      setStartingSupport(false);
    }
  }

  return <section className="space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">School user assistance</p>
        <h2 className="mt-1 text-xl font-bold">Help desk</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Record requests made in person, by phone, or verbally. Verify identity without collecting passwords or unnecessary sensitive details.</p>
      </div>
      <button type="button" aria-expanded={showForm} aria-controls="school-support-case-form" onClick={() => { setShowForm((value) => !value); setCredentials(null); setError(null); }} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"><UserRoundSearch className="size-4" />{showForm ? "Close form" : "Record user request"}</button>
    </header>

    {feedback && <p role="status" className="rounded-xl border border-success/20 bg-success/10 px-4 py-3 text-sm text-success">{feedback}</p>}
    {error && <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}

    {showForm && <form id="school-support-case-form" onSubmit={(event) => { event.preventDefault(); createMutation.mutate(); }} className="grid gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:grid-cols-2">
      <div className="text-sm font-medium">
        <label htmlFor="support-user-search">Find school user</label>
        <input id="support-user-search" type="search" value={userSearch} onChange={(event) => setUserSearch(event.target.value)} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" placeholder="Search name, login email, or phone" />
        <label htmlFor="support-requester" className="mt-2 block">Requester</label>
        <FormSelect id="support-requester" required value={requesterUserId} onChange={(event) => setRequesterUserId(event.target.value)} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2 text-sm">
          <option value="">Choose a user</option>{availableUsers.map((user) => <option key={user.id} value={user.id}>{user.name} · {user.role}{user.phone ? ` · ${user.phone}` : ""}</option>)}
        </FormSelect>
        {usersQuery.error && <span role="alert" className="mt-1 block text-xs text-destructive">Could not load school users: {messageOf(usersQuery.error)}</span>}
      </div>
      <label className="text-sm font-medium">How was the request received?
        <FormSelect value={requestChannel} onChange={(event) => setRequestChannel(event.target.value as Channel)} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"><option value="PHONE">Phone call</option><option value="VERBAL">Verbal request</option><option value="IN_PERSON">In person</option></FormSelect>
      </label>
      <label className="text-sm font-medium sm:col-span-2">Issue summary
        <input required minLength={5} maxLength={160} value={subject} onChange={(event) => setSubject(event.target.value)} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" placeholder="For example: Cannot access student portal" />
      </label>
      <label className="text-sm font-medium">Category
        <FormSelect value={category} onChange={(event) => setCategory(event.target.value)} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"><option>General</option><option>Account access</option><option>Student records</option><option>Technical issue</option><option>Other</option></FormSelect>
      </label>
      <label className="text-sm font-medium sm:col-span-2">What help is needed?
        <textarea required minLength={10} maxLength={10000} value={description} onChange={(event) => setDescription(event.target.value)} className="mt-1 block min-h-24 w-full rounded-lg border border-input bg-background p-3 text-sm" placeholder="Describe the reported issue. Do not include passwords or unnecessary health, financial, or family details." />
      </label>
      <label className="text-sm font-medium">Identity check
        <FormSelect value={identityCheck} onChange={(event) => setIdentityCheck(event.target.value as IdentityCheck)} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2 text-sm">{Object.entries(checkLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</FormSelect>
      </label>
      <label className="text-sm font-medium">Non-sensitive verification note
        <input required minLength={5} maxLength={300} value={identityCheckNotes} onChange={(event) => setIdentityCheckNotes(event.target.value)} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" placeholder="For example: matched school ID photo" />
      </label>
      <label className="flex items-start gap-2 text-xs sm:col-span-2"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-0.5" />I verified the requester using the selected method and recorded their request accurately. For password loss, I will issue a temporary password instead of impersonating the user.</label>
      {createMutation.error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{messageOf(createMutation.error)}</p>}
      <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-border px-3 py-2 text-sm">Cancel</button><button type="submit" disabled={!confirmed || !requesterUserId || createMutation.isPending} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">{createMutation.isPending && <LoaderCircle className="size-4 animate-spin" />}Create case</button></div>
    </form>}

    {credentials && <section className="rounded-2xl border border-warning/30 bg-warning/10 p-4" aria-live="polite">
      <h3 className="font-semibold">One-time login credential</h3>
      <p className="mt-1 text-xs text-muted-foreground">Read this to the verified user or deliver it through the school’s approved private channel. It is shown once and is not added to the case history.</p>
      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><div><dt className="text-xs text-muted-foreground">Login</dt><dd className="font-mono">{credentials.loginId ?? credentials.loginEmail}</dd></div><div><dt className="text-xs text-muted-foreground">Temporary password</dt><dd className="font-mono font-semibold">{credentials.temporaryPassword}</dd></div></dl>
      <p className="mt-2 text-xs font-medium">The user must choose a new password at sign-in; existing sessions were revoked.</p>
      <button type="button" onClick={() => setCredentials(null)} className="mt-3 rounded-lg border border-border px-3 py-1.5 text-xs">Hide credential</button>
    </section>}

    <div className="grid min-h-[480px] overflow-hidden rounded-2xl border border-border bg-card shadow-sm lg:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.6fr)]">
      <aside className="border-b border-border lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between border-b border-border p-3"><div><h3 className="text-sm font-semibold">School cases</h3><p className="text-xs text-muted-foreground">{casesQuery.data?.meta.total ?? 0} matching cases</p></div><button type="button" aria-label="Refresh school cases" title="Refresh cases" onClick={() => void casesQuery.refetch()} className="rounded-lg p-2 text-muted-foreground hover:bg-muted"><RefreshCw className={`size-4 ${casesQuery.isFetching ? "animate-spin" : ""}`} /></button></div>
        <div className="space-y-3 border-b border-border p-3">
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input type="search" aria-label="Search school support cases" placeholder="Search cases or users…" value={caseSearch} onChange={(event) => { setCaseSearch(event.target.value); setPage(1); }} className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-sm placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30" />
          </div>
          <FilterChips label="Filter school cases by status" value={caseStatus} onChange={(value) => { setCaseStatus(value as Status | "ALL"); setPage(1); }} options={[
            { value: "ALL", label: "All" }, { value: "OPEN", label: "Open" }, { value: "IN_PROGRESS", label: "In progress" },
            { value: "RESOLVED", label: "Resolved" }, { value: "CLOSED", label: "Closed" },
          ]} />
        </div>
        {casesQuery.isPending ? <p role="status" className="p-5 text-sm text-muted-foreground">Loading cases…</p> : casesQuery.error ? <p role="alert" className="p-5 text-sm text-destructive">{messageOf(casesQuery.error)}</p> : cases.length ? <div className="max-h-[560px] space-y-1 overflow-y-auto p-2">{cases.map((item) => <button key={item.id} type="button" onClick={() => { setSelectedId(item.id); setCredentials(null); setFeedback(null); setError(null); replyMutation.reset(); statusMutation.reset(); resetMutation.reset(); }} aria-current={selectedId === item.id ? "true" : undefined} className={`w-full rounded-xl border p-3 text-left ${selectedId === item.id ? "border-primary/30 bg-primary/10" : "border-transparent hover:bg-muted/60"}`}><span className="block truncate text-sm font-semibold">{item.subject}</span><span className="mt-1 block text-xs text-muted-foreground">{item.submittedBy.name} · {item.priority} · {item.status.replaceAll("_", " ")}</span><span className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground"><MessageCircle className="size-3" />{item._count.replies} updates</span></button>)}</div> : <div className="p-8 text-center text-sm text-muted-foreground"><p className="font-medium">{caseQuery || caseStatus !== "ALL" ? "No matching cases" : "No school user cases yet"}</p><p className="mt-1">{caseQuery || caseStatus !== "ALL" ? "Try another search or status." : "Record a user request to start a case."}</p></div>}
        {casesQuery.data && casesQuery.data.meta.totalPages > 1 && <div className="flex items-center justify-between border-t border-border p-3 text-xs"><span>Page {page} of {casesQuery.data.meta.totalPages}</span><div className="flex gap-2"><button type="button" disabled={page <= 1 || casesQuery.isFetching} onClick={() => setPage((value) => value - 1)} className="rounded border border-border px-2 py-1 disabled:opacity-50">Previous</button><button type="button" disabled={page >= casesQuery.data.meta.totalPages || casesQuery.isFetching} onClick={() => setPage((value) => value + 1)} className="rounded border border-border px-2 py-1 disabled:opacity-50">Next</button></div></div>}
      </aside>
      <div className="min-w-0">
        {!selectedId ? <div className="flex min-h-[420px] flex-col items-center justify-center p-8 text-center"><UserRoundSearch className="mb-3 size-8 text-muted-foreground" /><h3 className="text-sm font-semibold">Select a school case</h3><p className="mt-1 max-w-sm text-xs text-muted-foreground">Review the request and verification record before resetting credentials or starting a support session.</p></div> : caseDetailQuery.isPending ? <p role="status" className="p-6 text-sm text-muted-foreground">Loading case…</p> : caseDetailQuery.error || !activeCase ? <p role="alert" className="p-6 text-sm text-destructive">{messageOf(caseDetailQuery.error)}</p> : <article className="flex min-h-[480px] flex-col">
          <header className="space-y-3 border-b border-border p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-[11px] text-primary">{activeCase.category ?? "General"} · {channelLabels[activeCase.requestChannel]}</p><h3 className="mt-1 text-lg font-bold">{activeCase.subject}</h3><p className="mt-1 text-xs text-muted-foreground">For {activeCase.submittedBy.name} · recorded by {activeCase.createdBy.name} · {new Date(activeCase.createdAt).toLocaleString()}</p></div><span className="rounded-full border border-border px-2.5 py-1 text-xs">{activeCase.status.replaceAll("_", " ")}</span></div>{activeCase.identityCheck && activeCase.identityCheckNotes && activeCase.identityVerifiedAt ? <div className="rounded-lg bg-muted/60 p-3 text-xs"><p className="font-semibold">Request verification</p><p className="mt-1">{checkLabels[activeCase.identityCheck]} · {activeCase.identityCheckNotes}</p><p className="mt-1 text-muted-foreground">Verified {new Date(activeCase.identityVerifiedAt).toLocaleString()}</p></div> : <p className="rounded-lg bg-muted/60 p-3 text-xs">Submitted directly by the signed-in school user.</p>}
            {activeCase.category === "Account access" && activeCase.status !== "CLOSED" && <button type="button" disabled={resetMutation.isPending} onClick={() => resetMutation.mutate()} className="inline-flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs font-semibold"><KeyRound className="size-3.5" />{resetMutation.isPending ? "Issuing…" : "Issue temporary password"}</button>}
            {activeCase.status === "OPEN" && <button type="button" disabled={statusMutation.isPending} onClick={() => statusMutation.mutate("IN_PROGRESS")} className="ml-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold">Start working</button>}
            {(activeCase.status === "OPEN" || activeCase.status === "IN_PROGRESS") && <button type="button" disabled={statusMutation.isPending} onClick={() => statusMutation.mutate("RESOLVED")} className="ml-2 rounded-lg border border-success/30 px-3 py-2 text-xs font-semibold text-success">Mark resolved</button>}
            {activeCase.status === "RESOLVED" && <button type="button" disabled={statusMutation.isPending} onClick={() => statusMutation.mutate("CLOSED")} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold">Close case</button>}
            {(activeCase.status === "OPEN" || activeCase.status === "IN_PROGRESS") && <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3"><label className="text-xs font-medium">SchoolHub access needed?<FormSelect value={requestedAccessLevel} onChange={(event) => setRequestedAccessLevel(event.target.value as "READ_ONLY" | "MANAGE" | "")} className="mt-1 block rounded-lg border border-input bg-background px-2 py-2"><option value="">No portal access requested</option><option value="READ_ONLY">Read-only access</option><option value="MANAGE">Manage access</option></FormSelect></label><button type="button" disabled={escalateMutation.isPending} onClick={() => escalateMutation.mutate()} className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-semibold">{escalateMutation.isPending ? <LoaderCircle className="size-3.5 animate-spin" /> : <ArrowUpRight className="size-3.5" />}Escalate to SchoolHub</button></div>}
            {resetMutation.error && <p role="alert" className="text-xs text-destructive">Could not issue a temporary password: {messageOf(resetMutation.error)}</p>}
            {statusMutation.error && <p role="alert" className="text-xs text-destructive">Could not update the case: {messageOf(statusMutation.error)}</p>}
            {escalateMutation.error && <p role="alert" className="text-xs text-destructive">Could not escalate the case: {messageOf(escalateMutation.error)}</p>}
            {feedback && <p role="status" className="text-xs text-success">{feedback}</p>}
          </header>
          <div className="flex-1 space-y-3 overflow-y-auto bg-muted/50 p-4">
            <div className="rounded-xl border border-border bg-card p-3"><p className="mb-1 text-xs font-semibold">Recorded request</p><p className="whitespace-pre-wrap text-sm">{activeCase.description}</p></div>
            {activeCase.replies.map((item) => <div key={item.id} className="rounded-xl border border-border bg-card p-3"><p className="mb-1 text-xs font-semibold">{item.author.name} · {new Date(item.createdAt).toLocaleString()}</p><p className="whitespace-pre-wrap text-sm">{item.message}</p></div>)}
          </div>
          {activeCase.status !== "CLOSED" && <form onSubmit={(event) => { event.preventDefault(); if (reply.trim().length >= 2) replyMutation.mutate(); }} className="flex items-end gap-2 border-t border-border p-3"><label htmlFor="school-case-reply" className="min-w-0 flex-1 text-xs font-medium">Add case note<textarea id="school-case-reply" value={reply} onChange={(event) => setReply(event.target.value)} minLength={2} maxLength={10000} rows={2} className="mt-1 block w-full resize-y rounded-lg border border-input bg-background p-2 text-sm" /></label><button type="submit" disabled={reply.trim().length < 2 || replyMutation.isPending} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{replyMutation.isPending ? "Sending…" : "Reply"}</button>{replyMutation.error && <span role="alert" className="text-xs text-destructive">{messageOf(replyMutation.error)}</span>}</form>}
          {(activeCase.status === "OPEN" || activeCase.status === "IN_PROGRESS") && activeCase.identityVerifiedAt && <div className="space-y-2 border-t border-border p-3"><label htmlFor="school-support-reason" className="block text-xs font-semibold">Start a support session as this user</label><textarea id="school-support-reason" value={assistReason} onChange={(event) => setAssistReason(event.target.value)} minLength={10} maxLength={500} rows={2} placeholder="What are you helping them complete? (10–500 characters)" className="block w-full rounded-lg border border-input bg-background p-2 text-sm" /><div className="flex flex-wrap items-center justify-between gap-2"><p className="max-w-lg text-[11px] text-muted-foreground">This starts a visible, audited session for this issue. Don’t use impersonation for password recovery.</p><button type="button" disabled={assistReason.trim().length < 10 || startingSupport} onClick={() => void startImpersonation()} className="inline-flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-semibold disabled:opacity-50">{startingSupport && <LoaderCircle className="size-3.5 animate-spin" />}{startingSupport ? "Starting…" : `Assist as ${activeCase.submittedBy.name}`}</button></div></div>}
        </article>}
      </div>
    </div>
  </section>;
}
