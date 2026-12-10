import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { EXAM_KINDS, INVIGILATOR_ROLES, type ExamIssue } from "@schoolhub/shared";
import { FormField, FormInput, FormSelect, FormTextarea } from "@/components/forms/form-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-host";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InlineError } from "@/components/ui/inline-error";
import { toast } from "@/components/ui/toaster";
import { apiFetch } from "@/lib/api";
import { useSchoolRole } from "./school-role-switcher";

type Schedule = { id: string; name: string; kind: string; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; startDate: string; endDate: string; candidatesPerInvigilator: number; term: { name: string }; academicYear: { name: string }; _count: { sessions: number } };
type Session = {
  id: string; date: string; startTime: string; endTime: string; subjectName: string; paperName: string | null; venueName: string | null; venueCapacity: number | null;
  classes: { id: string; name: string }[]; candidates: number; requiredInvigilators: number; invigilators: { teacherId: string; name: string; role: string }[];
};
type Detail = Schedule & { issues: ExamIssue[]; canPublish: boolean; sessions: Session[] };
type Setup = {
  classrooms: { id: string; name: string; capacity: number | null }[]; classes: { id: string; name: string }[]; subjects: { id: string; name: string }[];
  teachers: { id: string; name: string }[]; classSubjects: { classId: string; subjectId: string }[];
};
type Years = { years: { id: string; name: string; isCurrent: boolean; terms: { id: string; name: string }[] }[] };
type Published = { id: string; schedule: string; date: string; startTime: string; endTime: string; subject: string; paperName: string | null; venue: string | null; instructions: string | null; classes: string[] };
type Duty = { sessionId: string; role: string; schedule: string; date: string; startTime: string; endTime: string; subject: string; paperName: string | null; venue: string | null; classes: string[] };

const STATUS_VARIANT = { DRAFT: "secondary", PUBLISHED: "success", ARCHIVED: "outline" } as const;
const label = (value: string) => value.toLowerCase().replace(/_/g, " ");
const dateLabel = (value: string) => new Date(`${value}T00:00:00`).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const today = () => new Date().toISOString().slice(0, 10);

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

export function ExamTimetableWorkspace() {
  const { activeRole } = useSchoolRole();
  if (activeRole === "student") return <PublishedTimetable />;
  if (activeRole === "teacher") return <TeacherView />;
  return <ManagerView />;
}

