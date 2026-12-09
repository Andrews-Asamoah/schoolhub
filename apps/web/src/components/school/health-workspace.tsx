import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BLOOD_GROUPS, FEVER_C, GUARDIAN_CONTACT_METHODS, SICKBAY_OUTCOMES } from "@schoolhub/shared";
import { FormField, FormInput, FormSelect, FormTextarea } from "@/components/forms/form-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { toast } from "@/components/ui/toaster";
import { apiFetch } from "@/lib/api";
import { useSchoolRole } from "./school-role-switcher";
import { StudentSearchPicker, type PickedStudent } from "./student-search-picker";

type Medication = { id: string; drugName: string; dose: string; route: string | null; givenAt: string; overrideReason: string | null };
type Visit = {
  id: string; studentName: string; className: string | null; visitedAt: string; complaint: string; symptoms: string | null;
  temperatureC: number | null; pulseBpm: number | null; weightKg: number | null; assessment: string | null; treatment: string | null;
  outcome: string | null; status: "OPEN" | "CLOSED"; guardianNotifiedAt: string | null; guardianNotifiedVia: string | null; followUpOn: string | null; medications: Medication[];
};
type Condition = { id: string; kind: string; name: string; severity: "MILD" | "MODERATE" | "SEVERE"; actionPlan: string | null; showToTeachers: boolean; isActive: boolean };
type Profile = { bloodGroup: string | null; physicianName: string | null; physicianPhone: string | null; consentFirstAid: boolean; consentReferral: boolean; notes: string | null } | null;
type RecordData = { student: { id: string; name: string; admissionNumber: string | null; className: string | null }; profile: Profile; conditions: Condition[]; visits: Visit[] };
type Alert = { studentId: string; name: string; admissionNumber: string | null; className: string | null; conditions: { id: string; kind: string; name: string; severity: Condition["severity"]; actionPlan: string | null }[] };

const SEVERITY_VARIANT = { MILD: "secondary", MODERATE: "warning", SEVERE: "destructive" } as const;
const label = (value: string) => value.toLowerCase().replace(/_/g, " ");
const when = (value: string) => new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const optionalNumber = (value: string) => (value.trim() === "" ? undefined : Number(value));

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
const send = (method: string, path: string, body?: unknown) => apiFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export function HealthWorkspace() {
  const { activeRole } = useSchoolRole();
  if (activeRole === "teacher") {
    return (
      <section className="space-y-3" aria-label="Medical alerts">
        <p className="text-sm text-muted-foreground">Conditions the school nurse has flagged for teachers, for the classes you teach. Keep this information confidential.</p>
        <AlertsPanel />
      </section>
    );
  }
  return <ClinicWorkspace canWrite={activeRole === "staff"} />;
}

type Tab = "visits" | "record" | "alerts";

