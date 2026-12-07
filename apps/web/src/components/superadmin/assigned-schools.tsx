import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { platformSchoolRoleLabels, type PlatformSchoolRole } from "@schoolhub/shared";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-host";
import { toast } from "@/components/ui/toaster";
import { useLogout } from "@/hooks/use-logout";
import { apiFetch, errorText } from "@/lib/api";
import { SubscriptionBadge } from "./subscription-badge";
import { SchoolSupportAccessButton } from "./school-support-access-button";

interface Assignment {
  id: string;
  name: string;
  subdomain: string;
  role: PlatformSchoolRole;
  subscriptionStatus: string;
  expiresAt: string | null;
  desktopEnabled: boolean;
}

interface SupportTicket {
  id: string;
  subject: string;
  status: "OPEN" | "IN_PROGRESS";
  requestedAccessLevel: "READ_ONLY" | "MANAGE" | null;
  requestChannel: string;
  updatedAt: string;
  school: { id: string; name: string; subdomain: string } | null;
}

export function AssignedSchools() {
  const { logout, isSigningOut, error } = useLogout();
  const cache = useQueryClient();
  const queryKey = ["platform-staff", "schools"];
  const schools = useQuery({
    queryKey,
    queryFn: () => apiFetch<Assignment[]>("/platform-staff/schools"),
    retry: false,
  });
  const supportTickets = useQuery({
    queryKey: ["platform-staff", "support-tickets"],
    queryFn: () => apiFetch<SupportTicket[]>("/platform-staff/support-tickets"),
    retry: false,
  });
  const access = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      apiFetch(`/platform-staff/schools/${id}/desktop-access`, {
        method: "PATCH", body: JSON.stringify({ enabled }),
      }),
    onSuccess: async () => { await cache.invalidateQueries({ queryKey }); toast.success("Desktop access updated."); },
    onError: (cause) => toast.error(errorText(cause)),
  });

  async function toggleDesktop(school: Assignment) {
    const enabled = !school.desktopEnabled;
    if (!await confirmAction({
      title: `${enabled ? "Enable" : "Disable"} desktop access for ${school.name}?`,
      description: "The school still needs an active subscription or trial to use the desktop app.",
      confirmLabel: enabled ? "Enable access" : "Disable access",
    })) return;
    access.mutate({ id: school.id, enabled });
  }

  return (
    <main className="superadmin-app-shell mx-auto min-h-screen max-w-5xl space-y-6 px-6 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-sm text-muted-foreground">Platform team</p><h1 className="text-2xl font-bold">Assigned schools</h1></div>
        <Button variant="outline" disabled={isSigningOut} onClick={() => void logout()}>Sign out</Button>
      </header>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {schools.isPending && <p role="status">Loading assigned schools…</p>}
      {schools.error && <p role="alert" className="text-destructive">{schools.error.message} <Button variant="outline" onClick={() => void schools.refetch()}>Retry</Button></p>}
      {schools.data?.length === 0 && <p className="rounded-xl border border-border bg-card p-5">A SuperAdmin can assign your first school.</p>}
      <section className="space-y-3" aria-labelledby="support-requests-title">
        <div><h2 id="support-requests-title" className="text-lg font-semibold">Authorized support requests</h2><p className="text-sm text-muted-foreground">Open a school workspace only when an active request authorizes support. Each session lasts one hour and is audited.</p></div>
        {supportTickets.isPending ? <p role="status" className="text-sm text-muted-foreground">Checking authorized requests…</p> : supportTickets.error ? <p role="alert" className="text-sm text-destructive">Support requests could not be loaded. <Button variant="outline" size="sm" onClick={() => void supportTickets.refetch()}>Retry</Button></p> : !supportTickets.data?.length ? <div className="rounded-xl border border-dashed border-border bg-card/60 p-4 text-sm text-muted-foreground"><p className="font-medium text-foreground">No active school requests authorize workspace access.</p><p className="mt-1">Your school assignment limits which school you can support; it does not grant ongoing access. Ask a school owner, admin, or headteacher to submit an open request from the school portal’s Support page and explicitly authorize read-only or manage access. Once submitted, the request and its “Open authorized school portal” action will appear here.</p></div> : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {supportTickets.data.filter((ticket) => ticket.school).map((ticket) => <li key={ticket.id} className="space-y-3 rounded-xl border border-border bg-card p-4">
              <div><p className="font-semibold">{ticket.subject}</p><p className="mt-1 text-sm text-muted-foreground">{ticket.school?.name} · {ticket.status.toLowerCase().replace("_", " ")}</p></div>
              <p className="text-xs text-muted-foreground">School-approved level: {ticket.requestedAccessLevel === "MANAGE" ? "Read or manage records" : "Read only"}</p>
              <SchoolSupportAccessButton platformStaff ticket={{ ...ticket, school: ticket.school! }} />
            </li>)}
          </ul>
        )}
      </section>
      <ul className="grid gap-4 sm:grid-cols-2">
        {schools.data?.map((school) => (
          <li key={school.id} className="space-y-3 rounded-xl border border-border bg-card p-5">
            <div><h2 className="font-semibold">{school.name}</h2><p className="text-sm text-muted-foreground">{school.subdomain} · {platformSchoolRoleLabels[school.role]}</p></div>
            <SubscriptionBadge status={school.subscriptionStatus} expiresAt={school.expiresAt} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm">Desktop access {school.desktopEnabled ? "enabled" : "disabled"}</p>
              {school.role === "DESKTOP_ACCESS" && <Button variant="outline" size="sm" disabled={access.isPending}
                onClick={() => void toggleDesktop(school)}>{school.desktopEnabled ? "Disable" : "Enable"} desktop access</Button>}
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
