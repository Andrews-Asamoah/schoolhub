import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FormField, FormInput, FormSelect, FormTextarea } from "@/components/forms/form-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InlineError } from "@/components/ui/inline-error";
import { toast } from "@/components/ui/toaster";
import { apiFetch } from "@/lib/api";
import { useSchoolRole } from "./school-role-switcher";
import { StudentSearchPicker, type PickedStudent } from "./student-search-picker";

type Overview = { dormitories: number; capacity: number; boarders: number; exeats: { requested: number; approved: number; signedOut: number; overdue: number }; rollCallsToday: number; absentToday: number };
type Dorm = { id: string; name: string; gender: "BOYS" | "GIRLS" | "MIXED"; capacity: number; occupied: number; isActive: boolean; wardenName: string | null; wardenTeacherId: string | null; notes: string | null };
type Resident = { placementId: string; studentId: string; name: string; admissionNumber: string | null; className: string | null; dormitoryId: string; dormitoryName: string | null; bedLabel: string | null; effectiveFrom: string };
type Exeat = { id: string; studentName: string; admissionNumber: string | null; dormitoryName: string | null; type: string; reason: string; status: ExeatStatus; departAt: string; expectedReturnAt: string; overdue: boolean; requestedById: string; decisionNote: string | null };
type ExeatStatus = "REQUESTED" | "APPROVED" | "REJECTED" | "SIGNED_OUT" | "RETURNED" | "CANCELLED";
type Sheet = { dormitory: { id: string; name: string }; taken: { takenAt: string } | null; residents: { studentId: string; name: string; admissionNumber: string | null; bedLabel: string | null; suggested: "ON_EXEAT" | null; recorded: { status: RollStatus; note: string | null } | null }[] };
type RollStatus = "PRESENT" | "ABSENT" | "ON_EXEAT" | "SICKBAY";
type Tab = "overview" | "dormitories" | "residents" | "exeats" | "roll-call";

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" }, { id: "dormitories", label: "Dormitories" }, { id: "residents", label: "Residents" },
  { id: "exeats", label: "Exeats" }, { id: "roll-call", label: "Roll call" },
];
const STATUS_VARIANT = { REQUESTED: "warning", APPROVED: "info", REJECTED: "destructive", SIGNED_OUT: "default", RETURNED: "success", CANCELLED: "secondary" } as const;
const label = (value: string) => value.toLowerCase().replace(/_/g, " ");
const today = () => new Date().toISOString().slice(0, 10);
const when = (value: string) => new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

export function BoardingWorkspace() {
  const { activeRole } = useSchoolRole();
  const manager = ["owner", "admin", "headteacher"].includes(activeRole ?? "");
  const [tab, setTab] = useState<Tab>("overview");
  return (
    <section className="space-y-4" aria-label="Boarding">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Boarding sections">
        {TABS.map((item) => (
          <Button key={item.id} role="tab" aria-selected={tab === item.id} size="sm" variant={tab === item.id ? "default" : "outline"} onClick={() => setTab(item.id)}>{item.label}</Button>
        ))}
      </div>
      {tab === "overview" ? <OverviewTab /> : null}
      {tab === "dormitories" ? <DormitoriesTab manager={manager} /> : null}
      {tab === "residents" ? <ResidentsTab manager={manager} /> : null}
      {tab === "exeats" ? <ExeatsTab /> : null}
      {tab === "roll-call" ? <RollCallTab /> : null}
    </section>
  );
}