function PublishedTimetable() {
  const published = useQuery({ queryKey: ["exam-published"], queryFn: () => apiFetch<Published[]>("/exam-timetable/published") });
  const byDate = useMemo(() => {
    const map = new Map<string, Published[]>();
    for (const row of published.data ?? []) map.set(row.date, [...(map.get(row.date) ?? []), row]);
    return [...map.entries()];
  }, [published.data]);
  return (
    <div className="space-y-4">
      <InlineError error={published.error} />
      {published.data?.length === 0 ? <p className="text-sm text-muted-foreground">No exam timetable has been published yet.</p> : null}
      {byDate.map(([date, rows]) => (
        <section key={date} aria-label={dateLabel(date)} className="space-y-2">
          <h3 className={`font-medium ${date === today() ? "text-primary" : ""}`}>{dateLabel(date)}{date === today() ? " · today" : ""}</h3>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {rows.map((row) => (
              <li key={row.id} className="space-y-0.5 px-3 py-2 text-sm">
                <p><strong>{row.startTime}–{row.endTime}</strong> · {row.subject}{row.paperName ? ` (${row.paperName})` : ""}</p>
                <p className="text-muted-foreground">{row.classes.join(", ")}{row.venue ? ` · ${row.venue}` : ""} · {row.schedule}</p>
                {row.instructions ? <p className="text-xs text-muted-foreground">{row.instructions}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function TeacherView() {
  const [tab, setTab] = useState<"duties" | "timetable">("duties");
  const duties = useQuery({ queryKey: ["exam-duties"], queryFn: () => apiFetch<Duty[]>("/exam-timetable/my-duties") });
  return (
    <div className="space-y-4">
      <div className="flex gap-2" role="tablist" aria-label="Exam timetable sections">
        <Button role="tab" aria-selected={tab === "duties"} size="sm" variant={tab === "duties" ? "default" : "outline"} onClick={() => setTab("duties")}>My invigilation duties</Button>
        <Button role="tab" aria-selected={tab === "timetable"} size="sm" variant={tab === "timetable" ? "default" : "outline"} onClick={() => setTab("timetable")}>Full timetable</Button>
      </div>
      {tab === "timetable" ? <PublishedTimetable /> : (
        <div className="space-y-2">
          <InlineError error={duties.error} />
          {duties.data?.length === 0 ? <p className="text-sm text-muted-foreground">You have no upcoming invigilation duties.</p> : null}
          <ul className="divide-y divide-border rounded-xl border border-border">
            {(duties.data ?? []).map((row) => (
              <li key={row.sessionId} className="px-3 py-2 text-sm">
                <p><strong>{dateLabel(row.date)}, {row.startTime}–{row.endTime}</strong> <Badge variant={row.role === "CHIEF" ? "info" : "secondary"}>{label(row.role)}</Badge></p>
                <p className="text-muted-foreground">{row.subject}{row.paperName ? ` (${row.paperName})` : ""} · {row.classes.join(", ")} · {row.venue ?? "venue to be confirmed"}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function ManagerView() {
  const [selectedId, setSelectedId] = useState("");
  const [creating, setCreating] = useState(false);
  const schedules = useQuery({ queryKey: ["exam-schedules"], queryFn: () => apiFetch<Schedule[]>("/exam-timetable/schedules") });
  return (
    <div className="space-y-4">
      <InlineError error={schedules.error} />
      <div className="flex flex-wrap items-end gap-3">
        <FormField label="Exam schedule" htmlFor="exam-schedule">
          <FormSelect id="exam-schedule" className="min-w-64" value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
            <option value="">Choose a schedule</option>
            {(schedules.data ?? []).map((row) => <option key={row.id} value={row.id}>{row.name} · {row.term.name} · {label(row.status)}</option>)}
          </FormSelect>
        </FormField>
        <Button variant="outline" onClick={() => setCreating((open) => !open)}>{creating ? "Close" : "New schedule"}</Button>
      </div>
      {creating ? <NewScheduleForm onCreated={(id) => { setSelectedId(id); setCreating(false); }} /> : null}
      {selectedId ? <ScheduleDetail key={selectedId} id={selectedId} onGone={() => setSelectedId("")} /> : <p className="text-sm text-muted-foreground">Choose a schedule to build its timetable, or create one.</p>}
    </div>
  );
}

function NewScheduleForm({ onCreated }: { onCreated: (id: string) => void }) {
  const years = useQuery({ queryKey: ["academic-rollover-options"], queryFn: () => apiFetch<Years>("/academics/rollovers/options") });
  const command = useCommand(["exam-schedules"]);
  const [form, setForm] = useState({ academicYearId: "", termId: "", name: "", kind: "END_OF_TERM", startDate: "", endDate: "", per: "30" });
  const terms = years.data?.years.find((year) => year.id === form.academicYearId)?.terms ?? [];
  const per = Number(form.per);
  const ready = !!form.termId && form.name.trim().length >= 3 && !!form.startDate && !!form.endDate && form.endDate >= form.startDate && Number.isInteger(per) && per >= 1;
  return (
    <form
      className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        command.mutate(async () => {
          const created = (await send("POST", "/exam-timetable/schedules", { academicYearId: form.academicYearId, termId: form.termId, name: form.name.trim(), kind: form.kind, startDate: form.startDate, endDate: form.endDate, candidatesPerInvigilator: per })) as { id: string };
          onCreated(created.id);
        });
      }}
    >
      <InlineError error={years.error} className="sm:col-span-3" />
      <FormField label="Academic year" htmlFor="ns-year">
        <FormSelect id="ns-year" value={form.academicYearId} onChange={(event) => setForm({ ...form, academicYearId: event.target.value, termId: "" })}>
          <option value="">Choose a year</option>{years.data?.years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
        </FormSelect>
      </FormField>
      <FormField label="Term" htmlFor="ns-term">
        <FormSelect id="ns-term" value={form.termId} onChange={(event) => setForm({ ...form, termId: event.target.value })}>
          <option value="">Choose a term</option>{terms.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}
        </FormSelect>
      </FormField>
      <FormField label="Name" htmlFor="ns-name"><FormInput id="ns-name" maxLength={100} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></FormField>
      <FormField label="Kind" htmlFor="ns-kind">
        <FormSelect id="ns-kind" value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>{EXAM_KINDS.map((kind) => <option key={kind} value={kind}>{label(kind)}</option>)}</FormSelect>
      </FormField>
      <FormField label="First day" htmlFor="ns-start"><FormInput id="ns-start" type="date" value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value })} /></FormField>
      <FormField label="Last day" htmlFor="ns-end" error={form.startDate && form.endDate && form.endDate < form.startDate ? "Cannot be before the first day." : undefined}><FormInput id="ns-end" type="date" value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })} /></FormField>
      <FormField label="Candidates per invigilator" htmlFor="ns-per"><FormInput id="ns-per" type="number" min={1} max={500} value={form.per} onChange={(event) => setForm({ ...form, per: event.target.value })} /></FormField>
      <div className="sm:col-span-3"><Button type="submit" disabled={!ready || command.isPending}>Create schedule</Button></div>
    </form>
  );
}

function ScheduleDetail({ id, onGone }: { id: string; onGone: () => void }) {
  const detail = useQuery({ queryKey: ["exam-schedule", id], queryFn: () => apiFetch<Detail>(`/exam-timetable/schedules/${id}`) });
  const setup = useQuery({ queryKey: ["exam-options"], queryFn: () => apiFetch<Setup>("/exam-timetable/options"), staleTime: 60_000 });
  const command = useCommand(["exam-schedule", "exam-schedules", "exam-published"]);
  const data = detail.data;
  const draft = data?.status === "DRAFT";
  const byDate = useMemo(() => {
    const map = new Map<string, Session[]>();
    for (const row of data?.sessions ?? []) map.set(row.date, [...(map.get(row.date) ?? []), row]);
    return [...map.entries()];
  }, [data]);
  const act = (path: string, method = "POST") => command.mutate(() => send(method, `/exam-timetable/schedules/${id}${path}`));
  if (detail.error) return <InlineError error={detail.error} />;
  const lookupError = setup.error;
  if (!data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const blocking = data.issues.filter((issue) => issue.severity === "BLOCKING");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{data.name} <Badge variant={STATUS_VARIANT[data.status]}>{label(data.status)}</Badge></h2>
          <p className="text-sm text-muted-foreground">{data.academicYear.name} · {data.term.name} · {dateLabel(data.startDate.slice(0, 10))} to {dateLabel(data.endDate.slice(0, 10))} · one invigilator per {data.candidatesPerInvigilator} candidates</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {draft ? <Button disabled={!data.canPublish || command.isPending} onClick={() => act("/publish")}>Publish</Button> : null}
          {data.status === "PUBLISHED" ? <Button variant="outline" disabled={command.isPending} onClick={() => act("/unpublish")}>Unpublish</Button> : null}
          {data.status !== "ARCHIVED" ? <Button variant="outline" disabled={command.isPending} onClick={() => act("/archive")}>Archive</Button> : null}
          {draft ? (
            <Button variant="ghost" disabled={command.isPending} onClick={() => void confirmAction({ title: `Delete ${data.name}?`, description: "All its papers and invigilator assignments are removed.", confirmLabel: "Delete" }).then((ok) => { if (ok) { command.mutate(() => send("DELETE", `/exam-timetable/schedules/${id}`)); onGone(); } })}>Delete</Button>
          ) : null}
        </div>
      </div>

      {data.issues.length ? (
        <section aria-label="Timetable checks" className="space-y-1 rounded-xl border border-border p-3">
          <h3 className="text-sm font-medium">{blocking.length ? `${blocking.length} issue(s) must be fixed before publishing` : "No blocking issues"}{data.issues.length > blocking.length ? ` · ${data.issues.length - blocking.length} warning(s)` : ""}</h3>
          <ul className="space-y-1 text-sm">
            {data.issues.map((issue, index) => (
              <li key={`${issue.kind}-${index}`}><Badge variant={issue.severity === "BLOCKING" ? "destructive" : "warning"}>{label(issue.kind)}</Badge> {issue.detail}</li>
            ))}
          </ul>
        </section>
      ) : data.sessions.length ? <p className="text-sm text-muted-foreground">All checks pass.</p> : null}

      {byDate.map(([date, rows]) => (
        <section key={date} aria-label={dateLabel(date)} className="space-y-2">
          <h3 className="font-medium">{dateLabel(date)}</h3>
          <div className="overflow-auto">
            <Table dense scroll={false} className="w-full text-left text-sm">
              <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Paper</TableHead><TableHead>Classes</TableHead><TableHead>Venue</TableHead><TableHead>Candidates</TableHead><TableHead>Invigilators</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <SessionRow key={row.id} row={row} editableRoster={data.status !== "ARCHIVED"} draft={draft} teachers={setup.data?.teachers ?? []} command={command} />
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      ))}
      {data.sessions.length === 0 ? <p className="text-sm text-muted-foreground">No papers yet.</p> : null}
      <InlineError error={lookupError} />
      {draft && setup.data ? <NewPaperForm scheduleId={id} schedule={data} setup={setup.data} /> : null}
      {draft ? <p className="text-xs text-muted-foreground">To change a paper, remove it and add it again. Once published, papers are fixed but invigilators can still be changed.</p> : null}
    </div>
  );
}

function SessionRow({ row, draft, editableRoster, teachers, command }: { row: Session; draft: boolean; editableRoster: boolean; teachers: { id: string; name: string }[]; command: ReturnType<typeof useCommand> }) {
  const [editing, setEditing] = useState(false);
  const [roster, setRoster] = useState(row.invigilators.map((item) => ({ teacherId: item.teacherId, role: item.role })));
  const [pick, setPick] = useState({ teacherId: "", role: "INVIGILATOR" });
  const short = row.invigilators.length < row.requiredInvigilators;
  const nameOf = (teacherId: string) => teachers.find((teacher) => teacher.id === teacherId)?.name ?? row.invigilators.find((item) => item.teacherId === teacherId)?.name ?? teacherId;
  return (
    <>
      <TableRow>
        <TableCell>{row.startTime}–{row.endTime}</TableCell>
        <TableCell>{row.subjectName}{row.paperName ? <span className="block text-xs text-muted-foreground">{row.paperName}</span> : null}</TableCell>
        <TableCell>{row.classes.map((item) => item.name).join(", ")}</TableCell>
        <TableCell>{row.venueName ?? <Badge variant="destructive">none</Badge>}{row.venueCapacity !== null ? <span className="block text-xs text-muted-foreground">seats {row.venueCapacity}</span> : null}</TableCell>
        <TableCell>{row.candidates}</TableCell>
        <TableCell>
          {row.invigilators.length ? row.invigilators.map((item) => `${item.name} (${label(item.role)})`).join(", ") : "—"}
          <span className={`block text-xs ${short ? "text-destructive" : "text-muted-foreground"}`}>needs {row.requiredInvigilators}, has {row.invigilators.length}</span>
        </TableCell>
        <TableCell className="space-x-1">
          {editableRoster ? <Button size="sm" variant="outline" onClick={() => setEditing((open) => !open)}>{editing ? "Close" : "Invigilators"}</Button> : null}
          {draft ? <Button size="sm" variant="ghost" disabled={command.isPending} onClick={() => command.mutate(() => send("DELETE", `/exam-timetable/sessions/${row.id}`))}>Remove</Button> : null}
        </TableCell>
      </TableRow>
      {editing ? (
        <TableRow>
          <TableCell colSpan={7}>
            <div className="space-y-2">
              <ul className="space-y-1 text-sm">
                {roster.map((item) => (
                  <li key={item.teacherId}>{nameOf(item.teacherId)} · {label(item.role)} <Button size="sm" variant="ghost" onClick={() => setRoster(roster.filter((entry) => entry.teacherId !== item.teacherId))}>Remove</Button></li>
                ))}
              </ul>
              <div className="flex flex-wrap items-end gap-2">
                <FormField label="Teacher" htmlFor={`pick-${row.id}`}>
                  <FormSelect id={`pick-${row.id}`} value={pick.teacherId} onChange={(event) => setPick({ ...pick, teacherId: event.target.value })}>
                    <option value="">Choose a teacher</option>{teachers.filter((teacher) => !roster.some((entry) => entry.teacherId === teacher.id)).map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
                  </FormSelect>
                </FormField>
                <FormField label="Role" htmlFor={`role-${row.id}`}>
                  <FormSelect id={`role-${row.id}`} value={pick.role} onChange={(event) => setPick({ ...pick, role: event.target.value })}>{INVIGILATOR_ROLES.map((role) => <option key={role} value={role}>{label(role)}</option>)}</FormSelect>
                </FormField>
                <Button size="sm" variant="outline" disabled={!pick.teacherId || (pick.role === "CHIEF" && roster.some((entry) => entry.role === "CHIEF"))} onClick={() => { setRoster([...roster, pick]); setPick({ teacherId: "", role: "INVIGILATOR" }); }}>Add</Button>
                <Button size="sm" disabled={command.isPending} onClick={() => command.mutate(() => send("PUT", `/exam-timetable/sessions/${row.id}/invigilators`, { invigilators: roster }))}>Save invigilators</Button>
              </div>
              <p className="text-xs text-muted-foreground">A teacher cannot be given two papers that overlap in time; the system refuses it.</p>
            </div>
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}

function NewPaperForm({ scheduleId, schedule, setup }: { scheduleId: string; schedule: Detail; setup: Setup }) {
  const command = useCommand(["exam-schedule", "exam-schedules"]);
  const [form, setForm] = useState({ date: schedule.startDate.slice(0, 10), startTime: "09:00", endTime: "11:00", subjectId: "", venueId: "", paperName: "", instructions: "" });
  const [classIds, setClassIds] = useState<string[]>([]);
  const offered = form.subjectId ? setup.classes.filter((row) => setup.classSubjects.some((item) => item.subjectId === form.subjectId && item.classId === row.id)) : [];
  const ready = !!form.subjectId && classIds.length > 0 && !!form.date && form.endTime > form.startTime;
  return (
    <form
      className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        command.mutate(async () => {
          await send("POST", `/exam-timetable/schedules/${scheduleId}/sessions`, { date: form.date, startTime: form.startTime, endTime: form.endTime, subjectId: form.subjectId, classIds, venueId: form.venueId || null, paperName: form.paperName.trim() || undefined, instructions: form.instructions.trim() || undefined });
          setClassIds([]);
        });
      }}
    >
      <h3 className="font-medium sm:col-span-3">Add a paper</h3>
      <FormField label="Date" htmlFor="np-date"><FormInput id="np-date" type="date" min={schedule.startDate.slice(0, 10)} max={schedule.endDate.slice(0, 10)} value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></FormField>
      <FormField label="Starts" htmlFor="np-start"><FormInput id="np-start" type="time" value={form.startTime} onChange={(event) => setForm({ ...form, startTime: event.target.value })} /></FormField>
      <FormField label="Ends" htmlFor="np-end" error={form.endTime <= form.startTime ? "Must be after the start." : undefined}><FormInput id="np-end" type="time" value={form.endTime} onChange={(event) => setForm({ ...form, endTime: event.target.value })} /></FormField>
      <FormField label="Subject" htmlFor="np-subject">
        <FormSelect id="np-subject" value={form.subjectId} onChange={(event) => { setForm({ ...form, subjectId: event.target.value }); setClassIds([]); }}>
          <option value="">Choose a subject</option>{setup.subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
        </FormSelect>
      </FormField>
      <FormField label="Venue" htmlFor="np-venue">
        <FormSelect id="np-venue" value={form.venueId} onChange={(event) => setForm({ ...form, venueId: event.target.value })}>
          <option value="">No venue yet (blocks publishing)</option>{setup.classrooms.map((room) => <option key={room.id} value={room.id}>{room.name}{room.capacity !== null ? ` (seats ${room.capacity})` : " (capacity unknown)"}</option>)}
        </FormSelect>
      </FormField>
      <FormField label="Paper name (optional)" htmlFor="np-name"><FormInput id="np-name" maxLength={100} value={form.paperName} onChange={(event) => setForm({ ...form, paperName: event.target.value })} /></FormField>
      <fieldset className="sm:col-span-3">
        <legend className="mb-1 text-sm font-medium">Classes sitting this paper</legend>
        {!form.subjectId ? <p className="text-sm text-muted-foreground">Choose a subject first: only classes that take it are offered.</p> : null}
        <div className="flex flex-wrap gap-3">
          {offered.map((row) => (
            <label key={row.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={classIds.includes(row.id)} onChange={(event) => setClassIds(event.target.checked ? [...classIds, row.id] : classIds.filter((value) => value !== row.id))} />{row.name}</label>
          ))}
        </div>
      </fieldset>
      <div className="sm:col-span-3"><FormField label="Instructions for candidates (optional)" htmlFor="np-instr"><FormTextarea id="np-instr" rows={2} maxLength={1000} value={form.instructions} onChange={(event) => setForm({ ...form, instructions: event.target.value })} /></FormField></div>
      <div className="sm:col-span-3"><Button type="submit" disabled={!ready || command.isPending}>Add paper</Button></div>
    </form>
  );
}
