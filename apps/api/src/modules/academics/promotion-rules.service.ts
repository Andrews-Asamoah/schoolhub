import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  promotionRuleConfigSchema,
  type CreatePromotionRuleSetInput,
  type PromotionDryRunInput,
  type PromotionOutcome,
  type PromotionRecommendation,
  type PromotionRuleConfig,
  type PromotionRunSummary,
  type UpdatePromotionRuleSetInput,
} from "@schoolhub/shared";
import { PrismaService } from "../../prisma/prisma.service.js";
import { collectPromotionEvidence } from "./promotion-evidence.js";
import { evaluateStudent, rolloverActionFor } from "./promotion-rules.js";
import { rolloverHash } from "./rollover-hash.js";

/** Largest page of per-pupil results one request returns. A run can hold 2,000 pupils (about 2 MB). */
export const MAX_RUN_PAGE = 500;
export const DEFAULT_RUN_PAGE = 100;
export interface RunPageQuery {
  outcome?: PromotionOutcome;
  offset?: number;
  limit?: number;
}

const OUTCOMES: PromotionOutcome[] = ["PROMOTE", "GRADUATE", "REPEAT", "REVIEW"];
const asJson = (value: unknown) => value as Prisma.InputJsonValue;

@Injectable()
export class PromotionRulesService {
  constructor(private readonly prisma: PrismaService) {}

