import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  STARTER_PROMOTION_RULE_CONFIG,
  promotionRuleConfigSchema,
  type PromotionOutcome,
  type PromotionRecommendation,
  type PromotionRuleConfig,
  type PromotionRunSummary,
} from "@schoolhub/shared";
import { FormField, FormInput, FormSelect, FormTextarea } from "@/components/forms/form-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-host";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InlineError } from "@/components/ui/inline-error";
import { toast } from "@/components/ui/toaster";
import { apiFetch } from "@/lib/api";
import { useSchoolRole } from "./school-role-switcher";

type RuleSet = {
  id: string;
  name: string;
  version: number;
  status: "DRAFT" | "ACTIVE" | "RETIRED";
  description: string | null;
  config: PromotionRuleConfig;
  _count: { runs: number };
};
type RunListItem = { id: string; ruleSetName: string; ruleSetVersion: number; preview: boolean; studentCount: number; createdAt: string; summary: PromotionRunSummary };
/** One page of a run: the server filters by outcome and slices, so a 2,000-pupil run is never downloaded whole. */
type RunDetail = RunListItem & { results: PromotionRecommendation[]; resultCount: number; offset: number; limit: number };
const PAGE_SIZE = 100;
type Years = { years: { id: string; name: string; isCurrent: boolean; terms: { id: string; name: string }[] }[] };
type Draft = { id?: string; name: string; description: string; config: PromotionRuleConfig };

const OUTCOME_LABEL: Record<PromotionOutcome, string> = { PROMOTE: "Promote", GRADUATE: "Graduate", REPEAT: "Repeat", REVIEW: "Needs review" };
const OUTCOME_VARIANT = { PROMOTE: "success", GRADUATE: "info", REPEAT: "warning", REVIEW: "default" } as const;
const STATUS_VARIANT = { DRAFT: "secondary", ACTIVE: "success", RETIRED: "outline" } as const;

export function PromotionRulesWorkspace() {
  const { activeRole } = useSchoolRole();
  if (!["owner", "admin", "headteacher"].includes(activeRole ?? "")) return null;
  return <RulesManager canApprove={activeRole === "owner" || activeRole === "headteacher"} />;
}

