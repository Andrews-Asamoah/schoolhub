import { SchoolSmsAccountPanel } from "@/components/school/school-sms-account-panel";
import { authClient, useSession } from "@/lib/auth-client";
import { useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSchoolRole } from "@/components/school/school-role-switcher";
import { useSchoolOrganization } from "@/components/school/school-organization";
import { apiFetch } from "@/lib/api";
import { InlineError } from "@/components/ui/inline-error";
import { QueryError } from "@/components/ui/query-error";
import { deliveryRefetchInterval } from "@/lib/delivery-history";
import { canManageSchoolSettings } from "@/lib/settings-tabs";

type Preferences = { emailEnabled: boolean; smsEnabled: boolean };
type Settings = Preferences & {
  smsConnectionId?: string | null;
  emailDailyLimit: number;
  smsDailyLimit: number;
  providers?: { resend: boolean; hubtel: boolean };
};
type Delivery = {
  id: string;
  channel: string;
  status: string;
  attempts: number;
  reason: string | null;
  createdAt: string;
};
type History = {
  items: Delivery[];
  total: number;
  page: number;
  limit: number;
};
const inputStyle =
  "rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground";
const buttonStyle =
  "rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-muted disabled:opacity-50";
const panelStyle =
  "space-y-3 rounded-2xl border border-border bg-card p-4 text-foreground sm:p-5";

function ChannelForm({
  value,
  school,
  pending,
  onSave,
}: {
  value: Preferences | Settings;
  school?: boolean;
  pending: boolean;
  onSave: (data: Settings) => void;
}) {
  const smsNeedsAccount = !!school && "smsConnectionId" in value && !value.smsConnectionId;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({
      emailEnabled: form.has("email"),
      smsEnabled: form.has("sms"),
      emailDailyLimit: Number(form.get("emailDailyLimit") ?? 0),
      smsDailyLimit: Number(form.get("smsDailyLimit") ?? 0),
    });
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="email"
            defaultChecked={value.emailEnabled}
          />
          {school ? "Enable school email" : "Email me school alerts"}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="sms" defaultChecked={value.smsEnabled} disabled={smsNeedsAccount} aria-describedby={smsNeedsAccount ? "sms-needs-account" : undefined} />
          {school ? "Enable school SMS" : "Text me school alerts"}
        </label>
      </div>
      {smsNeedsAccount && (
        <p id="sms-needs-account" className="text-xs text-muted-foreground">
          School SMS cannot be enabled until a Hubtel account is connected under School-funded SMS.
        </p>
      )}
      {school && "emailDailyLimit" in value && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs">
            Daily email limit (UTC)
            <input
              className={inputStyle}
              name="emailDailyLimit"
              type="number"
              min="0"
              max="100000"
              required
              defaultValue={value.emailDailyLimit}
            />
          </label>
          <label className="grid gap-1 text-xs">
            Daily SMS limit (UTC)
            <input
              className={inputStyle}
              name="smsDailyLimit"
              type="number"
              min="0"
              max="10000"
              required
              defaultValue={value.smsDailyLimit}
            />
          </label>
        </div>
      )}
      <button className={buttonStyle} disabled={pending}>
        {pending
          ? "Saving…"
          : school
            ? "Save school delivery settings"
            : "Save my delivery preferences"}
      </button>
    </form>
  );
}

/** Who is looking, and the cache key shared by every part of this screen. */
function useDeliveryScope() {
  const { activeRole } = useSchoolRole();
  const { activeOrganization } = useSchoolOrganization(false);
  return {
    activeRole,
    activeOrganization,
    admin: canManageSchoolSettings(activeRole),
    key: ["notification-delivery", activeOrganization?.id, activeRole] as const,
  };
}

