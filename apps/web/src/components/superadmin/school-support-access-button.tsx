import { DialogOverlay } from "@/components/ui/dialog-overlay";
import { FormSelect } from "@/components/forms/form-controls";
import { useState } from "react";
import { Headset, LoaderCircle } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { setPlatformSupportAccess } from "@/lib/platform-support-access";

interface Props {
  platformStaff?: boolean;
  ticket: {
    id: string;
    status: "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
    requestedAccessLevel: "READ_ONLY" | "MANAGE" | null;
    school: { id: string; name: string; subdomain: string };
  };
}

export function SchoolSupportAccessButton({ ticket, platformStaff = false }: Props) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [level, setLevel] = useState<"READ_ONLY" | "MANAGE">("READ_ONLY");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!ticket.requestedAccessLevel || (ticket.status !== "OPEN" && ticket.status !== "IN_PROGRESS")) return null;

  async function start() {
    if (reason.trim().length < 10) return;
    setPending(true);
    setError(null);
    try {
      const result = await apiFetch<{
        id: string;
        school: { id: string; name: string; subdomain: string };
        ticketId: string;
        level: "READ_ONLY" | "MANAGE";
        expiresAt: string;
      }>(platformStaff ? "/platform-staff/support-access" : "/super-admin/support-access", {
        method: "POST",
        body: JSON.stringify({ ticketId: ticket.id, level, reason: reason.trim() }),
      });
      setPlatformSupportAccess({
        id: result.id,
        schoolId: result.school.id,
        schoolName: result.school.name,
        subdomain: result.school.subdomain,
        ticketId: result.ticketId,
        level: result.level,
        expiresAt: result.expiresAt,
        reason: reason.trim(),
      });
      window.location.assign(`/dashboard?school=${encodeURIComponent(result.school.subdomain)}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start support access.");
      setPending(false);
    }
  }

  return <>
    <button type="button" onClick={() => setOpen(true)} className="superadmin-button-secondary inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold">
      <Headset className="size-3.5" /> Open authorized school portal
    </button>
    {open && <DialogOverlay onEscape={() => { if (!pending) setOpen(false); }} className="fixed inset-0 z-100 flex items-center justify-center bg-overlay p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) setOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="support-access-title" className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <h2 id="support-access-title" className="text-lg font-semibold">Assist {ticket.school.name}</h2>
        <p className="mt-2 text-sm text-muted-foreground">This ticket authorizes a one-hour platform support session. Your platform account remains visible and all access is audited.</p>
        <label htmlFor="support-access-level" className="mt-5 block text-sm font-medium">Access requested by the school</label>
        <FormSelect id="support-access-level" value={level} onChange={(event) => setLevel(event.target.value as "READ_ONLY" | "MANAGE")} className="mt-2 w-full rounded-lg border border-input bg-background p-2.5 text-sm">
          <option value="READ_ONLY">Read only</option>
          {ticket.requestedAccessLevel === "MANAGE" && <option value="MANAGE">Manage school records</option>}
        </FormSelect>
        <label htmlFor="support-access-reason" className="mt-4 block text-sm font-medium">Reason for access</label>
        <textarea id="support-access-reason" autoFocus required minLength={10} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-28 w-full rounded-lg border border-input bg-background p-3 text-sm" placeholder="Describe the action needed for this support case." />
        <div className="mt-1 text-right text-xs text-muted-foreground">{reason.trim().length}/500</div>
        {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" disabled={pending} onClick={() => setOpen(false)} className="rounded-lg border border-border px-4 py-2 text-sm font-medium">Cancel</button>
          <button type="button" disabled={pending || reason.trim().length < 10} onClick={() => void start()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">{pending && <LoaderCircle className="size-4 animate-spin" />}Start support session</button>
        </div>
      </section>
    </DialogOverlay>}
  </>;
}