function RulesManager({ canApprove }: { canApprove: boolean }) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [runRuleSetId, setRunRuleSetId] = useState("");
  const [fromYearId, setFromYearId] = useState("");
  const [toYearId, setToYearId] = useState("");
  const [runId, setRunId] = useState("");
  const [filter, setFilter] = useState<PromotionOutcome | "ALL">("ALL");
  const [page, setPage] = useState(0);

  const ruleSets = useQuery({ queryKey: ["promotion-rules"], queryFn: () => apiFetch<RuleSet[]>("/academics/promotion-rules") });
  const subjects = useQuery({
    queryKey: ["promotion-rules-options"],
    queryFn: () => apiFetch<{ subjects: { id: string; name: string }[] }>("/academics/promotion-rules/options"),
  });
  const years = useQuery({ queryKey: ["academic-rollover-options"], queryFn: () => apiFetch<Years>("/academics/rollovers/options") });
  const runs = useQuery({ queryKey: ["promotion-rule-runs"], queryFn: () => apiFetch<RunListItem[]>("/academics/promotion-rules/runs") });
  const run = useQuery({
    queryKey: ["promotion-rule-run", runId, filter, page],
    enabled: !!runId,
    placeholderData: keepPreviousData,
    queryFn: () => apiFetch<RunDetail>(`/academics/promotion-rules/runs/${runId}?limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}${filter === "ALL" ? "" : `&outcome=${filter}`}`),
  });

  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: ["promotion-rules"] }), client.invalidateQueries({ queryKey: ["promotion-rule-runs"] })]);
  const command = useMutation({
    mutationFn: (request: () => Promise<unknown>) => request(),
    onSuccess: async () => {
      toast.success("Saved.");
      await refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const dryRun = useMutation({
    mutationFn: () => {
      const sourceYear = years.data?.years.find((year) => year.id === fromYearId);
      return apiFetch<RunDetail>(`/academics/promotion-rules/${runRuleSetId}/dry-run`, {
        method: "POST",
        body: JSON.stringify({ fromYearId, fromTermId: sourceYear?.terms.at(-1)?.id ?? "", toYearId }),
      });
    },
    onSuccess: async (result) => {
      setRunId(result.id);
      setFilter("ALL");
      setPage(0);
      await refresh();
      toast.success(`Evaluated ${result.studentCount} pupils.`);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const error = ruleSets.error ?? subjects.error ?? years.error ?? runs.error ?? run.error;
  const runnable = (ruleSets.data ?? []).filter((row) => row.status !== "RETIRED");

  return (
    <section className="space-y-5 rounded-2xl border border-border bg-card p-5" aria-labelledby="promotion-rules-title">
      <div>
        <h2 id="promotion-rules-title" className="text-lg font-semibold">Promotion rules</h2>
        <p className="text-sm text-muted-foreground">
          Define the school's own progression rules, try them on last term's results, then use an activated rule set to
          prepare the rollover. Rules recommend; people still review and approve every decision.
        </p>
      </div>
      <InlineError error={error} />

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-medium">Rule sets</h3>
          <Button size="sm" variant="outline" onClick={() => setDraft({ name: "", description: "", config: STARTER_PROMOTION_RULE_CONFIG })}>
            New rule set
          </Button>
        </div>
        {ruleSets.data?.length === 0 ? <p className="text-sm text-muted-foreground">No rule sets yet. Starting values are suggestions only: review each one.</p> : null}
        <ul className="divide-y divide-border rounded-lg border border-border">
          {(ruleSets.data ?? []).map((rule) => (
            <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span>
                <span className="font-medium">{rule.name}</span> <span className="text-muted-foreground">v{rule.version}</span>{" "}
                <Badge variant={STATUS_VARIANT[rule.status]}>{rule.status.toLowerCase()}</Badge>
                {rule.description ? <span className="block text-xs text-muted-foreground">{rule.description}</span> : null}
              </span>
              <span className="flex flex-wrap gap-2">
                {rule.status === "DRAFT" ? (
                  <>
                    <Button size="sm" variant="outline" onClick={() => setDraft({ id: rule.id, name: rule.name, description: rule.description ?? "", config: rule.config })}>Edit</Button>
                    {canApprove ? (
                      <Button
                        size="sm"
                        disabled={command.isPending}
                        onClick={() =>
                          void confirmAction({
                            title: `Activate ${rule.name} v${rule.version}?`,
                            description: "Its configuration becomes read-only and the currently active rule set is retired. Change it later by creating a new version.",
                            confirmLabel: "Activate",
                          }).then((ok) => ok && command.mutate(() => apiFetch(`/academics/promotion-rules/${rule.id}/activate`, { method: "POST" })))
                        }
                      >
                        Activate
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" disabled={command.isPending} onClick={() => command.mutate(() => apiFetch(`/academics/promotion-rules/${rule.id}`, { method: "DELETE" }))}>Delete</Button>
                  </>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => setDraft({ name: rule.name, description: rule.description ?? "", config: rule.config })}>New version from this</Button>
                )}
                {rule.status === "ACTIVE" && canApprove ? (
                  <Button size="sm" variant="ghost" disabled={command.isPending} onClick={() => command.mutate(() => apiFetch(`/academics/promotion-rules/${rule.id}/retire`, { method: "POST" }))}>Retire</Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {draft ? (
        <RuleForm
          key={draft.id ?? "new"}
          draft={draft}
          subjects={subjects.data?.subjects ?? []}
          pending={command.isPending}
          onCancel={() => setDraft(null)}
          onSave={(value) =>
            command.mutate(
              async () => {
                const body = JSON.stringify({ name: value.name, description: value.description || undefined, config: value.config });
                await apiFetch(draft.id ? `/academics/promotion-rules/${draft.id}` : "/academics/promotion-rules", { method: draft.id ? "PATCH" : "POST", body });
                setDraft(null);
              },
            )
          }
        />
      ) : null}

      <div className="space-y-3">
        <h3 className="font-medium">Try rules on last term's results</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label="Rule set" htmlFor="promo-run-rules">
            <FormSelect id="promo-run-rules" value={runRuleSetId} onChange={(event) => setRunRuleSetId(event.target.value)}>
              <option value="">Choose a rule set</option>
              {runnable.map((rule) => <option key={rule.id} value={rule.id}>{rule.name} v{rule.version} ({rule.status.toLowerCase()})</option>)}
            </FormSelect>
          </FormField>
          <FormField label="Source academic year" htmlFor="promo-run-from" hint="The final term's results are used.">
            <FormSelect id="promo-run-from" value={fromYearId} onChange={(event) => setFromYearId(event.target.value)}>
              <option value="">Choose source year</option>
              {years.data?.years.map((year) => <option key={year.id} value={year.id}>{year.name}{year.isCurrent ? " · current" : ""}</option>)}
            </FormSelect>
          </FormField>
          <FormField label="Target academic year" htmlFor="promo-run-to">
            <FormSelect id="promo-run-to" value={toYearId} onChange={(event) => setToYearId(event.target.value)}>
              <option value="">Choose next year</option>
              {years.data?.years.filter((year) => year.id !== fromYearId).map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
            </FormSelect>
          </FormField>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={dryRun.isPending || !runRuleSetId || !fromYearId || !toYearId} onClick={() => dryRun.mutate()}>
            {dryRun.isPending ? "Evaluating…" : "Run dry run"}
          </Button>
          <FormSelect aria-label="Earlier runs" className="max-w-xs" value={runId} onChange={(event) => { setRunId(event.target.value); setFilter("ALL"); setPage(0); }}>
            <option value="">Earlier runs</option>
            {(runs.data ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.ruleSetName} v{item.ruleSetVersion}{item.preview ? " (preview)" : ""} · {new Date(item.createdAt).toLocaleDateString()} · {item.studentCount} pupils
              </option>
            ))}
          </FormSelect>
        </div>
      </div>

      {run.data ? <RunResults run={run.data} filter={filter} onFilter={(value) => { setFilter(value); setPage(0); }} page={page} onPage={setPage} /> : null}
    </section>
  );
}

function RunResults({ run, filter, onFilter, page, onPage }: { run: RunDetail; filter: PromotionOutcome | "ALL"; onFilter: (value: PromotionOutcome | "ALL") => void; page: number; onPage: (page: number) => void }) {
  const rows = run.results;
  const first = run.resultCount === 0 ? 0 : run.offset + 1;
  const last = run.offset + rows.length;
  return (
    <div className="space-y-3" aria-live="polite">
      <p className="text-sm">
        {run.ruleSetName} v{run.ruleSetVersion}: {run.studentCount} pupils.{" "}
        {run.preview ? (
          <Badge variant="warning">Preview — activate the rule set and run again before using it for a rollover</Badge>
        ) : (
          <>Use this run from <strong>Prepare a rollover</strong> below.</>
        )}
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by outcome">
        {(["ALL", "PROMOTE", "GRADUATE", "REPEAT", "REVIEW"] as const).map((value) => (
          <Button key={value} size="sm" variant={filter === value ? "default" : "outline"} aria-pressed={filter === value} onClick={() => onFilter(value)}>
            {value === "ALL" ? `All ${run.summary.total}` : `${OUTCOME_LABEL[value]} ${run.summary.byOutcome[value]}`}
          </Button>
        ))}
      </div>
      <div className="overflow-auto">
        <Table dense scroll={false} className="w-full text-left text-sm">
          <TableHeader>
            <TableRow>
              <TableHead>Pupil</TableHead><TableHead>Class</TableHead><TableHead>Recommendation</TableHead>
              <TableHead>Average</TableHead><TableHead>Attendance</TableHead><TableHead>Why</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.studentId}>
                <TableCell>{row.studentName}<span className="block text-xs text-muted-foreground">{row.admissionNumber}</span></TableCell>
                <TableCell>{row.className}</TableCell>
                <TableCell><Badge variant={OUTCOME_VARIANT[row.outcome]}>{OUTCOME_LABEL[row.outcome]}</Badge></TableCell>
                <TableCell>{row.average === null ? "—" : `${row.average}%`}</TableCell>
                <TableCell>{row.attendanceRate === null ? "—" : `${row.attendanceRate}%`}</TableCell>
                <TableCell>
                  <details>
                    <summary className="cursor-pointer text-xs text-muted-foreground">{row.reasons[0]}</summary>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                      {row.checks.map((check) => <li key={check.code}><strong>{check.label}</strong> ({check.status.toLowerCase().replace("_", " ")}): {check.detail}</li>)}
                    </ul>
                  </details>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <span aria-live="polite">{run.resultCount === 0 ? "No pupils match." : `Showing ${first}–${last} of ${run.resultCount}`}</span>
        <Button size="sm" variant="outline" disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</Button>
        <Button size="sm" variant="outline" disabled={last >= run.resultCount} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  );
}

function RuleForm({ draft, subjects, pending, onSave, onCancel }: { draft: Draft; subjects: { id: string; name: string }[]; pending: boolean; onSave: (value: Draft) => void; onCancel: () => void }) {
  const [name, setName] = useState(draft.name);
  const [description, setDescription] = useState(draft.description);
  const [config, setConfig] = useState<PromotionRuleConfig>(draft.config);
  const [attempted, setAttempted] = useState(false);
  const parsed = promotionRuleConfigSchema.safeParse(config);
  const nameError = name.trim().length < 3 ? "Enter a name of at least 3 characters." : undefined;
  const configError = parsed.success ? undefined : parsed.error.issues[0]?.message;
  const set = (patch: Partial<PromotionRuleConfig>) => setConfig((current) => ({ ...current, ...patch }));
  const optional = (key: "minOverallAverage" | "maxTotalFailures" | "minAttendanceRate", fallback: number) => ({
    enabled: config[key] !== null,
    toggle: (on: boolean) => set({ [key]: on ? fallback : null } as Partial<PromotionRuleConfig>),
  });
  const average = optional("minOverallAverage", 50);
  const total = optional("maxTotalFailures", 2);
  const attendance = optional("minAttendanceRate", 75);
  const number = (value: string) => (value === "" ? 0 : Number(value));

  return (
    <form
      className="space-y-4 rounded-xl border border-border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setAttempted(true);
        if (!nameError && parsed.success) onSave({ ...draft, name: name.trim(), description: description.trim(), config: parsed.data });
      }}
    >
      <h3 className="font-medium">{draft.id ? "Edit draft" : "New rule set"}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Name" htmlFor="rule-name" error={attempted ? nameError : undefined}>
          <FormInput id="rule-name" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} />
        </FormField>
        <FormField label="Which results count" htmlFor="rule-evidence">
          <FormSelect id="rule-evidence" value={config.evidenceTerms} onChange={(event) => set({ evidenceTerms: event.target.value as PromotionRuleConfig["evidenceTerms"] })}>
            <option value="FINAL_TERM">Final term only</option>
            <option value="YEAR_AVERAGE">Average of the year's terms</option>
          </FormSelect>
        </FormField>
      </div>
      <FormField label="Description (optional)" htmlFor="rule-description">
        <FormTextarea id="rule-description" value={description} maxLength={1000} rows={2} onChange={(event) => setDescription(event.target.value)} />
      </FormField>

      <div className="grid gap-3 sm:grid-cols-3">
        <FormField label="Subject pass mark (%)" htmlFor="rule-pass">
          <FormInput id="rule-pass" type="number" min={0} max={100} step="any" value={config.passMark} onChange={(event) => set({ passMark: number(event.target.value) })} />
        </FormField>
        <FormField label="Borderline margin (points)" htmlFor="rule-margin" hint="Within this of a threshold goes to a person.">
          <FormInput id="rule-margin" type="number" min={0} max={20} step="any" value={config.borderlineMargin} onChange={(event) => set({ borderlineMargin: number(event.target.value) })} />
        </FormField>
        <FormField label="Missing results" htmlFor="rule-missing">
          <FormSelect id="rule-missing" value={config.missingResults} onChange={(event) => set({ missingResults: event.target.value as PromotionRuleConfig["missingResults"] })}>
            <option value="REVIEW">Ask a person</option>
            <option value="TREAT_AS_FAIL">Count as failed</option>
          </FormSelect>
        </FormField>
      </div>

      <fieldset className="space-y-3 rounded-lg border border-border p-3">
        <legend className="px-1 text-sm font-medium">Core subjects</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Core subjects are" htmlFor="rule-core-source">
            <FormSelect
              id="rule-core-source"
              value={config.coreSubjects.source}
              onChange={(event) => set({ coreSubjects: { ...config.coreSubjects, source: event.target.value as PromotionRuleConfig["coreSubjects"]["source"], subjectIds: [] } })}
            >
              <option value="COMPULSORY_SUBJECTS">Each class's compulsory subjects</option>
              <option value="SELECTED_SUBJECTS">A list I choose</option>
            </FormSelect>
          </FormField>
          <FormField label="Most core subjects a pupil may fail" htmlFor="rule-core-max">
            <FormInput id="rule-core-max" type="number" min={0} max={60} value={config.coreSubjects.maxFailures} onChange={(event) => set({ coreSubjects: { ...config.coreSubjects, maxFailures: number(event.target.value) } })} />
          </FormField>
        </div>
        {config.coreSubjects.source === "SELECTED_SUBJECTS" ? (
          <div className="grid gap-1 sm:grid-cols-2" role="group" aria-label="Core subjects">
            {subjects.map((subject) => (
              <label key={subject.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={config.coreSubjects.subjectIds.includes(subject.id)}
                  onChange={(event) =>
                    set({ coreSubjects: { ...config.coreSubjects, subjectIds: event.target.checked ? [...config.coreSubjects.subjectIds, subject.id] : config.coreSubjects.subjectIds.filter((id) => id !== subject.id) } })
                  }
                />
                {subject.name}
              </label>
            ))}
          </div>
        ) : null}
      </fieldset>

      <fieldset className="space-y-3 rounded-lg border border-border p-3">
        <legend className="px-1 text-sm font-medium">Optional rules</legend>
        {([
          ["Overall average of at least (%)", "minOverallAverage", average, "rule-average"],
          ["No more than this many subjects failed", "maxTotalFailures", total, "rule-total"],
          ["Attendance of at least (%)", "minAttendanceRate", attendance, "rule-attendance"],
        ] as const).map(([label, key, state, id]) => (
          <div key={key} className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={state.enabled} onChange={(event) => state.toggle(event.target.checked)} />Apply</label>
            <label htmlFor={id} className="text-sm">{label}</label>
            <FormInput id={id} className="w-28" type="number" min={0} max={key === "maxTotalFailures" ? 60 : 100} step="any" disabled={!state.enabled} value={config[key] ?? ""} onChange={(event) => set({ [key]: number(event.target.value) } as Partial<PromotionRuleConfig>)} />
          </div>
        ))}
      </fieldset>

      <FormField label="A pupil who clearly does not meet the rules" htmlFor="rule-failure">
        <FormSelect id="rule-failure" value={config.failureOutcome} onChange={(event) => set({ failureOutcome: event.target.value as PromotionRuleConfig["failureOutcome"] })}>
          <option value="REVIEW">Is sent for review</option>
          <option value="REPEAT">Repeats the year</option>
        </FormSelect>
      </FormField>

      {attempted && configError ? <p role="alert" className="text-sm text-destructive">{configError}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>{draft.id ? "Save draft" : "Create draft"}</Button>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
