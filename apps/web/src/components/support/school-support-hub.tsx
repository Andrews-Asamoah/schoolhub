import { useState } from "react";
import { MessageSquareText, UsersRound } from "lucide-react";
import { SchoolUserSupportDesk } from "./school-user-support-desk";
import { TicketWorkspace } from "./ticket-workspace";
import { useSchoolRole } from "@/components/school/school-role-switcher";

export function SchoolSupportHub() {
  const [view, setView] = useState<"users" | "platform">("users");
  const { activeRole } = useSchoolRole();
  const canHelpSchoolUsers = ["owner", "admin", "headteacher"].includes(activeRole ?? "");
  const canEscalateToSchoolHub = [...["owner", "admin", "headteacher"], "accountant"].includes(activeRole ?? "");
  if (!canEscalateToSchoolHub) return <TicketWorkspace mode="school-local" />;
  if (!canHelpSchoolUsers) return <TicketWorkspace mode="school" />;
  return <div className="space-y-5">
    <nav aria-label="Support areas" className="flex flex-wrap gap-2">
      <button type="button" aria-pressed={view === "users"} onClick={() => setView("users")} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${view === "users" ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}><UsersRound className="size-4" />Help school users</button>
      <button type="button" aria-pressed={view === "platform"} onClick={() => setView("platform")} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${view === "platform" ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}><MessageSquareText className="size-4" />Contact SchoolHub</button>
    </nav>
    {view === "users" ? <SchoolUserSupportDesk /> : <TicketWorkspace mode="school" />}
  </div>;
}
