import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  formatPersonName,
  type CloseSickbayVisitInput, type HealthConditionInput, type HealthProfileInput, type NotifyGuardianInput,
  type SickbayMedicationInput, type SickbayVisitInput, type UpdateHealthConditionInput, type UpdateSickbayVisitInput,
} from "@schoolhub/shared";
import { TeacherScopeService } from "../../common/scope/teacher-scope.service.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { allergyConflicts, closeBlock, consentBlock } from "./health-rules.js";

export interface HealthActor {
  id: string;
  role: string | undefined;
}
/**
 * CLINICIAN: the school nurse (reads and writes). VIEWER: owner and headteacher (read-only, for
 * safeguarding and accountability). TEACHER: only the alerts flagged for teachers. Nobody else.
 */
type Level = "CLINICIAN" | "VIEWER" | "TEACHER";

const DAY_MS = 86_400_000;
const asJson = (value: unknown) => value as Prisma.InputJsonValue;
const num = (value: Prisma.Decimal | null) => (value === null ? null : Number(value));
const nameOf = (profile: { firstName: string; lastName: string; otherNames?: string | null }) => formatPersonName(profile);

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  // ---------------------------------------------------------------- access

  private async level(schoolId: string, actor: HealthActor): Promise<Level> {
    if (actor.role === "owner" || actor.role === "headteacher") return "VIEWER";
    if (actor.role === "teacher") return "TEACHER";
    if (actor.role === "staff") {
      const nurse = await this.prisma.client.staff.findFirst({
        where: { schoolId, staffType: "NURSE", isActive: true, profile: { userId: actor.id } },
        select: { id: true },
      });
      if (nurse) return "CLINICIAN";
    }
    throw new ForbiddenException("Health records are available to the school nurse and school leadership.");
  }

  private async clinician(schoolId: string, actor: HealthActor) {
    if ((await this.level(schoolId, actor)) !== "CLINICIAN") throw new ForbiddenException("Only the school nurse can record health information.");
  }

  private async reader(schoolId: string, actor: HealthActor) {
    if ((await this.level(schoolId, actor)) === "TEACHER") throw new ForbiddenException("Teachers can see medical alerts only.");
  }

  /** Audit entries name what happened and to whom, never the clinical content. */
  private audit(db: Prisma.TransactionClient | PrismaService["client"], schoolId: string, actorId: string, entityId: string, event: string, detail?: unknown, action: "UPDATE" | "HEALTH_RECORD_VIEWED" = "UPDATE") {
    return db.auditLog.create({ data: { schoolId, userId: actorId, action, entityType: action === "UPDATE" ? "HEALTH" : "STUDENT_HEALTH", entityId, newValues: asJson({ event, ...(detail ? { detail } : {}) }) } });
  }

  private async student(db: Prisma.TransactionClient | PrismaService["client"], schoolId: string, studentId: string) {
    const student = await db.student.findFirst({
      where: { id: studentId, schoolId, deletedAt: null },
      select: { id: true, admissionNumber: true, class: { select: { name: true } }, profile: { select: { firstName: true, lastName: true, otherNames: true, gender: true, dateOfBirth: true } } },
    });
    if (!student) throw new NotFoundException("Pupil not found.");
    return student;
  }

  // ---------------------------------------------------------------- overview and records

  async overview(schoolId: string, actor: HealthActor) {
    await this.reader(schoolId, actor);
    const start = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");
    const weekAhead = new Date(start.getTime() + 7 * DAY_MS);
    const [open, today, severe, followUps] = await Promise.all([
      this.prisma.client.sickbayVisit.count({ where: { schoolId, status: "OPEN" } }),
      this.prisma.client.sickbayVisit.count({ where: { schoolId, visitedAt: { gte: start } } }),
      this.prisma.client.studentHealthCondition.findMany({ where: { schoolId, isActive: true, severity: "SEVERE" }, distinct: ["studentId"], select: { studentId: true } }),
      this.prisma.client.sickbayVisit.count({ where: { schoolId, status: "CLOSED", followUpOn: { gte: start, lte: weekAhead } } }),
    ]);
    return { openVisits: open, visitsToday: today, pupilsWithSevereConditions: severe.length, followUpsThisWeek: followUps };
  }

  async studentRecord(schoolId: string, actor: HealthActor, studentId: string) {
    await this.reader(schoolId, actor);
    const student = await this.student(this.prisma.client, schoolId, studentId);
    const [profile, conditions, visits] = await Promise.all([
      this.prisma.client.studentHealthProfile.findUnique({ where: { studentId } }),
      this.prisma.client.studentHealthCondition.findMany({ where: { schoolId, studentId }, orderBy: [{ isActive: "desc" }, { createdAt: "desc" }] }),
      this.prisma.client.sickbayVisit.findMany({ where: { schoolId, studentId }, include: { medications: { orderBy: { givenAt: "asc" } } }, orderBy: { visitedAt: "desc" }, take: 20 }),
    ]);
    await this.audit(this.prisma.client, schoolId, actor.id, studentId, "RECORD_VIEWED", undefined, "HEALTH_RECORD_VIEWED");
    return {
      student: { id: student.id, name: nameOf(student.profile), admissionNumber: student.admissionNumber, className: student.class?.name ?? null, gender: student.profile.gender, dateOfBirth: student.profile.dateOfBirth },
      profile, conditions, visits: visits.map((visit) => this.present(visit)),
    };
  }

  async upsertProfile(schoolId: string, actor: HealthActor, studentId: string, input: HealthProfileInput) {
    await this.clinician(schoolId, actor);
    await this.student(this.prisma.client, schoolId, studentId);
    return this.prisma.client.$transaction(async (tx) => {
      const previous = await tx.studentHealthProfile.findUnique({ where: { studentId } });
      const consentChanged = !previous || previous.consentFirstAid !== input.consentFirstAid || previous.consentReferral !== input.consentReferral;
      const data = {
        bloodGroup: input.bloodGroup ?? null, physicianName: input.physicianName || null, physicianPhone: input.physicianPhone || null,
        consentFirstAid: input.consentFirstAid, consentReferral: input.consentReferral, notes: input.notes || null, updatedById: actor.id,
        ...(consentChanged ? { consentRecordedAt: new Date(), consentRecordedById: actor.id } : {}),
      };
      const saved = await tx.studentHealthProfile.upsert({ where: { studentId }, create: { schoolId, studentId, ...data }, update: data });
      await this.audit(tx, schoolId, actor.id, studentId, "PROFILE_SAVED", { consentChanged });
      return saved;
    });
  }

  async addCondition(schoolId: string, actor: HealthActor, studentId: string, input: HealthConditionInput) {
    await this.clinician(schoolId, actor);
    await this.student(this.prisma.client, schoolId, studentId);
    return this.prisma.client.$transaction(async (tx) => {
      const duplicate = await tx.studentHealthCondition.findFirst({
        where: { schoolId, studentId, kind: input.kind, isActive: true, name: { equals: input.name, mode: "insensitive" } }, select: { id: true },
      });
      if (duplicate) throw new ConflictException("That is already recorded as active for this pupil.");
      const created = await tx.studentHealthCondition.create({
        data: { schoolId, studentId, kind: input.kind, name: input.name, severity: input.severity, actionPlan: input.actionPlan || null, showToTeachers: input.showToTeachers, recordedById: actor.id },
      });
      await this.audit(tx, schoolId, actor.id, studentId, "CONDITION_ADDED", { kind: input.kind, severity: input.severity });
      return created;
    });
  }

  async updateCondition(schoolId: string, actor: HealthActor, id: string, input: UpdateHealthConditionInput) {
    await this.clinician(schoolId, actor);
    return this.prisma.client.$transaction(async (tx) => {
      const current = await tx.studentHealthCondition.findFirst({ where: { id, schoolId } });
      if (!current) throw new NotFoundException("Health condition not found.");
      if (!current.isActive) throw new ConflictException("An ended condition cannot be changed.");
      const updated = await tx.studentHealthCondition.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}), ...(input.severity !== undefined ? { severity: input.severity } : {}),
          ...(input.actionPlan !== undefined ? { actionPlan: input.actionPlan || null } : {}),
          ...(input.showToTeachers !== undefined ? { showToTeachers: input.showToTeachers } : {}),
          ...(input.end ? { isActive: false, endedAt: new Date() } : {}),
        },
      });
      await this.audit(tx, schoolId, actor.id, current.studentId, input.end ? "CONDITION_ENDED" : "CONDITION_UPDATED", { conditionId: id });
      return updated;
    });
  }

  /**
   * The alerts a teacher needs to keep a pupil safe: only conditions the nurse flagged for
   * teachers, only for classes the teacher teaches. No clinical notes, visits or consent.
   */
  async alerts(schoolId: string, actor: HealthActor, classId?: string) {
    const level = await this.level(schoolId, actor);
    let classIds: string[] | null = null;
    if (level === "TEACHER") {
      const taught = await this.teacherScope.getTaughtClassIds(schoolId, actor.id);
      if (classId && !taught.includes(classId)) throw new ForbiddenException("You do not teach that class.");
      classIds = classId ? [classId] : taught;
      if (!classIds.length) return [];
    } else if (classId) {
      classIds = [classId];
    }
    const rows = await this.prisma.client.studentHealthCondition.findMany({
      where: { schoolId, isActive: true, showToTeachers: true, student: { deletedAt: null, status: "ACTIVE", ...(classIds ? { classId: { in: classIds } } : {}) } },
      select: {
        id: true, kind: true, name: true, severity: true, actionPlan: true,
        student: { select: { id: true, admissionNumber: true, class: { select: { name: true } }, profile: { select: { firstName: true, lastName: true, otherNames: true } } } },
      },
      orderBy: [{ severity: "desc" }, { name: "asc" }],
      take: 1000,
    });
    const byStudent = new Map<string, { studentId: string; name: string; admissionNumber: string | null; className: string | null; conditions: { id: string; kind: string; name: string; severity: string; actionPlan: string | null }[] }>();
    for (const row of rows) {
      const entry = byStudent.get(row.student.id) ?? { studentId: row.student.id, name: nameOf(row.student.profile), admissionNumber: row.student.admissionNumber, className: row.student.class?.name ?? null, conditions: [] };
      entry.conditions.push({ id: row.id, kind: row.kind, name: row.name, severity: row.severity, actionPlan: row.actionPlan });
      byStudent.set(row.student.id, entry);
    }
    return [...byStudent.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  // ---------------------------------------------------------------- sickbay visits

  private present<T extends { temperatureC: Prisma.Decimal | null; weightKg: Prisma.Decimal | null }>(visit: T) {
    return { ...visit, temperatureC: num(visit.temperatureC), weightKg: num(visit.weightKg) };
  }

  async listVisits(schoolId: string, actor: HealthActor, query: { status?: "OPEN" | "CLOSED"; studentId?: string; date?: string }) {
    await this.reader(schoolId, actor);
    const day = query.date ? new Date(`${query.date}T00:00:00.000Z`) : null;
    const rows = await this.prisma.client.sickbayVisit.findMany({
      where: {
        schoolId, ...(query.status ? { status: query.status } : {}), ...(query.studentId ? { studentId: query.studentId } : {}),
        ...(day ? { visitedAt: { gte: day, lt: new Date(day.getTime() + DAY_MS) } } : {}),
      },
      include: {
        medications: { orderBy: { givenAt: "asc" } },
        student: { select: { admissionNumber: true, class: { select: { name: true } }, profile: { select: { firstName: true, lastName: true, otherNames: true } } } },
      },
      orderBy: { visitedAt: "desc" },
      take: 100,
    });
    return rows.map(({ student, ...visit }) => ({ ...this.present(visit), studentName: nameOf(student.profile), admissionNumber: student.admissionNumber, className: student.class?.name ?? null }));
  }

  async createVisit(schoolId: string, actor: HealthActor, input: SickbayVisitInput) {
    await this.clinician(schoolId, actor);
    const visitedAt = input.visitedAt ? new Date(input.visitedAt) : new Date();
    if (visitedAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException("A visit cannot be in the future.");
    await this.student(this.prisma.client, schoolId, input.studentId);
    return this.prisma.client.$transaction(async (tx) => {
      const created = await tx.sickbayVisit.create({
        data: {
          schoolId, studentId: input.studentId, visitedAt, complaint: input.complaint, symptoms: input.symptoms || null,
          temperatureC: input.temperatureC ?? null, pulseBpm: input.pulseBpm ?? null, weightKg: input.weightKg ?? null, attendedById: actor.id,
        },
      });
      await this.audit(tx, schoolId, actor.id, created.id, "VISIT_OPENED", { studentId: input.studentId });
      return this.present(created);
    });
  }

  private async openVisit(tx: Prisma.TransactionClient, schoolId: string, id: string) {
    const visit = await tx.sickbayVisit.findFirst({ where: { id, schoolId } });
    if (!visit) throw new NotFoundException("Sickbay visit not found.");
    if (visit.status !== "OPEN") throw new ConflictException("A closed visit is part of the permanent record and cannot be changed.");
    return visit;
  }

  async updateVisit(schoolId: string, actor: HealthActor, id: string, input: UpdateSickbayVisitInput) {
    await this.clinician(schoolId, actor);
    return this.prisma.client.$transaction(async (tx) => {
      await this.openVisit(tx, schoolId, id);
      const updated = await tx.sickbayVisit.update({
        where: { id },
        data: {
          ...(input.symptoms !== undefined ? { symptoms: input.symptoms || null } : {}), ...(input.assessment !== undefined ? { assessment: input.assessment || null } : {}),
          ...(input.treatment !== undefined ? { treatment: input.treatment || null } : {}), ...(input.temperatureC !== undefined ? { temperatureC: input.temperatureC } : {}),
          ...(input.pulseBpm !== undefined ? { pulseBpm: input.pulseBpm } : {}), ...(input.weightKg !== undefined ? { weightKg: input.weightKg } : {}),
        },
      });
      await this.audit(tx, schoolId, actor.id, id, "VISIT_UPDATED");
      return this.present(updated);
    });
  }

  /** Records a dose. A recorded allergy or missing first-aid consent blocks it unless a reason is given. */
  async addMedication(schoolId: string, actor: HealthActor, id: string, input: SickbayMedicationInput) {
    await this.clinician(schoolId, actor);
    return this.prisma.client.$transaction(async (tx) => {
      const visit = await this.openVisit(tx, schoolId, id);
      const [conditions, profile] = await Promise.all([
        tx.studentHealthCondition.findMany({ where: { schoolId, studentId: visit.studentId, isActive: true }, select: { kind: true, name: true, isActive: true } }),
        tx.studentHealthProfile.findUnique({ where: { studentId: visit.studentId }, select: { consentFirstAid: true, consentReferral: true } }),
      ]);
      const allergies = allergyConflicts(input.drugName, conditions);
      const problems = [...(allergies.length ? [`Recorded allergy: ${allergies.join(", ")}.`] : []), ...(consentBlock(profile) ? [consentBlock(profile)!] : [])];
      if (problems.length && !input.overrideReason) {
        throw new ConflictException(`${problems.join(" ")} Give a reason to override, or do not give this medication.`);
      }
      const dose = await tx.sickbayMedication.create({
        data: { visitId: id, drugName: input.drugName, dose: input.dose, route: input.route || null, givenById: actor.id, overrideReason: problems.length ? input.overrideReason! : null },
      });
      await this.audit(tx, schoolId, actor.id, id, problems.length ? "MEDICATION_GIVEN_WITH_OVERRIDE" : "MEDICATION_GIVEN", { medicationId: dose.id, overridden: problems.length > 0 });
      return dose;
    });
  }

  async notifyGuardian(schoolId: string, actor: HealthActor, id: string, input: NotifyGuardianInput) {
    await this.clinician(schoolId, actor);
    return this.prisma.client.$transaction(async (tx) => {
      await this.openVisit(tx, schoolId, id);
      const updated = await tx.sickbayVisit.update({ where: { id }, data: { guardianNotifiedAt: new Date(), guardianNotifiedById: actor.id, guardianNotifiedVia: input.via } });
      await this.audit(tx, schoolId, actor.id, id, "GUARDIAN_NOTIFIED", { via: input.via });
      return this.present(updated);
    });
  }

  async closeVisit(schoolId: string, actor: HealthActor, id: string, input: CloseSickbayVisitInput) {
    await this.clinician(schoolId, actor);
    return this.prisma.client.$transaction(async (tx) => {
      const visit = await this.openVisit(tx, schoolId, id);
      const profile = await tx.studentHealthProfile.findUnique({ where: { studentId: visit.studentId }, select: { consentFirstAid: true, consentReferral: true } });
      const blocked = closeBlock(input.outcome, visit, profile);
      if (blocked) throw new ConflictException(blocked);
      const closed = await tx.sickbayVisit.updateMany({
        where: { id, schoolId, status: "OPEN" },
        data: { status: "CLOSED", outcome: input.outcome, closedAt: new Date(), closedById: actor.id, followUpOn: input.followUpOn ? new Date(`${input.followUpOn}T00:00:00.000Z`) : null },
      });
      if (!closed.count) throw new ConflictException("This visit was just closed by someone else.");
      await this.audit(tx, schoolId, actor.id, id, "VISIT_CLOSED", { outcome: input.outcome });
      return this.present(await tx.sickbayVisit.findUniqueOrThrow({ where: { id } }));
    });
  }
}
