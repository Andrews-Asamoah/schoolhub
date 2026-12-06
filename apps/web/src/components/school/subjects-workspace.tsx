import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, CircleAlert, MoreVertical, Pencil, Plus, Power, Trash2, Users } from "lucide-react";
import { useMemo, useState } from "react";
import {
  saveSubjectSchema,
  type SaveSubjectInput,
  type SetSubjectClassesInput,
  type SetSubjectTeachingTeamInput,
} from "@schoolhub/shared";
import { FormModal } from "@/components/ui/form-modal";
import { BulkImportButton } from "@/components/bulk-import/bulk-import-button";
import { FormField, FormInput, FormTextarea } from "@/components/forms/form-controls";
import { AcademicStructureBulkImport } from "@/components/school/academic-structure-bulk-import";
import { useSchoolRole } from "@/components/school/school-role-switcher";
import {
  WorkspaceDataTable,
  type WorkspaceColumn,
} from "@/components/school/workspace-ui";
import { apiFetch } from "@/lib/api";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { confirmAction } from "@/components/ui/confirm-host";
import { DropdownMenu, DropdownMenuItem } from "@/components/ui/data-table";
import { QueryError } from "@/components/ui/query-error";

interface SubjectRow {
  id: string;
  name: string;
  code: string;
  description: string | null;
  periodsPerWeek: number;
  isActive: boolean;
  classes: {
    classId: string;
    className: string;
    isCompulsory: boolean;
    teacherId: string | null;
    teacherName: string | null;
  }[];
  teachers: { id: string; name: string }[];
  strands: {
    id: string;
    name: string;
    code: string | null;
    description: string | null;
    sortOrder: number;
    teacherId: string | null;
    teacherName: string | null;
    contributionPercent: number | string;
    isActive: boolean;
    assignments: { classId: string; className: string; teacherId: string; teacherName: string }[];
  }[];
}
interface ClassOption { id: string; name: string; level: string; department: { id: string; name: string; code: string } | null }
interface TeacherOption { id: string; firstName: string; lastName: string; isActive: boolean }

type Panel =
  | { type: "form"; subject?: SubjectRow }
  | { type: "assignments"; subject: SubjectRow }
  | null;

const linkButton =
  "inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const primary =
  "inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60";
const outline =
  "inline-flex h-9 items-center gap-2 rounded-lg border border-border px-4 text-xs font-semibold text-foreground/80 hover:bg-muted/50";

