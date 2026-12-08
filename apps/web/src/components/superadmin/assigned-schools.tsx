import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { LifeBuoy, Monitor, School } from "lucide-react";
import { platformSchoolRoleLabels, type PlatformSchoolRole } from "@schoolhub/shared";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-host";
import { toast } from "@/components/ui/toaster";
import { apiFetch, errorText } from "@/lib/api";
import { PageHeader } from "./page-header";
import { StatCard } from "./stat-card";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "./state-panels";
import { SubscriptionBadge } from "./subscription-badge";
import { staffSchoolsKey, useAssignedSchools, type Assignment } from "./staff-data";

const roleHelp: Record<PlatformSchoolRole, string> = {
  SUPPORT: "You can open this school's portal when its staff submit a support request that authorizes you.",
  DESKTOP_ACCESS: "You can turn the desktop app on or off for this school.",
};

/** Platform-team home: the schools assigned to this person and what they can do in each. */
export function AssignedSchools() {
  const cache = useQueryClient();
  const schools = useAssignedSchools();
  const access = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      apiFetch(`/platform-staff/schools/${id}/desktop-access`, {
        method: "PATCH", body: JSON.stringify({ enabled }),
      }),
    onSuccess: async () => { await cache.invalidateQueries({ queryKey: staffSchoolsKey }); toast.success("Desktop access updated."); },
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

  const list = schools.data ?? [];
  const supportCount = list.filter((school) => school.role === "SUPPORT").length;
  const desktopCount = list.filter((school) => school.role === "DESKTOP_ACCESS").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform team"
        title="Assigned schools"
        description="The schools a SuperAdmin has assigned to you, and what you can do in each."
      />
      {schools.isPending ? <LoadingPanel label="Loading assigned schools…" />
        : schools.error ? <ErrorPanel message={schools.error.message} onRetry={() => void schools.refetch()} />
        : list.length === 0 ? (
          <EmptyPanel
            icon={<School className="size-6" aria-hidden="true" />}
            title="No schools assigned yet"
            description="A SuperAdmin needs to assign you to a school before it appears here. Ask them to add you as school support or desktop access manager."
          />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard label="Assigned schools" value={list.length} icon={School} />
              <StatCard label="School support" value={supportCount} icon={LifeBuoy} color="info" />
              <StatCard label="Desktop access" value={desktopCount} icon={Monitor} color="success" />
            </div>
            <ul className="grid gap-4 sm:grid-cols-2">
              {list.map((school) => (
                <li key={school.id} className="space-y-3 rounded-xl border border-border bg-card p-5">
                  <div>
                    <h2 className="font-semibold">{school.name}</h2>
                    <p className="text-sm text-muted-foreground">{school.subdomain} · {platformSchoolRoleLabels[school.role]}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">{roleHelp[school.role]}</p>
                  <SubscriptionBadge status={school.subscriptionStatus} expiresAt={school.expiresAt} />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm">Desktop access {school.desktopEnabled ? "enabled" : "disabled"}</p>
                    {school.role === "DESKTOP_ACCESS" && (
                      <Button variant="outline" size="sm" disabled={access.isPending} onClick={() => void toggleDesktop(school)}>
                        {school.desktopEnabled ? "Disable" : "Enable"} desktop access
                      </Button>
                    )}
                    {school.role === "SUPPORT" && (
                      <Button asChild variant="outline" size="sm"><Link to="/admin/support">Support requests</Link></Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
    </div>
  );
}