function ClinicWorkspace({ canWrite }: { canWrite: boolean }) {
  const [tab, setTab] = useState<Tab>("visits");
  const overview = useQuery({ queryKey: ["health-overview"], queryFn: () => apiFetch<{ openVisits: number; visitsToday: number; pupilsWithSevereConditions: number; followUpsThisWeek: number }>("/pupil-health/overview") });
  const stats = overview.data;
  return (
    <section className="space-y-4" aria-label="Sickbay and health">
      <InlineError error={overview.error} />
      {stats ? (
        <dl className="grid gap-3 sm:grid-cols-4">
          {[["Open visits", stats.openVisits], ["Visits today", stats.visitsToday], ["Pupils with severe conditions", stats.pupilsWithSevereConditions], ["Follow-ups this week", stats.followUpsThisWeek]].map(([name, value]) => (
            <div key={name} className="rounded-xl border border-border p-3">
              <dt className="text-xs text-muted-foreground">{name}</dt><dd className="text-2xl font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {!canWrite ? <p className="text-sm text-muted-foreground">You have read-only access. Opening a pupil's record is logged.</p> : null}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Health sections">
        {([["visits", "Sickbay visits"], ["record", "Pupil record"], ["alerts", "Teacher alerts"]] as const).map(([id, text]) => (
          <Button key={id} role="tab" aria-selected={tab === id} size="sm" variant={tab === id ? "default" : "outline"} onClick={() => setTab(id)}>{text}</Button>
        ))}
      </div>
      {tab === "visits" ? <VisitsTab canWrite={canWrite} /> : null}
      {tab === "record" ? <RecordTab canWrite={canWrite} /> : null}
      {tab === "alerts" ? <AlertsPanel /> : null}
    </section>
  );
}

function AlertsPanel() {
  const alerts = useQuery({ queryKey: ["health-alerts"], queryFn: () => apiFetch<Alert[]>("/pupil-health/alerts") });
  return (
    <div className="space-y-3">
      <InlineError error={alerts.error} />
      {alerts.data?.length === 0 ? <p className="text-sm text-muted-foreground">No medical alerts to show.</p> : null}
      <ul className="space-y-3">
        {(alerts.data ?? []).map((row) => (
          <li key={row.studentId} className="rounded-xl border border-border p-3">
            <p className="font-medium">{row.name} <span className="text-sm font-normal text-muted-foreground">{row.className ?? ""} {row.admissionNumber ? `· ${row.admissionNumber}` : ""}</span></p>
            <ul className="mt-2 space-y-1 text-sm">
              {row.conditions.map((condition) => (
                <li key={condition.id}>
                  <Badge variant={SEVERITY_VARIANT[condition.severity]}>{label(condition.severity)}</Badge> <strong>{condition.name}</strong> <span className="text-muted-foreground">({label(condition.kind)})</span>
                  {condition.actionPlan ? <span className="block text-muted-foreground">What to do: {condition.actionPlan}</span> : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

function VisitsTab({ canWrite }: { canWrite: boolean }) {
  const [status, setStatus] = useState<"" | "OPEN" | "CLOSED">("");
  const visits = useQuery({ queryKey: ["health-visits", status], queryFn: () => apiFetch<Visit[]>(`/pupil-health/visits${status ? `?status=${status}` : ""}`) });
  return (
    <div className="space-y-4">
      <InlineError error={visits.error} />
      <FormField label="Show" htmlFor="visit-status">
        <FormSelect id="visit-status" className="max-w-xs" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
          <option value="">All visits</option><option value="OPEN">Open</option><option value="CLOSED">Closed</option>
        </FormSelect>
      </FormField>
      {canWrite ? <NewVisitForm /> : null}
      {visits.data?.length === 0 ? <p className="text-sm text-muted-foreground">No visits to show.</p> : null}
      <ul className="space-y-3">{(visits.data ?? []).map((visit) => <VisitCard key={visit.id} visit={visit} canWrite={canWrite} />)}</ul>
    </div>
  );
}

function NewVisitForm() {
  const command = useCommand(["health-visits", "health-overview"]);
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [form, setForm] = useState({ complaint: "", symptoms: "", temperatureC: "", pulseBpm: "", weightKg: "" });
  const ready = !!student && form.complaint.trim().length >= 3;
  return (
    <form
      className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || !student) return;
        command.mutate(async () => {
          await send("POST", "/pupil-health/visits", {
            studentId: student.id, complaint: form.complaint.trim(), symptoms: form.symptoms.trim() || undefined,
            temperatureC: optionalNumber(form.temperatureC), pulseBpm: optionalNumber(form.pulseBpm), weightKg: optionalNumber(form.weightKg),
          });
          setStudent(null);
          setForm({ complaint: "", symptoms: "", temperatureC: "", pulseBpm: "", weightKg: "" });
        });
      }}
    >
      <h3 className="font-medium sm:col-span-2">Open a sickbay visit</h3>
      <StudentSearchPicker id="visit-student" value={student} onChange={setStudent} />
      <div className="grid gap-3">
        <FormField label="Complaint" htmlFor="visit-complaint"><FormInput id="visit-complaint" maxLength={300} value={form.complaint} onChange={(event) => setForm({ ...form, complaint: event.target.value })} /></FormField>
        <FormField label="Symptoms (optional)" htmlFor="visit-symptoms"><FormTextarea id="visit-symptoms" rows={2} maxLength={1000} value={form.symptoms} onChange={(event) => setForm({ ...form, symptoms: event.target.value })} /></FormField>
      </div>
      <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
        <FormField label="Temperature (°C)" htmlFor="visit-temp"><FormInput id="visit-temp" type="number" step="0.1" min={30} max={45} value={form.temperatureC} onChange={(event) => setForm({ ...form, temperatureC: event.target.value })} /></FormField>
        <FormField label="Pulse (bpm)" htmlFor="visit-pulse"><FormInput id="visit-pulse" type="number" min={20} max={250} value={form.pulseBpm} onChange={(event) => setForm({ ...form, pulseBpm: event.target.value })} /></FormField>
        <FormField label="Weight (kg)" htmlFor="visit-weight"><FormInput id="visit-weight" type="number" step="0.1" min={1} max={300} value={form.weightKg} onChange={(event) => setForm({ ...form, weightKg: event.target.value })} /></FormField>
      </div>
      <div className="sm:col-span-2"><Button type="submit" disabled={!ready || command.isPending}>Open visit</Button></div>
    </form>
  );
}

function VisitCard({ visit, canWrite }: { visit: Visit; canWrite: boolean }) {
  const command = useCommand(["health-visits", "health-overview", "health-record"]);
  const open = visit.status === "OPEN";
  const [notes, setNotes] = useState({ assessment: visit.assessment ?? "", treatment: visit.treatment ?? "" });
  const [dose, setDose] = useState({ drugName: "", dose: "", route: "", overrideReason: "" });
  const [via, setVia] = useState<string>(GUARDIAN_CONTACT_METHODS[0]);
  const [outcome, setOutcome] = useState<string>(SICKBAY_OUTCOMES[0]);
  const [followUp, setFollowUp] = useState("");
  const fever = visit.temperatureC !== null && visit.temperatureC >= FEVER_C;
  const path = `/pupil-health/visits/${visit.id}`;

  return (
    <li className="space-y-3 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{visit.studentName} <span className="text-sm font-normal text-muted-foreground">{visit.className ?? ""} · {when(visit.visitedAt)}</span></p>
        <span className="flex gap-1">
          <Badge variant={open ? "warning" : "secondary"}>{visit.status.toLowerCase()}</Badge>
          {visit.outcome ? <Badge variant={visit.outcome === "EMERGENCY" ? "destructive" : "outline"}>{label(visit.outcome)}</Badge> : null}
        </span>
      </div>
      <p className="text-sm">{visit.complaint}{visit.symptoms ? ` — ${visit.symptoms}` : ""}</p>
      <p className="text-xs text-muted-foreground">
        {[visit.temperatureC !== null ? `${visit.temperatureC} °C` : null, visit.pulseBpm !== null ? `${visit.pulseBpm} bpm` : null, visit.weightKg !== null ? `${visit.weightKg} kg` : null].filter(Boolean).join(" · ") || "No vitals recorded"}
        {fever ? <Badge variant="destructive" className="ml-2">fever</Badge> : null}
      </p>
      {visit.assessment || visit.treatment ? <p className="text-sm text-muted-foreground">{visit.assessment ? `Assessment: ${visit.assessment}. ` : ""}{visit.treatment ? `Treatment: ${visit.treatment}.` : ""}</p> : null}
      {visit.medications.length ? (
        <ul className="list-disc pl-5 text-sm">
          {visit.medications.map((item) => (
            <li key={item.id}>{item.drugName} {item.dose}{item.route ? ` (${item.route})` : ""} at {when(item.givenAt)}{item.overrideReason ? <Badge variant="warning" className="ml-2">override: {item.overrideReason}</Badge> : null}</li>
          ))}
        </ul>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {visit.guardianNotifiedAt ? `Guardian told ${when(visit.guardianNotifiedAt)} (${label(visit.guardianNotifiedVia ?? "")}).` : "Guardian not yet told."}
        {visit.followUpOn ? ` Follow-up on ${visit.followUpOn.slice(0, 10)}.` : ""}
      </p>

      {canWrite && open ? (
        <div className="space-y-3 border-t border-border pt-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <FormField label="Assessment" htmlFor={`assess-${visit.id}`}><FormInput id={`assess-${visit.id}`} maxLength={1000} value={notes.assessment} onChange={(event) => setNotes({ ...notes, assessment: event.target.value })} /></FormField>
            <FormField label="Treatment" htmlFor={`treat-${visit.id}`}><FormInput id={`treat-${visit.id}`} maxLength={1000} value={notes.treatment} onChange={(event) => setNotes({ ...notes, treatment: event.target.value })} /></FormField>
          </div>
          <Button size="sm" variant="outline" disabled={command.isPending} onClick={() => command.mutate(() => send("PATCH", path, { assessment: notes.assessment.trim() || undefined, treatment: notes.treatment.trim() || undefined }))}>Save notes</Button>

          <div className="grid gap-2 sm:grid-cols-4">
            <FormField label="Medication" htmlFor={`drug-${visit.id}`}><FormInput id={`drug-${visit.id}`} maxLength={100} value={dose.drugName} onChange={(event) => setDose({ ...dose, drugName: event.target.value })} /></FormField>
            <FormField label="Dose" htmlFor={`dose-${visit.id}`}><FormInput id={`dose-${visit.id}`} maxLength={60} value={dose.dose} onChange={(event) => setDose({ ...dose, dose: event.target.value })} /></FormField>
            <FormField label="Route (optional)" htmlFor={`route-${visit.id}`}><FormInput id={`route-${visit.id}`} maxLength={40} value={dose.route} onChange={(event) => setDose({ ...dose, route: event.target.value })} /></FormField>
            <FormField label="Override reason" htmlFor={`override-${visit.id}`} hint="Only if the system warns about an allergy or consent."><FormInput id={`override-${visit.id}`} maxLength={500} value={dose.overrideReason} onChange={(event) => setDose({ ...dose, overrideReason: event.target.value })} /></FormField>
          </div>
          <Button size="sm" disabled={command.isPending || dose.drugName.trim().length < 2 || !dose.dose.trim() || (dose.overrideReason.trim().length > 0 && dose.overrideReason.trim().length < 10)}
            onClick={() => command.mutate(async () => { await send("POST", `${path}/medications`, { drugName: dose.drugName.trim(), dose: dose.dose.trim(), route: dose.route.trim() || undefined, overrideReason: dose.overrideReason.trim() || undefined }); setDose({ drugName: "", dose: "", route: "", overrideReason: "" }); })}>
            Record dose
          </Button>

          <div className="flex flex-wrap items-end gap-2">
            <FormField label="Guardian told by" htmlFor={`via-${visit.id}`}>
              <FormSelect id={`via-${visit.id}`} value={via} onChange={(event) => setVia(event.target.value)}>{GUARDIAN_CONTACT_METHODS.map((value) => <option key={value} value={value}>{label(value)}</option>)}</FormSelect>
            </FormField>
            <Button size="sm" variant="outline" disabled={command.isPending} onClick={() => command.mutate(() => send("POST", `${path}/notify-guardian`, { via }))}>Record guardian told</Button>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <FormField label="Outcome" htmlFor={`outcome-${visit.id}`}>
              <FormSelect id={`outcome-${visit.id}`} value={outcome} onChange={(event) => setOutcome(event.target.value)}>{SICKBAY_OUTCOMES.map((value) => <option key={value} value={value}>{label(value)}</option>)}</FormSelect>
            </FormField>
            <FormField label="Follow-up on (optional)" htmlFor={`follow-${visit.id}`}><FormInput id={`follow-${visit.id}`} type="date" value={followUp} onChange={(event) => setFollowUp(event.target.value)} /></FormField>
            <Button size="sm" disabled={command.isPending} onClick={() => command.mutate(() => send("POST", `${path}/close`, { outcome, followUpOn: followUp || undefined }))}>Close visit</Button>
          </div>
          <p className="text-xs text-muted-foreground">A closed visit becomes a permanent record and cannot be edited.</p>
        </div>
      ) : null}
    </li>
  );
}

function RecordTab({ canWrite }: { canWrite: boolean }) {
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const record = useQuery({ queryKey: ["health-record", student?.id], enabled: !!student, queryFn: () => apiFetch<RecordData>(`/pupil-health/students/${student!.id}`) });
  return (
    <div className="space-y-4">
      <StudentSearchPicker id="record-student" value={student} onChange={setStudent} />
      <InlineError error={record.error} />
      {record.data ? <RecordView key={record.data.student.id} data={record.data} canWrite={canWrite} /> : null}
    </div>
  );
}

function RecordView({ data, canWrite }: { data: RecordData; canWrite: boolean }) {
  const command = useCommand(["health-record", "health-alerts", "health-overview"]);
  const [profile, setProfile] = useState({
    bloodGroup: data.profile?.bloodGroup ?? "", physicianName: data.profile?.physicianName ?? "", physicianPhone: data.profile?.physicianPhone ?? "",
    consentFirstAid: data.profile?.consentFirstAid ?? false, consentReferral: data.profile?.consentReferral ?? false, notes: data.profile?.notes ?? "",
  });
  const [condition, setCondition] = useState({ kind: "ALLERGY", name: "", severity: "MODERATE", actionPlan: "", showToTeachers: false });
  const base = `/pupil-health/students/${data.student.id}`;
  return (
    <div className="space-y-5">
      <p className="font-medium">{data.student.name} <span className="text-sm font-normal text-muted-foreground">{data.student.className ?? ""} {data.student.admissionNumber ? `· ${data.student.admissionNumber}` : ""}</span></p>
      {!data.profile ? <p className="text-sm text-muted-foreground">No health profile yet. Without recorded first-aid consent, medication needs an override reason.</p> : null}

      <form
        className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-3"
        onSubmit={(event) => {
          event.preventDefault();
          command.mutate(() => send("PUT", `${base}/profile`, { bloodGroup: profile.bloodGroup || null, physicianName: profile.physicianName.trim() || null, physicianPhone: profile.physicianPhone.trim() || null, consentFirstAid: profile.consentFirstAid, consentReferral: profile.consentReferral, notes: profile.notes.trim() || null }));
        }}
      >
        <h3 className="font-medium sm:col-span-3">Health profile</h3>
        <FormField label="Blood group" htmlFor="hp-blood">
          <FormSelect id="hp-blood" disabled={!canWrite} value={profile.bloodGroup} onChange={(event) => setProfile({ ...profile, bloodGroup: event.target.value })}>
            <option value="">Unknown</option>{BLOOD_GROUPS.map((group) => <option key={group} value={group}>{group}</option>)}
          </FormSelect>
        </FormField>
        <FormField label="Doctor" htmlFor="hp-doc"><FormInput id="hp-doc" disabled={!canWrite} maxLength={100} value={profile.physicianName} onChange={(event) => setProfile({ ...profile, physicianName: event.target.value })} /></FormField>
        <FormField label="Doctor's phone" htmlFor="hp-phone"><FormInput id="hp-phone" disabled={!canWrite} maxLength={30} value={profile.physicianPhone} onChange={(event) => setProfile({ ...profile, physicianPhone: event.target.value })} /></FormField>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={!canWrite} checked={profile.consentFirstAid} onChange={(event) => setProfile({ ...profile, consentFirstAid: event.target.checked })} />Guardian consents to first aid</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={!canWrite} checked={profile.consentReferral} onChange={(event) => setProfile({ ...profile, consentReferral: event.target.checked })} />Guardian consents to referral for care</label>
        <div className="sm:col-span-3"><FormField label="Private notes" htmlFor="hp-notes"><FormTextarea id="hp-notes" disabled={!canWrite} rows={2} maxLength={2000} value={profile.notes} onChange={(event) => setProfile({ ...profile, notes: event.target.value })} /></FormField></div>
        {canWrite ? <div className="sm:col-span-3"><Button type="submit" disabled={command.isPending}>Save profile</Button></div> : null}
      </form>

      <div className="space-y-2">
        <h3 className="font-medium">Allergies and conditions</h3>
        {data.conditions.length === 0 ? <p className="text-sm text-muted-foreground">None recorded.</p> : null}
        <ul className="space-y-1 text-sm">
          {data.conditions.map((item) => (
            <li key={item.id} className={item.isActive ? "" : "text-muted-foreground line-through"}>
              <Badge variant={SEVERITY_VARIANT[item.severity]}>{label(item.severity)}</Badge> <strong>{item.name}</strong> ({label(item.kind)}){item.showToTeachers ? " · shown to teachers" : ""}{item.actionPlan ? ` — ${item.actionPlan}` : ""}
              {canWrite && item.isActive ? <Button size="sm" variant="ghost" disabled={command.isPending} onClick={() => command.mutate(() => send("PATCH", `/pupil-health/conditions/${item.id}`, { end: true }))}>End</Button> : null}
            </li>
          ))}
        </ul>
        {canWrite ? (
          <form
            className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (condition.name.trim().length < 2) return;
              command.mutate(async () => {
                await send("POST", `${base}/conditions`, { kind: condition.kind, name: condition.name.trim(), severity: condition.severity, actionPlan: condition.actionPlan.trim() || undefined, showToTeachers: condition.showToTeachers });
                setCondition({ kind: "ALLERGY", name: "", severity: "MODERATE", actionPlan: "", showToTeachers: false });
              });
            }}
          >
            <FormField label="Type" htmlFor="hc-kind">
              <FormSelect id="hc-kind" value={condition.kind} onChange={(event) => setCondition({ ...condition, kind: event.target.value })}>
                <option value="ALLERGY">Allergy</option><option value="CONDITION">Condition</option><option value="MEDICATION">Regular medication</option><option value="DIETARY">Dietary need</option>
              </FormSelect>
            </FormField>
            <FormField label="Name" htmlFor="hc-name"><FormInput id="hc-name" maxLength={100} value={condition.name} onChange={(event) => setCondition({ ...condition, name: event.target.value })} /></FormField>
            <FormField label="Severity" htmlFor="hc-sev">
              <FormSelect id="hc-sev" value={condition.severity} onChange={(event) => setCondition({ ...condition, severity: event.target.value })}>
                <option value="MILD">Mild</option><option value="MODERATE">Moderate</option><option value="SEVERE">Severe</option>
              </FormSelect>
            </FormField>
            <FormField label="What staff should do" htmlFor="hc-plan"><FormInput id="hc-plan" maxLength={500} value={condition.actionPlan} onChange={(event) => setCondition({ ...condition, actionPlan: event.target.value })} /></FormField>
            <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" checked={condition.showToTeachers} onChange={(event) => setCondition({ ...condition, showToTeachers: event.target.checked })} />Show to this pupil's teachers (with the plan)</label>
            <div><Button type="submit" disabled={command.isPending || condition.name.trim().length < 2}>Add</Button></div>
          </form>
        ) : null}
      </div>

      <div className="space-y-2">
        <h3 className="font-medium">Recent sickbay visits</h3>
        {data.visits.length === 0 ? <p className="text-sm text-muted-foreground">No visits yet.</p> : null}
        <ul className="space-y-1 text-sm">
          {data.visits.map((visit) => <li key={visit.id}>{when(visit.visitedAt)} — {visit.complaint} <Badge variant="outline">{visit.outcome ? label(visit.outcome) : "open"}</Badge></li>)}
        </ul>
      </div>
    </div>
  );
}