export function SubjectsWorkspace() {
  const queryClient = useQueryClient();
  const { activeRole } = useSchoolRole();
  const canManage = ["owner", "admin", "headteacher"].includes(activeRole ?? "");
  // The server only lets owners and administrators create subjects in bulk.
  const canBulkImport = ["owner", "admin"].includes(activeRole ?? "");
  const [showImport, setShowImport] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);

  const subjectsQuery = useQuery({
    queryKey: ["subjects", "manage"],
    queryFn: () => apiFetch<SubjectRow[]>("/subjects?includeInactive=true"),
  });
  const classesQuery = useQuery({
    queryKey: ["academics", "classes"],
    queryFn: () => apiFetch<ClassOption[]>("/academics/classes"),
    enabled: canManage && panel?.type === "assignments",
  });
  const teachersQuery = useQuery({
    queryKey: ["academics", "teachers"],
    queryFn: () => apiFetch<TeacherOption[]>("/academics/teachers"),
    enabled: canManage && panel?.type === "assignments",
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["subjects"] }),
      queryClient.invalidateQueries({ queryKey: ["academics", "subjects"] }),
      queryClient.invalidateQueries({ queryKey: ["timetable"] }),
    ]);
  };

  const saveMutation = useMutation({
    meta: { silent: true },
    mutationFn: ({ id, input }: { id?: string; input: SaveSubjectInput }) =>
      apiFetch(id ? `/subjects/${id}` : "/subjects", {
        method: id ? "PATCH" : "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      setPanel(null);
      await refresh();
    },
  });
  const statusMutation = useMutation({
    meta: { silent: true },
    mutationFn: (subject: SubjectRow) =>
      apiFetch(`/subjects/${subject.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: subject.name,
          code: subject.code,
          description: subject.description ?? undefined,
          periodsPerWeek: subject.periodsPerWeek,
          isActive: !subject.isActive,
        } satisfies SaveSubjectInput),
      }),
    onSuccess: refresh,
  });
  const deleteMutation = useMutation({
    meta: { silent: true },
    mutationFn: (subject: SubjectRow) => apiFetch(`/subjects/${subject.id}`, { method: "DELETE" }),
    onSuccess: refresh,
  });
  const assignmentsMutation = useMutation({
    meta: { silent: true },
    mutationFn: async ({ id, classes, team }: { id: string; classes: SetSubjectClassesInput; team: SetSubjectTeachingTeamInput }) => {
      const retainedTeacherIds = [
        ...team.teacherIds,
        ...classes.assignments.flatMap((row) => row.teacherId ? [row.teacherId] : []),
        ...subjectTeacherIds(id),
      ];
      await apiFetch(`/subjects/${id}/teachers`, {
        method: "PUT",
        body: JSON.stringify({ teacherIds: [...new Set(retainedTeacherIds)] }),
      });
      await apiFetch(`/subjects/${id}/classes`, { method: "PUT", body: JSON.stringify(classes) });
      return apiFetch(`/subjects/${id}/teaching-team`, { method: "PUT", body: JSON.stringify(team) });
    },
    onSuccess: async () => {
      setPanel(null);
      await refresh();
    },
  });

  function subjectTeacherIds(subjectId: string) {
    const subject = subjectsQuery.data?.find((row) => row.id === subjectId);
    return [
      ...(subject?.teachers.map((teacher) => teacher.id) ?? []),
      ...(subject?.classes.flatMap((row) => row.teacherId ? [row.teacherId] : []) ?? []),
      ...(subject?.strands.flatMap((strand) => [strand.teacherId, ...strand.assignments.map((row) => row.teacherId)].filter((value): value is string => Boolean(value))) ?? []),
    ];
  }

  // Opening a panel starts clean: a failure from an earlier attempt must not greet the next one.
  function openPanel(next: Panel) {
    saveMutation.reset();
    assignmentsMutation.reset();
    setPanel(next);
  }

  const subjects = useMemo(() => {
    return (subjectsQuery.data ?? []).filter((subject) => showInactive || subject.isActive);
  }, [subjectsQuery.data, showInactive]);

  if (subjectsQuery.isPending) return <Notice>Loading subjects…</Notice>;
  if (subjectsQuery.error) return <Notice tone="error">{subjectsQuery.error.message}</Notice>;

  const actionError =
    statusMutation.error ?? deleteMutation.error;

  const columns: WorkspaceColumn<SubjectRow>[] = [
    {
      id: "subject",
      header: "Subject",
      cell: (subject) => (
        <span>
          <span className="block font-semibold text-foreground">{subject.name}</span>
          <span className="text-[11px] text-muted-foreground">{subject.code}</span>
        </span>
      ),
    },
    { id: "periods", header: "Periods / week", cell: (subject) => subject.periodsPerWeek, value: (subject) => subject.periodsPerWeek },
    {
      id: "classes",
      header: "Classes",
      cell: (subject) =>
        subject.classes.length ? (
          <span className="flex max-w-[260px] flex-wrap gap-1">
            {subject.classes.map((row) => (
              <span
                key={row.classId}
                title={row.teacherName ? `Taught by ${row.teacherName}` : "No teacher assigned"}
                className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary"
              >
                {row.className}
              </span>
            ))}
          </span>
        ) : (
          <span className="text-muted-foreground/70">Not assigned</span>
        ),
    },
    {
      id: "teachers",
      header: "Qualified teachers",
      cell: (subject) =>
        subject.teachers.length ? subject.teachers.map((teacher) => teacher.name).join(", ") : "—",
    },
    {
      id: "status",
      header: "Status",
      cell: (subject) => (
        <span
          className={
            subject.isActive
              ? "rounded-full bg-success/10 px-2 py-1 text-[10px] font-semibold text-success"
              : "rounded-full bg-muted px-2 py-1 text-[10px] font-semibold text-muted-foreground"
          }
        >
          {subject.isActive ? "Active" : "Inactive"}
        </span>
      ),
    },
    ...(canManage
      ? [
          {
            id: "actions",
            header: "Actions",
            className: "text-right",
            cell: (subject: SubjectRow) => (
              <div className="inline-flex items-center justify-end gap-1.5">
                <button type="button" className={linkButton} onClick={() => openPanel({ type: "assignments", subject })}>
                  <Users className="size-3.5" />Assignments
                </button>
                <DropdownMenu
                  label={`More actions for ${subject.name}`}
                  icon={<MoreVertical className="size-4" />}
                  iconOnly
                  triggerClassName="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <DropdownMenuItem icon={<Pencil className="size-3.5" />} onClick={() => openPanel({ type: "form", subject })}>
                    Edit subject
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    icon={<Power className="size-3.5" />}
                    disabled={statusMutation.isPending}
                    onClick={() => statusMutation.mutate(subject)}
                  >
                    {subject.isActive ? "Deactivate" : "Activate"}
                  </DropdownMenuItem>
                  <div className="my-1 border-t border-border" />
                  <DropdownMenuItem
                    icon={<Trash2 className="size-3.5" />}
                    danger
                    disabled={deleteMutation.isPending}
                    onClick={() => {
                      void confirmAction({ title: "Delete subject?", description: `Delete ${subject.name}? This cannot be undone.`, confirmLabel: "Delete", danger: true })
                        .then((ok) => { if (ok) deleteMutation.mutate(subject); });
                    }}
                  >
                    Delete subject
                  </DropdownMenuItem>
                </DropdownMenu>
              </div>
            ),
          } satisfies WorkspaceColumn<SubjectRow>,
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <QueryError query={teachersQuery} what="Teachers" />
      <QueryError query={classesQuery} what="Classes" />
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="size-4 accent-primary" />
            Show inactive
          </label>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {canBulkImport && <BulkImportButton onClick={() => setShowImport(true)} />}
            <button type="button" className={primary} onClick={() => openPanel({ type: "form" })}>
              <Plus className="size-4" /> Add subject
            </button>
          </div>
        )}
      </section>

      {canBulkImport && showImport && (
        <AcademicStructureBulkImport
          kind="subjects"
          onClose={() => setShowImport(false)}
          onComplete={() => void refresh()}
        />
      )}

      {actionError && <Notice tone="error">{actionError.message}</Notice>}

      {canManage && panel?.type === "form" && (
        <SubjectForm
          subject={panel.subject}
          pending={saveMutation.isPending}
          error={saveMutation.error?.message}
          onCancel={() => setPanel(null)}
          onSave={(input) => saveMutation.mutate({ id: panel.subject?.id, input })}
        />
      )}
      {canManage && panel?.type === "assignments" && (
        <AssignmentsPanel
          key={panel.subject.id}
          subject={panel.subject}
          classes={classesQuery.data ?? []}
          teachers={(teachersQuery.data ?? []).filter((teacher) => teacher.isActive)}
          loading={classesQuery.isPending || teachersQuery.isPending}
          pending={assignmentsMutation.isPending}
          error={assignmentsMutation.error?.message}
          onCancel={() => setPanel(null)}
          onSave={(classes, team) => assignmentsMutation.mutate({ id: panel.subject.id, classes, team })}
        />
      )}

      <WorkspaceDataTable
        rows={subjects}
        columns={columns}
        getRowId={(subject) => subject.id}
        exportTitle="Subjects"
        emptyTitle="No subjects in the catalogue"
        emptyDescription={
          canManage
            ? "Add subjects, then assign them to classes and teachers."
            : "Subjects added by your school will appear here."
        }
      />
    </div>
  );
}
function Notice({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "error" }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "flex items-start gap-2 rounded-xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-xs text-destructive"
          : "rounded-xl border border-border bg-card px-4 py-6 text-center text-xs text-muted-foreground"
      }
    >
      {tone === "error" && <CircleAlert className="mt-0.5 size-4 shrink-0" />}
      {children}
    </p>
  );
}

function SubjectForm({
  subject,
  pending,
  error,
  onSave,
  onCancel,
}: {
  subject?: SubjectRow;
  pending: boolean;
  error?: string;
  onSave: (input: SaveSubjectInput) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(subject?.name ?? "");
  const [code, setCode] = useState(subject?.code ?? "");
  const [description, setDescription] = useState(subject?.description ?? "");
  const [periods, setPeriods] = useState(String(subject?.periodsPerWeek ?? 4));
  const [problem, setProblem] = useState<string | null>(null);

  function submit() {
    const parsed = saveSubjectSchema.safeParse({
      name,
      code,
      description: description || undefined,
      periodsPerWeek: Number(periods),
      isActive: subject?.isActive,
    });
    if (!parsed.success) {
      setProblem(parsed.error.issues[0]?.message ?? "Check the subject details.");
      return;
    }
    setProblem(null);
    onSave(parsed.data);
  }

  return (
    <FormModal
      title={subject ? `Edit ${subject.name}` : "Add subject"}
      onClose={onCancel}
      onSubmit={submit}
      submitLabel={subject ? "Save changes" : "Add subject"}
      submitting={pending}
      error={problem ?? error}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Subject name" htmlFor="subject-name">
          <FormInput id="subject-name" data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Mathematics" />
        </FormField>
        <FormField label="Code" htmlFor="subject-code" hint="Letters and numbers, e.g. MATH">
          <FormInput id="subject-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="MATH" />
        </FormField>
        <FormField label="Periods per week" htmlFor="subject-periods">
          <FormInput id="subject-periods" type="number" min={1} max={20} value={periods} onChange={(e) => setPeriods(e.target.value)} />
        </FormField>
      </div>
      <FormField label="Description (optional)" htmlFor="subject-description">
        <FormTextarea id="subject-description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </FormField>
    </FormModal>
  );
}

interface StrandDraft {
  key: string;
  id?: string;
  name: string;
  code: string;
  description: string;
  teacherId: string;
  contributionPercent: string;
  isActive: boolean;
  assignments: Record<string, string>;
}

function AssignmentsPanel({
  subject,
  classes,
  teachers,
  loading,
  pending,
  error,
  onSave,
  onCancel,
}: {
  subject: SubjectRow;
  classes: ClassOption[];
  teachers: TeacherOption[];
  loading: boolean;
  pending: boolean;
  error?: string;
  onSave: (classes: SetSubjectClassesInput, team: SetSubjectTeachingTeamInput) => void;
  onCancel: () => void;
}) {
  const [strands, setStrands] = useState<StrandDraft[]>(() => subject.strands.map((strand) => ({
    key: strand.id,
    id: strand.id,
    name: strand.name,
    code: strand.code ?? "",
    description: strand.description ?? "",
    teacherId: strand.teacherId ?? "",
    contributionPercent: String(strand.contributionPercent ?? 0),
    isActive: strand.isActive,
    assignments: Object.fromEntries(strand.assignments.map((assignment) => [assignment.classId, assignment.teacherId])),
  })));
  const [selectedTeacherIds, setSelectedTeacherIds] = useState(() => new Set([
    ...subject.teachers.map((teacher) => teacher.id),
    ...subject.strands.flatMap((strand) => [strand.teacherId, ...strand.assignments.map((row) => row.teacherId)].filter((id): id is string => Boolean(id))),
  ]));
  const [problem, setProblem] = useState<string | null>(null);
  const [selectedClasses, setSelectedClasses] = useState(() => new Map(subject.classes.map((row) => [row.classId, {
    teacherId: row.teacherId ?? "", isCompulsory: row.isCompulsory,
  }])));
  const [expandedDepartments, setExpandedDepartments] = useState<Set<string>>(() => new Set());
  const assignedIds = selectedTeacherIds;
  const subjectTeachers = teachers.filter((teacher) => assignedIds.has(teacher.id));
  const departmentGroups = useMemo(() => {
    const groups = new Map<string, { id: string; name: string; code: string | null; classes: ClassOption[] }>();
    for (const schoolClass of classes) {
      const id = schoolClass.department?.id ?? "__unassigned__";
      const group = groups.get(id) ?? {
        id,
        name: schoolClass.department?.name ?? "Unassigned department",
        code: schoolClass.department?.code ?? null,
        classes: [],
      };
      group.classes.push(schoolClass);
      groups.set(id, group);
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [classes]);
  const hasTeachingAreas = strands.some((strand) => strand.isActive);

  function update(key: string, change: Partial<StrandDraft>) {
    setStrands((current) => current.map((strand) => strand.key === key ? { ...strand, ...change } : strand));
  }

  function submit() {
    const active = strands.filter((strand) => strand.isActive);
    if (!active.length && strands.length) {
      setProblem("Keep at least one teaching area active, or deactivate the subject itself.");
      return;
    }
    for (const strand of active) {
      if (strand.name.trim().length < 2) {
        setProblem("Every active teaching area needs a name.");
        return;
      }
      if (subject.classes.length && !strand.teacherId) {
        setProblem(`Choose one teacher responsible for ${strand.name} across all classes that take ${subject.code}.`);
        return;
      }
      if (strand.teacherId && !selectedTeacherIds.has(strand.teacherId)) { setProblem(`Add the ${strand.name} teacher to the teaching team.`); return; }
    }
    const unqualifiedClassTeacher = hasTeachingAreas ? null : [...selectedClasses.values()].find((row) => row.teacherId && !selectedTeacherIds.has(row.teacherId));
    if (unqualifiedClassTeacher) {
      setProblem("Every class teacher must remain selected in the qualified teaching team.");
      return;
    }
    const weights = active.map((strand) => Number(strand.contributionPercent) || 0);
    if (active.length && Math.abs(weights.reduce((sum, weight) => sum + weight, 0) - 100) > 0.01) {
      setProblem("Teaching-area contributions must add up to 100%.");
      return;
    }
    setProblem(null);
    onSave({ assignments: [...selectedClasses].map(([classId, row]) => ({
      classId, teacherId: hasTeachingAreas ? null : row.teacherId || null, isCompulsory: row.isCompulsory,
    })) }, {
      teacherIds: [...selectedTeacherIds],
      strands: strands.map((strand, sortOrder) => ({
        ...(strand.id ? { id: strand.id } : {}),
        teacherId: strand.teacherId || null,
        name: strand.name.trim(),
        code: strand.code.trim() || undefined,
        description: strand.description.trim() || undefined,
        sortOrder,
        contributionPercent: Number(strand.contributionPercent) || 0,
        isActive: strand.isActive,
        assignments: [],
      })),
    });
  }

  return (
    <FormModal
      title={`Assignments for ${subject.name}`}
      description={`Choose the classes taking ${subject.code}, assign qualified teachers, and configure teaching areas and their contributions.`}
      size="4xl"
      onClose={onCancel}
      onSubmit={submit}
      submitLabel="Save assignments"
      submitting={pending}
      submitDisabled={loading}
      error={problem ?? error}
    >
      {loading ? (
        <p className="text-xs text-muted-foreground">Loading classes and teachers…</p>
      ) : (
        <div className="space-y-4">
          <section className="space-y-2 rounded-xl border border-border p-3">
            <h3 className="text-xs font-bold">Qualified teaching team</h3>
            <p className="text-[11px] text-muted-foreground">Selected teachers can be assigned to this subject, its classes, or a teaching area.</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {teachers.map((teacher) => <label key={teacher.id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs">
                <input type="checkbox" className="size-4 accent-primary" checked={selectedTeacherIds.has(teacher.id)} onChange={(event) => setSelectedTeacherIds((current) => { const next = new Set(current); if (event.target.checked) next.add(teacher.id); else next.delete(teacher.id); return next; })} />
                {teacher.firstName} {teacher.lastName}
              </label>)}
              {!teachers.length && <p className="text-xs text-muted-foreground">No active teachers yet.</p>}
            </div>
          </section>
          {strands.map((strand, index) => (
            <section key={strand.key} className="space-y-3 rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className="h-9 min-w-[180px] flex-1 rounded-lg border border-border bg-card px-3 text-xs"
                  aria-label={`Teaching area ${index + 1} name`}
                  value={strand.name}
                  onChange={(event) => update(strand.key, { name: event.target.value })}
                  placeholder="e.g. Visual Arts"
                  disabled={!strand.isActive}
                />
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input type="checkbox" checked={strand.isActive} onChange={(event) => update(strand.key, { isActive: event.target.checked })} />
                  Active
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField label="Code (optional)" htmlFor={`strand-code-${strand.key}`}>
                  <FormInput id={`strand-code-${strand.key}`} value={strand.code} onChange={(event) => update(strand.key, { code: event.target.value.toUpperCase() })} disabled={!strand.isActive} placeholder="ART" />
                </FormField>
                <FormField label="Subject contribution (%)" htmlFor={`strand-weight-${strand.key}`} hint="Default split: 50% per teaching area.">
                  <FormInput id={`strand-weight-${strand.key}`} type="number" min={0} max={100} step="0.01" value={strand.contributionPercent} onChange={(event) => update(strand.key, { contributionPercent: event.target.value })} disabled={!strand.isActive} />
                </FormField>
                <FormField label="Description (optional)" htmlFor={`strand-description-${strand.key}`}>
                  <FormInput id={`strand-description-${strand.key}`} value={strand.description} onChange={(event) => update(strand.key, { description: event.target.value })} disabled={!strand.isActive} />
                </FormField>
              </div>
              {strand.isActive && <FormField label="Teaching area teacher" htmlFor={`strand-teacher-${strand.key}`} hint={`Applies to all ${subject.classes.length} classes taking this subject.`}>
                <Select value={strand.teacherId || "__none__"} onValueChange={(teacherId) => { const next = teacherId === "__none__" ? "" : teacherId; update(strand.key, { teacherId: next }); if (next) setSelectedTeacherIds((current) => new Set([...current, next])); }}>
                  <SelectTrigger id={`strand-teacher-${strand.key}`} aria-label={`${strand.name} teacher`} className="h-9 rounded-lg border border-border bg-card px-3 text-xs"><SelectValue placeholder="Choose teacher" /></SelectTrigger>
                  <SelectContent><SelectItem value="__none__">Choose teacher</SelectItem>{teachers.map((teacher) => <SelectItem key={teacher.id} value={teacher.id}>{teacher.firstName} {teacher.lastName}</SelectItem>)}</SelectContent>
                </Select>
              </FormField>}
            </section>
          ))}
          {subject.strands.some((strand) => strand.assignments.length > 0) && <div className="rounded-lg border border-warning/20 bg-warning/10 px-3 py-2 text-xs text-warning">
            <p>Older class-specific area assignments will be normalized to the selected area teachers when you save.</p>
            <ul className="mt-1 list-inside list-disc">{subject.strands.flatMap((strand) => strand.assignments.map((assignment) => <li key={`${strand.id}:${assignment.classId}`}>{strand.name} · {assignment.className}: {assignment.teacherName}</li>))}</ul>
          </div>}
          {!strands.length && <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">No teaching areas configured. Add one only when the subject is genuinely delivered by different specialists.</p>}
          {strands.length < 50 && (
            <button type="button" className={outline} onClick={() => setStrands((current) => {
              const share = Math.round(100 / (current.filter((item) => item.isActive).length + 1) * 100) / 100;
              return [...current.map((item) => item.isActive ? { ...item, contributionPercent: String(share) } : item), {
                key: `new-${Date.now()}-${current.length}`, name: "", code: "", description: "", teacherId: "",
                contributionPercent: String(share), isActive: true, assignments: {},
              }];
            })}>
              <Plus className="size-4" /> Add teaching area
            </button>
          )}
          <section className="space-y-2 rounded-xl border border-border p-3">
            <h3 className="text-xs font-bold">Classes taking this subject</h3>
            {hasTeachingAreas && <p className="text-[11px] text-muted-foreground">Select the classes for this subject here. Assign each area’s teacher above; a whole-subject class teacher does not apply when the subject is split into teaching areas.</p>}
            {departmentGroups.length ? <div className="space-y-2">
              {departmentGroups.map((department) => {
                const selectedCount = department.classes.filter((item) => selectedClasses.has(item.id)).length;
                const allSelected = selectedCount === department.classes.length;
                const expanded = expandedDepartments.has(department.id);
                return <section key={department.id} className="overflow-hidden rounded-lg border border-border">
                  <div className="flex items-center gap-3 bg-muted/30 px-3 py-2">
                    <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-semibold hover:text-primary" aria-expanded={expanded} onClick={() => setExpandedDepartments((current) => {
                      const next = new Set(current);
                      if (expanded) next.delete(department.id); else next.add(department.id);
                      return next;
                    })}>
                      <ChevronDown className={`size-4 shrink-0 transition-transform ${expanded ? "rotate-0" : "-rotate-90"}`} />
                      <span className="truncate">{department.name}{department.code ? ` (${department.code})` : ""}</span>
                      <span className="shrink-0 text-[10px] font-normal text-muted-foreground">{selectedCount}/{department.classes.length} selected</span>
                    </button>
                    <label className="flex shrink-0 items-center gap-2 text-[11px] font-medium text-muted-foreground">
                      <input type="checkbox" className="size-4 accent-primary" aria-label={`Select all classes in ${department.name}`} checked={allSelected} ref={(input) => { if (input) input.indeterminate = selectedCount > 0 && !allSelected; }} onChange={() => setSelectedClasses((current) => {
                        const next = new Map(current);
                        for (const schoolClass of department.classes) {
                          if (allSelected) next.delete(schoolClass.id);
                          else if (!next.has(schoolClass.id)) next.set(schoolClass.id, { teacherId: "", isCompulsory: true });
                        }
                        return next;
                      })} />All
                    </label>
                  </div>
                  {expanded && <ul className="divide-y divide-border/60 border-t border-border">
                    {department.classes.map((schoolClass) => {
                      const row = selectedClasses.get(schoolClass.id);
                      return <li key={schoolClass.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-xs">
                        <label className="flex min-w-36 flex-1 items-center gap-2 font-medium"><input type="checkbox" className="size-4 accent-primary" checked={Boolean(row)} onChange={(event) => setSelectedClasses((current) => {
                          const next = new Map(current);
                          if (event.target.checked) next.set(schoolClass.id, { teacherId: "", isCompulsory: true }); else next.delete(schoolClass.id);
                          return next;
                        })} />{schoolClass.name}</label>
                        {row && <>
                          {!hasTeachingAreas && <Select value={row.teacherId || "__none__"} onValueChange={(value) => setSelectedClasses((current) => new Map(current).set(schoolClass.id, { ...row, teacherId: value === "__none__" ? "" : value }))}>
                            <SelectTrigger aria-label={`Teacher for ${schoolClass.name}`} className="h-8 min-w-40 rounded-lg border border-border bg-card px-2 text-xs"><SelectValue placeholder="No teacher yet" /></SelectTrigger>
                            <SelectContent><SelectItem value="__none__">No teacher yet</SelectItem>{subjectTeachers.map((teacher) => <SelectItem key={teacher.id} value={teacher.id}>{teacher.firstName} {teacher.lastName}</SelectItem>)}
                              {row.teacherId && !assignedIds.has(row.teacherId) && <SelectItem value={row.teacherId}>{subject.classes.find((item) => item.classId === schoolClass.id)?.teacherName ?? "Current teacher"} (not qualified)</SelectItem>}
                            </SelectContent>
                          </Select>}
                          <label className="flex items-center gap-1.5 text-muted-foreground"><input type="checkbox" className="size-3.5 accent-primary" checked={row.isCompulsory} onChange={(event) => setSelectedClasses((current) => new Map(current).set(schoolClass.id, { ...row, isCompulsory: event.target.checked }))} />Compulsory</label>
                        </>}
                      </li>;
                    })}
                  </ul>}
                </section>;
              })}
            </div> : <p className="text-xs text-muted-foreground">Create classes first, then assign this subject.</p>}
          </section>
        </div>
      )}
    </FormModal>
  );
}
