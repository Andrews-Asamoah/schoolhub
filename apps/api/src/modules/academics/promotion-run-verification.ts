import { ConflictException, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { promotionRuleConfigSchema, type PromotionRecommendation } from "@schoolhub/shared";
import { collectPromotionEvidence } from "./promotion-evidence.js";
import { rolloverActionFor } from "./promotion-rules.js";
import type { RolloverPlan } from "./rollover-policy.js";

/**
 * A rollover may cite a promotion-rule run. When it does, the run must still describe reality and
 * every deviation from the rules' recommendation must be justified. Called inside the rollover's
 * serializable transaction on preview, submit and approval, so approval re-proves the evidence.
 */
export async function verifyRuleRunForPlan(tx: Prisma.TransactionClient, schoolId: string, plan: RolloverPlan): Promise<void> {
  const runId = plan.policy.ruleRunId;
  if (!runId) {
    if (plan.decisions.some((decision) => decision.overrideReason)) {
      throw new ConflictException("Override reasons apply only to a rollover that cites a promotion-rule run.");
    }
    return;
  }
  const run = await tx.promotionRuleRun.findFirst({ where: { id: runId, schoolId } });
  if (!run) throw new NotFoundException("The cited promotion-rule run was not found.");
  if (run.preview) throw new ConflictException("The cited run used a draft rule set. Activate the rule set and run it again.");
  if (run.fromYearId !== plan.fromYearId || run.fromTermId !== plan.fromTermId || run.toYearId !== plan.toYearId) {
    throw new ConflictException("The cited promotion-rule run was made for a different source or target year.");
  }
  const ruleSet = await tx.promotionRuleSet.findFirst({ where: { id: run.ruleSetId, schoolId } });
  if (!ruleSet || ruleSet.status === "DRAFT" || ruleSet.configHash !== run.configHash) {
    throw new ConflictException("The rule set behind the cited run has changed. Run the rules again.");
  }
  const config = promotionRuleConfigSchema.parse(ruleSet.config);

  const current = await collectPromotionEvidence(tx, {
    schoolId, fromYearId: plan.fromYearId, fromTermId: plan.fromTermId, toYearId: plan.toYearId, evidenceTerms: config.evidenceTerms,
  });
  if (current.inputHash !== run.inputHash) {
    throw new ConflictException("Results, attendance or class set-up changed since the promotion-rule run. Run the rules again.");
  }

  const recommendations = new Map((run.results as unknown as PromotionRecommendation[]).map((row) => [row.studentId, row]));
  for (const decision of plan.decisions) {
    const recommendation = recommendations.get(decision.studentId);
    if (!recommendation) throw new ConflictException("A pupil in this rollover was not part of the cited promotion-rule run.");
    // REVIEW means the rules deferred to a person, so any reasoned decision is expected, not an override.
    if (recommendation.outcome === "REVIEW" || rolloverActionFor(recommendation.outcome) === decision.action) continue;
    if (!decision.overrideReason) {
      throw new ConflictException(
        `The decision for ${recommendation.studentName} differs from the rules' recommendation (${recommendation.outcome}); an override reason is required.`,
      );
    }
  }
}