function useCommand(keys: string[]) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: () => Promise<unknown>) => request(),
    onSuccess: async () => {
      toast.success("Saved.");
      await Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [key] })));
    },
    onError: (error: Error) => toast.error(error.message),
  });
}
const post = (path: string, body?: unknown) => apiFetch(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

function OverviewTab() {
  const overview = useQuery({ queryKey: ["boarding-overview"], queryFn: () => apiFetch<Overview>("/boarding/overview") });
  const data = overview.data;
  const cards = data
    ? [
        ["Boarders", `${data.boarders} / ${data.capacity} beds`], ["Exeat requests waiting", data.exeats.requested], ["Approved, not yet out", data.exeats.approved],
        ["Away now", data.exeats.signedOut], ["Overdue returns", data.exeats.overdue], ["Roll calls today", `${data.rollCallsToday} (${data.absentToday} absent)`],
      ]
    : [];
  return (
    <div className="space-y-3">
      <InlineError error={overview.error} />
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(([name, value]) => (
          <div key={name} className="rounded-xl border border-border p-4">
            <dt className="text-xs text-muted-foreground">{name}</dt>
            <dd className={`text-2xl font-semibold ${name === "Overdue returns" && Number(value) > 0 ? "text-destructive" : ""}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function DormitoriesTab({ manager }: { manager: boolean }) {
  const dorms = useQuery({ queryKey: ["boarding-dormitories"], queryFn: () => apiFetch<Dorm[]>("/boarding/dormitories") });
  const teachers = useQuery({ queryKey: ["academic-teachers"], enabled: manager, queryFn: () => apiFetch<{ id: string; firstName: string; lastName: string; isActive: boolean }[]>("/academics/teachers") });
  const command = useCommand(["boarding-dormitories", "boarding-overview"]);
  const [form, setForm] = useState({ name: "", gender: "MIXED", capacity: "20", wardenTeacherId: "" });
  const capacity = Number(form.capacity);
  const valid = form.name.trim().length >= 2 && Number.isInteger(capacity) && capacity >= 1;
  return (
    <div className="space-y-4">
      <InlineError error={dorms.error ?? teachers.error} />
      <div className="overflow-auto">
        <Table dense scroll={false} className="w-full text-left text-sm">
          <TableHeader><TableRow><TableHead>Dormitory</TableHead><TableHead>For</TableHead><TableHead>Beds used</TableHead><TableHead>Warden</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {(dorms.data ?? []).map((dorm) => (
              <TableRow key={dorm.id}>
                <TableCell className="font-medium">{dorm.name}</TableCell><TableCell>{label(dorm.gender)}</TableCell>
                <TableCell>{dorm.occupied} / {dorm.capacity}</TableCell><TableCell>{dorm.wardenName ?? "—"}</TableCell>
                <TableCell>
                  <Badge variant={dorm.isActive ? "success" : "secondary"}>{dorm.isActive ? "active" : "inactive"}</Badge>
                  {manager ? (
                    <Button size="sm" variant="ghost" disabled={command.isPending} onClick={() => command.mutate(() => apiFetch(`/boarding/dormitories/${dorm.id}`, { method: "PATCH", body: JSON.stringify({ isActive: !dorm.isActive }) }))}>
                      {dorm.isActive ? "Deactivate" : "Activate"}
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {dorms.data?.length === 0 ? <p className="text-sm text-muted-foreground">No dormitories yet.</p> : null}
      {manager ? (
        <form
          className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid) return;
            command.mutate(async () => {
              await post("/boarding/dormitories", { name: form.name.trim(), gender: form.gender, capacity, wardenTeacherId: form.wardenTeacherId || null });
              setForm({ name: "", gender: "MIXED", capacity: "20", wardenTeacherId: "" });
            });
          }}
        >
          <FormField label="Name" htmlFor="dorm-name"><FormInput id="dorm-name" value={form.name} maxLength={60} onChange={(event) => setForm({ ...form, name: event.target.value })} /></FormField>
          <FormField label="For" htmlFor="dorm-gender">
            <FormSelect id="dorm-gender" value={form.gender} onChange={(event) => setForm({ ...form, gender: event.target.value })}>
              <option value="MIXED">Mixed</option><option value="BOYS">Boys</option><option value="GIRLS">Girls</option>
            </FormSelect>
          </FormField>
          <FormField label="Beds" htmlFor="dorm-capacity"><FormInput id="dorm-capacity" type="number" min={1} max={2000} value={form.capacity} onChange={(event) => setForm({ ...form, capacity: event.target.value })} /></FormField>
          <FormField label="Warden (optional)" htmlFor="dorm-warden">
            <FormSelect id="dorm-warden" value={form.wardenTeacherId} onChange={(event) => setForm({ ...form, wardenTeacherId: event.target.value })}>
              <option value="">No warden yet</option>
              {(teachers.data ?? []).filter((row) => row.isActive).map((row) => <option key={row.id} value={row.id}>{row.firstName} {row.lastName}</option>)}
            </FormSelect>
          </FormField>
          <div className="sm:col-span-4"><Button type="submit" disabled={!valid || command.isPending}>Add dormitory</Button></div>
        </form>
      ) : null}
    </div>
  );
}

function ResidentsTab({ manager }: { manager: boolean }) {
  const dorms = useQuery({ queryKey: ["boarding-dormitories"], queryFn: () => apiFetch<Dorm[]>("/boarding/dormitories") });
  const [dormitoryId, setDormitoryId] = useState("");
  const residents = useQuery({ queryKey: ["boarding-residents", dormitoryId], queryFn: () => apiFetch<Resident[]>(`/boarding/residents${dormitoryId ? `?dormitoryId=${dormitoryId}` : ""}`) });
  const command = useCommand(["boarding-residents", "boarding-dormitories", "boarding-overview"]);
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [place, setPlace] = useState({ type: "BOARDER", dormitoryId: "", bedLabel: "", effectiveFrom: today() });
  const ready = !!student && (place.type === "DAY" || !!place.dormitoryId);
  return (
    <div className="space-y-4">
      <InlineError error={residents.error ?? dorms.error} />
      <FormField label="Dormitory" htmlFor="res-dorm">
        <FormSelect id="res-dorm" className="max-w-xs" value={dormitoryId} onChange={(event) => setDormitoryId(event.target.value)}>
          <option value="">{manager ? "All dormitories" : "All my dormitories"}</option>
          {(dorms.data ?? []).map((dorm) => <option key={dorm.id} value={dorm.id}>{dorm.name}</option>)}
        </FormSelect>
      </FormField>
      <div className="overflow-auto">
        <Table dense scroll={false} className="w-full text-left text-sm">
          <TableHeader><TableRow><TableHead>Pupil</TableHead><TableHead>Class</TableHead><TableHead>Dormitory</TableHead><TableHead>Bed</TableHead><TableHead>Since</TableHead>{manager ? <TableHead /> : null}</TableRow></TableHeader>
          <TableBody>
            {(residents.data ?? []).map((row) => (
              <TableRow key={row.placementId}>
                <TableCell>{row.name}<span className="block text-xs text-muted-foreground">{row.admissionNumber}</span></TableCell>
                <TableCell>{row.className ?? "—"}</TableCell><TableCell>{row.dormitoryName}</TableCell><TableCell>{row.bedLabel ?? "—"}</TableCell><TableCell>{row.effectiveFrom}</TableCell>
                {manager ? (
                  <TableCell>
                    <Button size="sm" variant="ghost" disabled={command.isPending} onClick={() => command.mutate(() => post(`/boarding/placements/${row.placementId}/end`, { effectiveTo: today() }))}>Move out</Button>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {residents.data?.length === 0 ? <p className="text-sm text-muted-foreground">No residents to show.</p> : null}
      {manager ? (
        <form
          className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready || !student) return;
            command.mutate(async () => {
              await post("/boarding/placements", { studentId: student.id, type: place.type, dormitoryId: place.type === "BOARDER" ? place.dormitoryId : undefined, bedLabel: place.bedLabel || undefined, effectiveFrom: place.effectiveFrom });
              setStudent(null);
            });
          }}
        >
          <h3 className="font-medium sm:col-span-2">Place a pupil</h3>
          <StudentSearchPicker id="place-student" value={student} onChange={setStudent} />
          <div className="grid gap-3">
            <FormField label="Residency" htmlFor="place-type">
              <FormSelect id="place-type" value={place.type} onChange={(event) => setPlace({ ...place, type: event.target.value })}>
                <option value="BOARDER">Boarder</option><option value="DAY">Day pupil (ends boarding)</option>
              </FormSelect>
            </FormField>
            {place.type === "BOARDER" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Dormitory" htmlFor="place-dorm">
                  <FormSelect id="place-dorm" value={place.dormitoryId} onChange={(event) => setPlace({ ...place, dormitoryId: event.target.value })}>
                    <option value="">Choose a dormitory</option>
                    {(dorms.data ?? []).filter((dorm) => dorm.isActive).map((dorm) => <option key={dorm.id} value={dorm.id}>{dorm.name} ({dorm.occupied}/{dorm.capacity})</option>)}
                  </FormSelect>
                </FormField>
                <FormField label="Bed (optional)" htmlFor="place-bed"><FormInput id="place-bed" maxLength={20} value={place.bedLabel} onChange={(event) => setPlace({ ...place, bedLabel: event.target.value })} /></FormField>
              </div>
            ) : null}
            <FormField label="From" htmlFor="place-from"><FormInput id="place-from" type="date" value={place.effectiveFrom} onChange={(event) => setPlace({ ...place, effectiveFrom: event.target.value })} /></FormField>
          </div>
          <div className="sm:col-span-2"><Button type="submit" disabled={!ready || command.isPending}>Save placement</Button></div>
        </form>
      ) : null}
    </div>
  );
}

function ExeatsTab() {
  const [status, setStatus] = useState("");
  const exeats = useQuery({ queryKey: ["boarding-exeats", status], queryFn: () => apiFetch<Exeat[]>(`/boarding/exeats${status ? `?status=${status}` : ""}`) });
  const command = useCommand(["boarding-exeats", "boarding-overview"]);
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [form, setForm] = useState({ type: "EXEAT", reason: "", departAt: "", expectedReturnAt: "" });
  const [escort, setEscort] = useState<{ id: string; name: string; confirmed: boolean } | null>(null);
  const [rejecting, setRejecting] = useState<{ id: string; note: string } | null>(null);
  const ready = !!student && form.reason.trim().length >= 5 && !!form.departAt && !!form.expectedReturnAt && new Date(form.expectedReturnAt) > new Date(form.departAt);
  const act = (id: string, path: string, body: unknown = {}) => command.mutate(() => post(`/boarding/exeats/${id}/${path}`, body));

  return (
    <div className="space-y-4">
      <InlineError error={exeats.error} />
      <FormField label="Show" htmlFor="exeat-status">
        <FormSelect id="exeat-status" className="max-w-xs" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">All requests</option>
          {["REQUESTED", "APPROVED", "SIGNED_OUT", "RETURNED", "REJECTED", "CANCELLED"].map((value) => <option key={value} value={value}>{label(value)}</option>)}
        </FormSelect>
      </FormField>
      <div className="overflow-auto">
        <Table dense scroll={false} className="w-full text-left text-sm">
          <TableHeader><TableRow><TableHead>Pupil</TableHead><TableHead>Leave</TableHead><TableHead>Reason</TableHead><TableHead>Status</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader>
          <TableBody>
            {(exeats.data ?? []).map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.studentName}<span className="block text-xs text-muted-foreground">{row.dormitoryName ?? "no longer boarding"}</span></TableCell>
                <TableCell><span className="block">{when(row.departAt)}</span><span className="block text-xs text-muted-foreground">back by {when(row.expectedReturnAt)}</span></TableCell>
                <TableCell>{row.reason}{row.decisionNote ? <span className="block text-xs text-muted-foreground">{row.decisionNote}</span> : null}</TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANT[row.status]}>{label(row.status)}</Badge>
                  {row.overdue ? <Badge variant="destructive" className="ml-1">overdue</Badge> : null}
                </TableCell>
                <TableCell className="space-x-1">
                  {row.status === "REQUESTED" ? (
                    <>
                      <Button size="sm" disabled={command.isPending} onClick={() => act(row.id, "decide", { approve: true })}>Approve</Button>
                      <Button size="sm" variant="outline" onClick={() => setRejecting({ id: row.id, note: "" })}>Reject</Button>
                    </>
                  ) : null}
                  {row.status === "APPROVED" ? <Button size="sm" onClick={() => setEscort({ id: row.id, name: "", confirmed: false })}>Sign out</Button> : null}
                  {row.status === "SIGNED_OUT" ? <Button size="sm" disabled={command.isPending} onClick={() => act(row.id, "return")}>Record return</Button> : null}
                  {row.status === "REQUESTED" || row.status === "APPROVED" ? <Button size="sm" variant="ghost" disabled={command.isPending} onClick={() => act(row.id, "cancel", { reason: "Cancelled by the school" })}>Cancel</Button> : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {exeats.data?.length === 0 ? <p className="text-sm text-muted-foreground">No exeats match.</p> : null}

      {rejecting ? (
        <div className="space-y-2 rounded-xl border border-border p-4">
          <FormField label="Reason for rejecting (shown to staff)" htmlFor="reject-note"><FormTextarea id="reject-note" rows={2} value={rejecting.note} onChange={(event) => setRejecting({ ...rejecting, note: event.target.value })} /></FormField>
          <div className="flex gap-2">
            <Button disabled={rejecting.note.trim().length < 5 || command.isPending} onClick={() => { act(rejecting.id, "decide", { approve: false, note: rejecting.note.trim() }); setRejecting(null); }}>Reject request</Button>
            <Button variant="outline" onClick={() => setRejecting(null)}>Back</Button>
          </div>
        </div>
      ) : null}

      {escort ? (
        <div className="space-y-2 rounded-xl border border-border p-4">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={escort.confirmed} onChange={(event) => setEscort({ ...escort, confirmed: event.target.checked })} />A guardian has confirmed this leave</label>
          <FormField label="Collected by (optional)" htmlFor="escort-name"><FormInput id="escort-name" maxLength={100} value={escort.name} onChange={(event) => setEscort({ ...escort, name: event.target.value })} /></FormField>
          <div className="flex gap-2">
            <Button disabled={!escort.confirmed || command.isPending} onClick={() => { act(escort.id, "sign-out", { guardianConfirmed: true, escortName: escort.name.trim() || undefined }); setEscort(null); }}>Sign pupil out</Button>
            <Button variant="outline" onClick={() => setEscort(null)}>Back</Button>
          </div>
        </div>
      ) : null}

      <form
        className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready || !student) return;
          command.mutate(async () => {
            await post("/boarding/exeats", { studentId: student.id, type: form.type, reason: form.reason.trim(), departAt: new Date(form.departAt).toISOString(), expectedReturnAt: new Date(form.expectedReturnAt).toISOString() });
            setStudent(null);
            setForm({ type: "EXEAT", reason: "", departAt: "", expectedReturnAt: "" });
          });
        }}
      >
        <h3 className="font-medium sm:col-span-2">Request an exeat</h3>
        <StudentSearchPicker id="exeat-student" value={student} onChange={setStudent} />
        <div className="grid gap-3">
          <FormField label="Type" htmlFor="exeat-type">
            <FormSelect id="exeat-type" value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}>
              <option value="EXEAT">Exeat</option><option value="WEEKEND_LEAVE">Weekend leave</option><option value="MEDICAL">Medical</option><option value="OTHER">Other</option>
            </FormSelect>
          </FormField>
          <FormField label="Reason" htmlFor="exeat-reason"><FormInput id="exeat-reason" maxLength={500} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} /></FormField>
        </div>
        <FormField label="Leaves" htmlFor="exeat-depart"><FormInput id="exeat-depart" type="datetime-local" value={form.departAt} onChange={(event) => setForm({ ...form, departAt: event.target.value })} /></FormField>
        <FormField label="Back by" htmlFor="exeat-return" error={form.departAt && form.expectedReturnAt && !ready && new Date(form.expectedReturnAt) <= new Date(form.departAt) ? "The return must be after departure." : undefined}>
          <FormInput id="exeat-return" type="datetime-local" value={form.expectedReturnAt} onChange={(event) => setForm({ ...form, expectedReturnAt: event.target.value })} />
        </FormField>
        <div className="sm:col-span-2"><Button type="submit" disabled={!ready || command.isPending}>Submit request</Button></div>
      </form>
    </div>
  );
}

function RollCallTab() {
  const dorms = useQuery({ queryKey: ["boarding-dormitories"], queryFn: () => apiFetch<Dorm[]>("/boarding/dormitories") });
  const [q, setQ] = useState({ dormitoryId: "", date: today(), session: "EVENING" });
  const [marks, setMarks] = useState<Record<string, { status: RollStatus | ""; note: string }>>({});
  const [loadedKey, setLoadedKey] = useState("");
  const key = `${q.dormitoryId}|${q.date}|${q.session}`;
  const sheet = useQuery({
    queryKey: ["boarding-sheet", key],
    enabled: !!q.dormitoryId && !!q.date,
    queryFn: () => apiFetch<Sheet>(`/boarding/roll-calls/sheet?dormitoryId=${q.dormitoryId}&date=${q.date}&session=${q.session}`),
  });
  const command = useCommand(["boarding-sheet", "boarding-overview"]);

  // Seed the form once per sheet from what was already recorded, or the leave status we can expect.
  if (sheet.data && loadedKey !== key) {
    setLoadedKey(key);
    setMarks(Object.fromEntries(sheet.data.residents.map((row) => [row.studentId, { status: row.recorded?.status ?? row.suggested ?? "", note: row.recorded?.note ?? "" }])));
  }
  const residents = sheet.data?.residents ?? [];
  const missing = residents.filter((row) => !marks[row.studentId]?.status).length;
  return (
    <div className="space-y-4">
      <InlineError error={dorms.error ?? sheet.error} />
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField label="Dormitory" htmlFor="rc-dorm">
          <FormSelect id="rc-dorm" value={q.dormitoryId} onChange={(event) => setQ({ ...q, dormitoryId: event.target.value })}>
            <option value="">Choose a dormitory</option>{(dorms.data ?? []).map((dorm) => <option key={dorm.id} value={dorm.id}>{dorm.name}</option>)}
          </FormSelect>
        </FormField>
        <FormField label="Date" htmlFor="rc-date"><FormInput id="rc-date" type="date" max={today()} value={q.date} onChange={(event) => setQ({ ...q, date: event.target.value })} /></FormField>
        <FormField label="Session" htmlFor="rc-session">
          <FormSelect id="rc-session" value={q.session} onChange={(event) => setQ({ ...q, session: event.target.value })}>
            <option value="MORNING">Morning</option><option value="EVENING">Evening</option><option value="NIGHT">Night</option>
          </FormSelect>
        </FormField>
      </div>
      {sheet.data ? (
        <>
          <p className="text-sm text-muted-foreground">{sheet.data.taken ? `Taken ${when(sheet.data.taken.takenAt)}. Saving again amends it.` : "Not taken yet."} Mark every resident: pupils signed out on leave are pre-filled.</p>
          <div className="overflow-auto">
            <Table dense scroll={false} className="w-full text-left text-sm">
              <TableHeader><TableRow><TableHead>Pupil</TableHead><TableHead>Bed</TableHead><TableHead>Status</TableHead><TableHead>Note</TableHead></TableRow></TableHeader>
              <TableBody>
                {residents.map((row) => (
                  <TableRow key={row.studentId}>
                    <TableCell>{row.name}<span className="block text-xs text-muted-foreground">{row.admissionNumber}</span></TableCell>
                    <TableCell>{row.bedLabel ?? "—"}</TableCell>
                    <TableCell>
                      <FormSelect aria-label={`Status for ${row.name}`} value={marks[row.studentId]?.status ?? ""} onChange={(event) => setMarks({ ...marks, [row.studentId]: { status: event.target.value as RollStatus | "", note: marks[row.studentId]?.note ?? "" } })}>
                        <option value="">Not marked</option>
                        {(["PRESENT", "ABSENT", "ON_EXEAT", "SICKBAY"] as const).map((value) => <option key={value} value={value}>{label(value)}</option>)}
                      </FormSelect>
                    </TableCell>
                    <TableCell><FormInput aria-label={`Note for ${row.name}`} maxLength={300} value={marks[row.studentId]?.note ?? ""} onChange={(event) => setMarks({ ...marks, [row.studentId]: { status: marks[row.studentId]?.status ?? "", note: event.target.value } })} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {residents.length === 0 ? <p className="text-sm text-muted-foreground">Nobody lived in this dormitory on that date.</p> : null}
          {missing > 0 ? <p role="status" className="text-sm text-muted-foreground">{missing} resident(s) still to mark.</p> : null}
          <Button
            disabled={!residents.length || missing > 0 || command.isPending}
            onClick={() => command.mutate(() => post("/boarding/roll-calls", { ...q, entries: residents.map((row) => ({ studentId: row.studentId, status: marks[row.studentId]!.status, note: marks[row.studentId]!.note.trim() || undefined })) }))}
          >
            Save roll call
          </Button>
        </>
      ) : null}
    </div>
  );
}