/** The person's own choices: whether to be emailed or texted, and verifying their email address. */
export function DeliveryPreferencesSection() {
  const { key } = useDeliveryScope();
  const session = useSession();
  const client = useQueryClient();
  const preferences = useQuery({
    queryKey: [...key, "preferences"],
    queryFn: () => apiFetch<Preferences>("/notifications/delivery/preferences"),
    retry: false,
  });
  const verifyEmail = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const email = session.data?.user.email;
      if (!email) throw new Error("Sign in to verify your email.");
      const result = await authClient.sendVerificationEmail({ email, callbackURL: window.location.href });
      if (result.error) throw new Error(result.error.message ?? "Unable to send verification email.");
    },
  });
  const checkVerification = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const result = await authClient.getSession({ query: { disableCookieCache: true } });
      if (result.error) throw new Error(result.error.message ?? "Unable to check email verification.");
      if (!result.data?.user.emailVerified) throw new Error("Your email is not verified yet. Open the link in your verification email, then check again.");
      await session.refetch();
      await client.invalidateQueries({ queryKey: ["notification-delivery"] });
    },
  });
  const save = useMutation({
    meta: { silent: true, success: "Delivery preferences saved." },
    mutationFn: (value: Settings) =>
      apiFetch("/notifications/delivery/preferences", {
        method: "PATCH",
        body: JSON.stringify({ emailEnabled: value.emailEnabled, smsEnabled: value.smsEnabled }),
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["notification-delivery"] }),
  });
  return (
    <section className={panelStyle}>
      <h2 className="text-sm font-semibold">Email & SMS preferences</h2>
      <p className="text-xs leading-5 text-muted-foreground">
        Choose alerts for this school. Email uses your verified account address; SMS uses your Ghana mobile number in your
        profile. Only a general sign-in reminder is sent. You can withdraw consent here at any time. School availability and
        daily limits apply.
      </p>
      {session.data?.user.emailVerified === false && (
        <div className="space-y-2 rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">
            Verify your account email before email alerts can be delivered. Open the link in the verification email, then check
            its status here.
          </p>
          <button type="button" className={buttonStyle} disabled={verifyEmail.isPending || verifyEmail.isSuccess} onClick={() => verifyEmail.mutate()}>
            {verifyEmail.isPending ? "Sending verification…" : "Verify my email"}
          </button>
          <InlineError variant="text" error={verifyEmail.error} />
          {verifyEmail.isSuccess && <p role="status" className="text-xs">Verification email requested. Check your inbox and spam folder.</p>}
          <button type="button" className={buttonStyle} disabled={checkVerification.isPending} onClick={() => checkVerification.mutate()}>
            {checkVerification.isPending ? "Checking verification…" : "Check email verification status"}
          </button>
          <InlineError variant="text" error={checkVerification.error} />
        </div>
      )}
      {session.data?.user.emailVerified === true && <p role="status" className="text-xs text-success">Your account email is verified.</p>}
      <QueryError query={preferences} what="Your delivery preferences" />
      {preferences.data ? (
        <ChannelForm key={JSON.stringify(preferences.data)} value={preferences.data} pending={save.isPending} onSave={(value) => save.mutate(value)} />
      ) : (
        !preferences.isError && <p role="status" className="text-xs">Loading preferences…</p>
      )}
      <InlineError error={save.error} />
    </section>
  );
}

/** Owners and admins: the school's Hubtel SMS account and its sending limits. */
export function SchoolDeliveryControlsSection() {
  const { key, admin, activeOrganization } = useDeliveryScope();
  const client = useQueryClient();
  const settings = useQuery({
    queryKey: [...key, "settings"],
    queryFn: () => apiFetch<Settings>("/notifications/delivery/settings"),
    enabled: admin,
    retry: false,
  });
  const save = useMutation({
    meta: { silent: true, success: "School delivery settings saved." },
    mutationFn: (value: Settings) => apiFetch("/notifications/delivery/settings", { method: "PATCH", body: JSON.stringify(value) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["notification-delivery"] }),
  });
  if (!admin) return null;
  return (
    <>
      <SchoolSmsAccountPanel scopeKey={activeOrganization?.id ?? ""} />
      <section className={panelStyle}>
        <h2 className="text-sm font-semibold">School delivery controls</h2>
        <p className="text-xs leading-5 text-muted-foreground">
          External delivery starts only when the server is configured, a channel is enabled, its limit is above zero, and
          recipients opt in. Limits count send reservations; retries keep their reservation within the same UTC day. SMS alerts
          are one segment.
        </p>
        <QueryError query={settings} what="School delivery settings" />
        {settings.data && (
          <>
            <p className="text-xs">
              Resend: {settings.data.providers?.resend ? "Configured" : "Unavailable"} · Hubtel:{" "}
              {settings.data.providers?.hubtel ? "Configured" : "Unavailable"}
            </p>
            <ChannelForm key={JSON.stringify(settings.data)} value={settings.data} school pending={save.isPending} onSave={(value) => save.mutate(value)} />
          </>
        )}
        <InlineError error={save.error} />
      </section>
    </>
  );
}