  private async lock(tx: Prisma.TransactionClient, schoolId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${schoolId}), hashtext('promotion-rules'))`;
  }

  private async audit(tx: Prisma.TransactionClient, schoolId: string, actorId: string, id: string, event: string, detail: unknown) {
    await tx.auditLog.create({
      data: { schoolId, userId: actorId, action: "UPDATE", entityType: "PROMOTION_RULES", entityId: id, newValues: asJson({ event, detail }) },
    });
  }

  /** Core-subject ids must belong to this school: a rule set is school-owned configuration. */
  private async assertSubjectsBelongToSchool(db: Prisma.TransactionClient | PrismaService["client"], schoolId: string, config: PromotionRuleConfig) {
    const ids = config.coreSubjects.subjectIds;
    if (!ids.length) return;
    const found = await db.subject.count({ where: { schoolId, id: { in: ids }, deletedAt: null } });
    if (found !== ids.length) throw new BadRequestException("One or more core subjects do not exist in this school.");
  }

  private parseConfig(value: unknown): PromotionRuleConfig {
    const parsed = promotionRuleConfigSchema.safeParse(value);
    if (!parsed.success) throw new ConflictException("The stored rule configuration is invalid. Edit the draft and save it again.");
    return parsed.data;
  }

  async options(schoolId: string) {
    const subjects = await this.prisma.client.subject.findMany({
      where: { schoolId, deletedAt: null, isActive: true },
      select: { id: true, name: true, code: true },
      orderBy: { name: "asc" },
    });
    return { subjects };
  }

  async list(schoolId: string) {
    return this.prisma.client.promotionRuleSet.findMany({
      where: { schoolId },
      select: {
        id: true, name: true, version: true, status: true, description: true, config: true, configHash: true,
        activatedAt: true, retiredAt: true, createdAt: true, _count: { select: { runs: true } },
      },
      orderBy: [{ name: "asc" }, { version: "desc" }],
    });
  }

  private async load(db: Prisma.TransactionClient | PrismaService["client"], schoolId: string, id: string) {
    const row = await db.promotionRuleSet.findFirst({ where: { id, schoolId } });
    if (!row) throw new NotFoundException("Promotion rule set not found.");
    return row;
  }

  get(schoolId: string, id: string) {
    return this.load(this.prisma.client, schoolId, id);
  }

  /** New rule sets start at version 1; a name that already exists gets the next version. */
  async create(schoolId: string, actorId: string, input: CreatePromotionRuleSetInput) {
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      await this.assertSubjectsBelongToSchool(tx, schoolId, input.config);
      const siblings = await tx.promotionRuleSet.findMany({
        where: { schoolId, name: { equals: input.name, mode: "insensitive" } },
        select: { name: true, version: true, status: true },
      });
      if (siblings.some((row) => row.status === "DRAFT")) {
        throw new ConflictException("A draft of this rule set already exists. Finish or delete it before starting another version.");
      }
      const created = await tx.promotionRuleSet.create({
        data: {
          schoolId, createdById: actorId, status: "DRAFT",
          name: siblings[0]?.name ?? input.name,
          version: Math.max(0, ...siblings.map((row) => row.version)) + 1,
          description: input.description || null,
          config: asJson(input.config),
        },
      });
      await this.audit(tx, schoolId, actorId, created.id, "RULE_SET_DRAFT_CREATED", { name: created.name, version: created.version });
      return created;
    });
  }

  async update(schoolId: string, actorId: string, id: string, input: UpdatePromotionRuleSetInput) {
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const current = await this.load(tx, schoolId, id);
      if (current.status !== "DRAFT") throw new ConflictException("Only a draft can be edited. Create a new version instead.");
      if (input.config) await this.assertSubjectsBelongToSchool(tx, schoolId, input.config);
      if (input.name && input.name.toLowerCase() !== current.name.toLowerCase()) {
        const clash = await tx.promotionRuleSet.findFirst({
          where: { schoolId, name: { equals: input.name, mode: "insensitive" }, version: current.version },
          select: { id: true },
        });
        if (clash) throw new ConflictException("A rule set with that name and version already exists.");
      }
      const updated = await tx.promotionRuleSet.update({
        where: { id },
        data: {
          ...(input.name ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description || null } : {}),
          ...(input.config ? { config: asJson(input.config) } : {}),
        },
      });
      await this.audit(tx, schoolId, actorId, id, "RULE_SET_DRAFT_UPDATED", { name: updated.name, version: updated.version });
      return updated;
    });
  }

  async remove(schoolId: string, actorId: string, id: string) {
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const current = await this.load(tx, schoolId, id);
      if (current.status !== "DRAFT") throw new ConflictException("Only a draft can be deleted; activated rule sets are kept for the audit trail.");
      await tx.promotionRuleRun.deleteMany({ where: { ruleSetId: id, schoolId, preview: true } });
      await tx.promotionRuleSet.delete({ where: { id } });
      await this.audit(tx, schoolId, actorId, id, "RULE_SET_DRAFT_DELETED", { name: current.name, version: current.version });
      return { deleted: true };
    });
  }

  /** Activating freezes the configuration and retires the school's previously active rule set. */
  async activate(schoolId: string, actorId: string, id: string) {
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const current = await this.load(tx, schoolId, id);
      if (current.status !== "DRAFT") throw new ConflictException("Only a draft can be activated.");
      const config = this.parseConfig(current.config);
      await this.assertSubjectsBelongToSchool(tx, schoolId, config);
      const now = new Date();
      const previous = await tx.promotionRuleSet.updateManyAndReturn({
        where: { schoolId, status: "ACTIVE" },
        data: { status: "RETIRED", retiredAt: now },
        select: { id: true, name: true, version: true },
      });
      const activated = await tx.promotionRuleSet.update({
        where: { id },
        data: { status: "ACTIVE", configHash: rolloverHash(config), activatedAt: now, activatedById: actorId },
      });
      await this.audit(tx, schoolId, actorId, id, "RULE_SET_ACTIVATED", {
        name: activated.name, version: activated.version, configHash: activated.configHash, retired: previous,
      });
      return activated;
    });
  }

  async retire(schoolId: string, actorId: string, id: string) {
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const current = await this.load(tx, schoolId, id);
      if (current.status !== "ACTIVE") throw new ConflictException("Only the active rule set can be retired.");
      const retired = await tx.promotionRuleSet.update({ where: { id }, data: { status: "RETIRED", retiredAt: new Date() } });
      await this.audit(tx, schoolId, actorId, id, "RULE_SET_RETIRED", { name: retired.name, version: retired.version });
      return retired;
    });
  }

  /**
   * Evaluates the final-term cohort against a rule set and stores the result. A draft can be tried
   * as a preview while tuning; only a run of an activated rule set may back a rollover.
   */
  async dryRun(schoolId: string, actorId: string, ruleSetId: string, input: PromotionDryRunInput) {
    return this.prisma.client.$transaction(
      async (tx) => {
        const ruleSet = await this.load(tx, schoolId, ruleSetId);
        const config = this.parseConfig(ruleSet.config);
        const collected = await collectPromotionEvidence(tx, { schoolId, ...input, evidenceTerms: config.evidenceTerms });

        const results: PromotionRecommendation[] = collected.students.map((student) => {
          const evaluation = evaluateStudent(config, student.evidence);
          const destination = evaluation.outcome === "PROMOTE" ? student.promoteToClassId : evaluation.outcome === "REPEAT" ? student.repeatToClassId : null;
          return {
            studentId: student.studentId, studentName: student.studentName, admissionNumber: student.admissionNumber,
            classId: student.classId, className: student.className, outcome: evaluation.outcome,
            suggestedToClassId: destination, average: evaluation.average, attendanceRate: student.evidence.attendanceRate,
            failedSubjects: evaluation.failedSubjects, missingSubjects: evaluation.missingSubjects,
            checks: evaluation.checks, reasons: evaluation.reasons,
          };
        });
        const byOutcome = Object.fromEntries(OUTCOMES.map((outcome) => [outcome, results.filter((row) => row.outcome === outcome).length])) as PromotionRunSummary["byOutcome"];
        const summary: PromotionRunSummary & { config: PromotionRuleConfig } = { total: results.length, byOutcome, needsReview: byOutcome.REVIEW, config };

        const preview = ruleSet.status === "DRAFT";
        const run = await tx.promotionRuleRun.create({
          data: {
            schoolId, ruleSetId, ruleSetName: ruleSet.name, ruleSetVersion: ruleSet.version,
            configHash: ruleSet.configHash ?? rolloverHash(config), preview, createdById: actorId,
            fromYearId: input.fromYearId, fromTermId: input.fromTermId, toYearId: input.toYearId,
            inputHash: collected.inputHash, studentCount: results.length, summary: asJson(summary), results: asJson(results),
          },
        });
        await this.audit(tx, schoolId, actorId, run.id, "RULE_RUN_CREATED", { ruleSetId, version: ruleSet.version, preview, summary: { total: summary.total, byOutcome } });
        return this.pageOf(run, {});
      },
      { timeout: 60_000 },
    );
  }

  listRuns(schoolId: string, ruleSetId?: string) {
    return this.prisma.client.promotionRuleRun.findMany({
      where: { schoolId, ...(ruleSetId ? { ruleSetId } : {}) },
      select: { id: true, ruleSetId: true, ruleSetName: true, ruleSetVersion: true, preview: true, fromYearId: true, toYearId: true, studentCount: true, summary: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  private async loadRun(schoolId: string, id: string) {
    const run = await this.prisma.client.promotionRuleRun.findFirst({ where: { id, schoolId } });
    if (!run) throw new NotFoundException("Promotion-rule run not found.");
    return run;
  }

  /** A run with one filtered page of its per-pupil results, so a screen never downloads all 2,000. */
  private pageOf<T extends { results: unknown }>(run: T, query: RunPageQuery) {
    const all = run.results as PromotionRecommendation[];
    const matching = query.outcome ? all.filter((row) => row.outcome === query.outcome) : all;
    const limit = Math.min(Math.max(query.limit ?? DEFAULT_RUN_PAGE, 1), MAX_RUN_PAGE);
    const offset = Math.max(query.offset ?? 0, 0);
    return { ...run, results: matching.slice(offset, offset + limit), resultCount: matching.length, offset, limit };
  }

  async getRun(schoolId: string, id: string, query: RunPageQuery = {}) {
    return this.pageOf(await this.loadRun(schoolId, id), query);
  }

  /**
   * The rules' recommendations in the rollover plan's own shape. REVIEW pupils (and any whose
   * destination cannot be determined) are left out: a person must decide those.
   */
  async rolloverDraft(schoolId: string, runId: string) {
    const run = await this.loadRun(schoolId, runId);
    if (run.preview) throw new ConflictException("This run used a draft rule set. Activate the rule set and run it again before preparing a rollover.");
    const toYear = await this.prisma.client.academicYear.findFirst({
      where: { id: run.toYearId, schoolId },
      select: { terms: { orderBy: { startDate: "asc" }, take: 1, select: { id: true } } },
    });
    const results = run.results as unknown as PromotionRecommendation[];
    const label = `${run.ruleSetName} v${run.ruleSetVersion}`;
    const decisions: { studentId: string; action: "PROMOTED" | "REPEATED" | "GRADUATED"; toClassId: string | null; reason: string }[] = [];
    const unresolved: { studentId: string; studentName: string; outcome: PromotionOutcome; why: string }[] = [];
    for (const row of results) {
      const action = rolloverActionFor(row.outcome);
      if (!action) {
        unresolved.push({ studentId: row.studentId, studentName: row.studentName, outcome: row.outcome, why: row.reasons.join(" ") });
      } else if (action !== "GRADUATED" && !row.suggestedToClassId) {
        unresolved.push({ studentId: row.studentId, studentName: row.studentName, outcome: row.outcome, why: "No unambiguous destination class for the target year." });
      } else {
        decisions.push({
          studentId: row.studentId, action, toClassId: action === "GRADUATED" ? null : row.suggestedToClassId,
          reason: `Rule set "${label}" recommends ${row.outcome}. ${row.reasons.join(" ")}`.slice(0, 1000),
        });
      }
    }
    return {
      fromYearId: run.fromYearId, fromTermId: run.fromTermId, toYearId: run.toYearId, toTermId: toYear?.terms[0]?.id ?? null,
      policy: {
        name: run.ruleSetName, version: `v${run.ruleSetVersion}`, requiresPublishedReport: true, ruleRunId: run.id,
        basis: `Recommended by promotion rule set "${label}" (configuration ${run.configHash.slice(0, 12)}), run ${run.id} on ${run.createdAt.toISOString().slice(0, 10)}. Pupils the rules could not decide are decided by named reviewers.`,
      },
      decisions,
      unresolved,
      /** Every pupil's firm-or-deferred outcome, so a client can tell an override from a REVIEW decision. */
      recommendations: results.map((row) => ({ studentId: row.studentId, studentName: row.studentName, outcome: row.outcome })),
    };
  }
}
