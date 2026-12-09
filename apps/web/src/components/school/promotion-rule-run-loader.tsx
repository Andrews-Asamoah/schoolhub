import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { PromotionOutcome, PromotionRecommendation } from "@schoolhub/shared";
import { FormSelect } from "@/components/forms/form-controls";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { toast } from "@/components/ui/toaster";
import { apiFetch } from "@/lib/api";

export type RolloverAction = "PROMOTED" | "REPEATED" | "GRADUATED" | "SKIPPED";
export type RolloverDraft = {
  fromYearId: string;
  fromTermId: string;
  toYearId: string;
  toTermId: string | null;
  policy: { name: string; version: string; basis: string; requiresPublishedReport: boolean; ruleRunId: string };
  decisions: { studentId: string; action: Exclude<RolloverAction, "SKIPPED">; toClassId: string | null; reason: string }[];
  unresolved: { studentId: string; studentName: string; outcome: PromotionOutcome; why: string }[];
};
export type LoadedRuleRun = {
  draft: RolloverDraft;
  recommendations: Map<string, Pick<PromotionRecommendation, "outcome" | "reasons" | "studentName">>;
};

/** The rollover action a rules outcome corresponds to; REVIEW defers to a person. */
export const ACTION_FOR_OUTCOME: Partial<Record<PromotionOutcome, RolloverAction>> = {
  PROMOTE: "PROMOTED",
  REPEAT: "REPEATED",
  GRADUATE: "GRADUATED",
};

/**
 * A decision deviates when the rules gave a firm recommendation and the reviewer chose another
 * action. REVIEW means the rules deferred to a person, so any decision is expected, not an override.
 */
export function deviatesFromRules(action: RolloverAction, recommendation: { outcome: PromotionOutcome } | undefined): boolean {
  return !!recommendation && recommendation.outcome !== "REVIEW" && ACTION_FOR_OUTCOME[recommendation.outcome] !== action;
}

type RunItem = { id: string; ruleSetName: string; ruleSetVersion: number; preview: boolean; studentCount: number; createdAt: string };

/** Starts a rollover from a stored promotion-rule run (activated rule sets only). */
export function PromotionRuleRunLoader({ onLoad }: { onLoad: (loaded: LoadedRuleRun) => void }) {
  const [runId, setRunId] = useState("");
  const [loading, setLoading] = useState(false);
  const runs = useQuery({ queryKey: ["promotion-rule-runs"], queryFn: () => apiFetch<RunItem[]>("/academics/promotion-rules/runs") });
  const usable = (runs.data ?? []).filter((run) => !run.preview);
  if (runs.error) return <InlineError error={runs.error} />;
  if (!usable.length) return null;

  async function load() {
    setLoading(true);
    try {
      const [draft, run] = await Promise.all([
        apiFetch<RolloverDraft>(`/academics/promotion-rules/runs/${runId}/rollover-draft`),
        apiFetch<{ results: PromotionRecommendation[] }>(`/academics/promotion-rules/runs/${runId}`),
      ]);
      onLoad({ draft, recommendations: new Map(run.results.map((row) => [row.studentId, row])) });
      toast.success(`Loaded ${draft.decisions.length} recommended decisions; ${draft.unresolved.length} need a person.`);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <p className="text-sm font-medium">Start from a promotion-rule run</p>
      <p className="text-xs text-muted-foreground">
        Fills the decisions the rules could settle. Pupils the rules sent for review stay for you to decide, and changing a
        recommendation requires an override reason.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <FormSelect aria-label="Promotion-rule run" className="max-w-sm" value={runId} onChange={(event) => setRunId(event.target.value)}>
          <option value="">Choose a run</option>
          {usable.map((run) => (
            <option key={run.id} value={run.id}>{run.ruleSetName} v{run.ruleSetVersion} · {new Date(run.createdAt).toLocaleDateString()} · {run.studentCount} pupils</option>
          ))}
        </FormSelect>
        <Button size="sm" variant="outline" disabled={!runId || loading} onClick={() => void load()}>{loading ? "Loading…" : "Load recommendations"}</Button>
      </div>
    </div>
  );
}
