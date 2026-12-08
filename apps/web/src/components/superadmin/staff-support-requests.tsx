import { LifeBuoy } from "lucide-react";
import { PageHeader } from "./page-header";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "./state-panels";
import { SchoolSupportAccessButton } from "./school-support-access-button";
import { useAuthorizedSupportRequests } from "./staff-data";

/** Support requests from schools that authorize this team member to open their portal. */
export function StaffSupportRequests() {
  const tickets = useAuthorizedSupportRequests();
  const open = (tickets.data ?? []).filter((ticket) => ticket.school);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform team"
        title="Support requests"
        description="Open a school workspace only when an active request authorizes support. Each session lasts one hour and is audited."
      />
      {tickets.isPending ? <LoadingPanel label="Checking authorized requests…" />
        : tickets.error ? <ErrorPanel message="Support requests could not be loaded." onRetry={() => void tickets.refetch()} />
        : open.length === 0 ? (
          <EmptyPanel
            icon={<LifeBuoy className="size-6" aria-hidden="true" />}
            title="No active school requests authorize workspace access."
            description="Your school assignment limits which school you can support; it does not grant ongoing access. Ask a school owner, admin, or headteacher to submit an open request from the school portal's Support page and explicitly authorize read-only or manage access. Once submitted, the request and its “Open authorized school portal” action will appear here."
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {open.map((ticket) => (
              <li key={ticket.id} className="space-y-3 rounded-xl border border-border bg-card p-4">
                <div>
                  <p className="font-semibold">{ticket.subject}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{ticket.school?.name} · {ticket.status.toLowerCase().replace("_", " ")}</p>
                </div>
                <p className="text-xs text-muted-foreground">School-approved level: {ticket.requestedAccessLevel === "MANAGE" ? "Read or manage records" : "Read only"}</p>
                <SchoolSupportAccessButton platformStaff ticket={{ ...ticket, school: ticket.school! }} />
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