/** What was sent and what happened to it; the school's for owners and admins, otherwise the person's own. */
export function DeliveryHistorySection() {
  const { key, admin } = useDeliveryScope();
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<"all" | "attention">("all");
  const [retryId, setRetryId] = useState("");
  const [reason, setReason] = useState("");
  const history = useQuery({
    queryKey: [...key, "history", filter, page],
    queryFn: () => apiFetch<History>(`/notifications/delivery/${admin ? "school-history" : "history"}?page=${page}&filter=${filter}`),
    // Keep the list on screen while the next page or filter loads, instead of flashing "Loading".
    placeholderData: keepPreviousData,
    retry: false,
    // Only while something is still being sent: once everything has settled, polling just adds load.
    refetchInterval: (query) => deliveryRefetchInterval(query.state.data?.items),
  });
  const retry = useMutation({
    meta: { silent: true, success: "Email retry requested." },
    mutationFn: () => apiFetch(`/notifications/delivery/${retryId}/retry`, { method: "POST", body: JSON.stringify({ reason }) }),
    onSuccess: async () => {
      setRetryId("");
      setReason("");
      await client.invalidateQueries({ queryKey: ["notification-delivery"] });
    },
  });
  return (
    <section className={panelStyle}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-sm font-semibold">{admin ? "School delivery history" : "My delivery history"}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Show deliveries" className="flex gap-1">
            {([["all", "All"], ["attention", "Needs attention"]] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                className={`${buttonStyle} ${filter === value ? "border-primary bg-primary/10 text-primary" : ""}`}
                onClick={() => { setFilter(value); setPage(1); }}
              >
                {label}
              </button>
            ))}
          </div>
          <button type="button" className={buttonStyle} disabled={history.isFetching} onClick={() => void history.refetch()}>
            {history.isFetching ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        Accepted means the provider received the message. Delivered requires a delivery receipt and does not mean it was read.
        Unknown outcomes require investigation; SMS is never automatically resent when its outcome is uncertain. Older in-app
        alerts are not sent retroactively.
      </p>
      <QueryError query={history} what="Delivery history" />
      {!history.data ? (
        !history.isError && <p role="status" className="text-xs">Loading deliveries…</p>
      ) : !history.data.items.length ? (
        <p className="text-sm text-muted-foreground">
          {filter === "attention" ? "Nothing needs attention right now." : "No external deliveries yet."}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {history.data.items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">{item.channel} · {item.status.replaceAll("_", " ")}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(item.createdAt).toLocaleString()} · {item.attempts} attempt{item.attempts === 1 ? "" : "s"}
                </p>
                {item.reason && <p className="mt-1 break-words text-xs text-muted-foreground">{item.reason.replaceAll("_", " ")}</p>}
              </div>
              {admin && item.channel === "EMAIL" && ["DEAD", "FAILED"].includes(item.status) && (
                <button type="button" className={buttonStyle} onClick={() => { setRetryId(item.id); setReason(""); retry.reset(); }}>
                  Review email retry
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {history.data && history.data.total > 25 && (
        <div className="flex items-center gap-3 text-xs">
          <button type="button" className={buttonStyle} disabled={page === 1} onClick={() => setPage(page - 1)}>Previous deliveries</button>
          <span>Page {page} of {Math.ceil(history.data.total / 25)}</span>
          <button type="button" className={buttonStyle} disabled={page * 25 >= history.data.total} onClick={() => setPage(page + 1)}>Next deliveries</button>
        </div>
      )}
      {retryId && (
        <form className="space-y-2 rounded-lg border border-border p-3" onSubmit={(event) => { event.preventDefault(); retry.mutate(); }}>
          <p className="text-xs">
            Retry only after correcting the cause. The API permits unaccepted failed email within the original 23-hour window and
            preserves its idempotency key.
          </p>
          <label className="grid gap-1 text-xs">
            Retry reason
            <textarea className={inputStyle} required minLength={10} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          <InlineError error={retry.error} />
          <div className="flex gap-2">
            <button className={buttonStyle} disabled={retry.isPending}>{retry.isPending ? "Retrying…" : "Retry email"}</button>
            <button type="button" className={buttonStyle} onClick={() => setRetryId("")}>Cancel retry</button>
          </div>
        </form>
      )}
    </section>
  );
}

/** All three parts together, as the Notifications page shows them. */
export function NotificationDeliveryWorkspace() {
  return (
    <div className="space-y-4">
      <DeliveryPreferencesSection />
      <SchoolDeliveryControlsSection />
      <DeliveryHistorySection />
    </div>
  );
}
