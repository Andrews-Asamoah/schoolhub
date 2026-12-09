import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  formatPersonName,
  type CancelExeatInput, type DecideExeatInput, type DormitoryInput, type EndPlacementInput, type ExeatRequestInput,
  type PlacementInput, type ReturnExeatInput, type RollCallInput, type RollCallSheetQuery, type SignOutExeatInput,
  type UpdateDormitoryInput,
} from "@schoolhub/shared";
import { TeacherScopeService } from "../../common/scope/teacher-scope.service.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import {
  LIVE_EXEAT_STATUSES, canTransition, genderBlock, hasBed, isOverdue, rollCallProblems, suggestedRollCallStatus, windowsOverlap,
} from "./boarding-rules.js";

export interface BoardingActor {
  id: string;
  role: string | undefined;
}
interface Access {
  manager: boolean;
  /** Dormitories a teacher-warden may act on; ignored for managers. */
  dormitoryIds: string[];
}

const MANAGERS = ["owner", "admin", "headteacher"];
/** Roll-call sessions are judged at these UTC hours (Ghana observes GMT year-round). */
const SESSION_HOUR = { MORNING: 6, EVENING: 18, NIGHT: 21 } as const;
const DAY_MS = 86_400_000;

const asDay = (value: string) => new Date(`${value}T00:00:00.000Z`);
const isoDay = (value: Date) => value.toISOString().slice(0, 10);
const todayUtc = () => asDay(isoDay(new Date()));
const asJson = (value: unknown) => value as Prisma.InputJsonValue;
const coversDate = (date: Date): Prisma.ResidencyPlacementWhereInput => ({
  effectiveFrom: { lte: date },
  OR: [{ effectiveTo: null }, { effectiveTo: { gte: date } }],
});

@Injectable()
export class BoardingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  // ---------------------------------------------------------------- access

  private async access(schoolId: string, actor: BoardingActor): Promise<Access> {
    if (actor.role && MANAGERS.includes(actor.role)) return { manager: true, dormitoryIds: [] };
    if (actor.role !== "teacher") throw new ForbiddenException("Boarding is available to school managers and dormitory wardens.");
    const { teacherId } = await this.teacherScope.getAssignments(schoolId, actor.id);
    const rows = teacherId
      ? await this.prisma.client.dormitory.findMany({ where: { schoolId, wardenTeacherId: teacherId, isActive: true }, select: { id: true } })
      : [];
    if (!rows.length) throw new ForbiddenException("You are not the warden of any dormitory.");
    return { manager: false, dormitoryIds: rows.map((row) => row.id) };
  }

  private assertManager(access: Access) {
    if (!access.manager) throw new ForbiddenException("Only a school manager can do this.");
  }

  private assertDormitory(access: Access, dormitoryId: string | null | undefined) {
    if (access.manager) return;
    if (!dormitoryId || !access.dormitoryIds.includes(dormitoryId)) throw new ForbiddenException("You are not the warden of this dormitory.");
  }

  private async lock(tx: Prisma.TransactionClient, schoolId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${schoolId}), hashtext('boarding'))`;
  }

  private async audit(tx: Prisma.TransactionClient, schoolId: string, actorId: string, id: string, event: string, detail: unknown) {
    await tx.auditLog.create({ data: { schoolId, userId: actorId, action: "UPDATE", entityType: "BOARDING", entityId: id, newValues: asJson({ event, detail }) } });
  }

  // ---------------------------------------------------------------- dormitories

  private async occupancy(db: Prisma.TransactionClient | PrismaService["client"], schoolId: string, date: Date, excludeStudentId?: string) {
    const rows = await db.residencyPlacement.groupBy({
      by: ["dormitoryId"],
      where: { schoolId, dormitoryId: { not: null }, ...(excludeStudentId ? { studentId: { not: excludeStudentId } } : {}), ...coversDate(date) },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.dormitoryId!, row._count._all]));
  }

  async listDormitories(schoolId: string, actor: BoardingActor) {
    const access = await this.access(schoolId, actor);
    const [rows, occupied] = await Promise.all([
      this.prisma.client.dormitory.findMany({
        where: { schoolId, ...(access.manager ? {} : { id: { in: access.dormitoryIds } }) },
        include: { wardenTeacher: { select: { id: true, firstName: true, lastName: true, profile: { select: { firstName: true, lastName: true } } } } },
        orderBy: { name: "asc" },
      }),
      this.occupancy(this.prisma.client, schoolId, todayUtc()),
    ]);
    return rows.map(({ wardenTeacher, ...row }) => ({
      ...row,
      occupied: occupied.get(row.id) ?? 0,
      wardenName: wardenTeacher ? formatPersonName(wardenTeacher.profile ?? { firstName: wardenTeacher.firstName ?? "", lastName: wardenTeacher.lastName ?? "" }) : null,
    }));
  }

  private async assertWardenInSchool(db: Prisma.TransactionClient | PrismaService["client"], schoolId: string, teacherId: string | null | undefined) {
    if (!teacherId) return;
    if (!(await db.teacher.count({ where: { id: teacherId, schoolId, deletedAt: null } }))) throw new BadRequestException("The chosen warden is not a teacher at this school.");
  }

  async createDormitory(schoolId: string, actor: BoardingActor, input: DormitoryInput) {
    this.assertManager(await this.access(schoolId, actor));
    await this.assertWardenInSchool(this.prisma.client, schoolId, input.wardenTeacherId);
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const created = await tx.dormitory.create({
          data: { schoolId, name: input.name, gender: input.gender, capacity: input.capacity, wardenTeacherId: input.wardenTeacherId ?? null, notes: input.notes || null },
        });
        await this.audit(tx, schoolId, actor.id, created.id, "DORMITORY_CREATED", { name: created.name, capacity: created.capacity });
        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("A dormitory with that name already exists.");
      throw error;
    }
  }

  async updateDormitory(schoolId: string, actor: BoardingActor, id: string, input: UpdateDormitoryInput) {
    this.assertManager(await this.access(schoolId, actor));
    await this.assertWardenInSchool(this.prisma.client, schoolId, input.wardenTeacherId);
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        await this.lock(tx, schoolId);
        const current = await tx.dormitory.findFirst({ where: { id, schoolId } });
        if (!current) throw new NotFoundException("Dormitory not found.");
        const residents = (await this.occupancy(tx, schoolId, todayUtc())).get(id) ?? 0;
        if (input.capacity !== undefined && input.capacity < residents) throw new ConflictException(`${residents} pupils live here now; capacity cannot be below that.`);
        if (input.isActive === false && residents > 0) throw new ConflictException("Move the current residents out before deactivating this dormitory.");
        if (input.gender && input.gender !== current.gender && residents > 0) throw new ConflictException("The dormitory's gender cannot change while pupils live in it.");
        const updated = await tx.dormitory.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}), ...(input.gender !== undefined ? { gender: input.gender } : {}),
            ...(input.capacity !== undefined ? { capacity: input.capacity } : {}), ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.wardenTeacherId !== undefined ? { wardenTeacherId: input.wardenTeacherId } : {}),
            ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
          },
        });
        await this.audit(tx, schoolId, actor.id, id, "DORMITORY_UPDATED", input);
        return updated;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("A dormitory with that name already exists.");
      throw error;
    }
  }

  // ---------------------------------------------------------------- residency

  async residents(schoolId: string, actor: BoardingActor, query: { dormitoryId?: string; date?: string }) {
    const access = await this.access(schoolId, actor);
    if (query.dormitoryId) this.assertDormitory(access, query.dormitoryId);
    const date = query.date ? asDay(query.date) : todayUtc();
    const rows = await this.prisma.client.residencyPlacement.findMany({
      where: {
        schoolId, type: "BOARDER", ...coversDate(date),
        dormitoryId: query.dormitoryId ?? (access.manager ? { not: null } : { in: access.dormitoryIds }),
      },
      include: {
        dormitory: { select: { name: true } },
        student: { select: { id: true, admissionNumber: true, class: { select: { name: true } }, profile: { select: { firstName: true, lastName: true, otherNames: true } } } },
      },
      orderBy: [{ dormitoryId: "asc" }, { effectiveFrom: "asc" }],
      take: 2000,
    });
    return rows.map((row) => ({
      placementId: row.id, studentId: row.studentId, name: formatPersonName(row.student.profile), admissionNumber: row.student.admissionNumber,
      className: row.student.class?.name ?? null, dormitoryId: row.dormitoryId, dormitoryName: row.dormitory?.name ?? null,
      bedLabel: row.bedLabel, effectiveFrom: isoDay(row.effectiveFrom),
    }));
  }

  async history(schoolId: string, actor: BoardingActor, studentId: string) {
    const access = await this.access(schoolId, actor);
    const rows = await this.prisma.client.residencyPlacement.findMany({
      where: { schoolId, studentId }, include: { dormitory: { select: { name: true } } }, orderBy: { effectiveFrom: "desc" },
    });
    if (!access.manager && !rows.some((row) => row.dormitoryId && access.dormitoryIds.includes(row.dormitoryId))) throw new ForbiddenException("You are not the warden of this pupil's dormitory.");
    return rows.map((row) => ({
      id: row.id, type: row.type, dormitoryName: row.dormitory?.name ?? null, bedLabel: row.bedLabel, notes: row.notes,
      effectiveFrom: isoDay(row.effectiveFrom), effectiveTo: row.effectiveTo ? isoDay(row.effectiveTo) : null,
    }));
  }

  /** Places a pupil (or marks them as a day pupil), ending any open placement the day before. */
  async place(schoolId: string, actor: BoardingActor, input: PlacementInput) {
    this.assertManager(await this.access(schoolId, actor));
    const from = asDay(input.effectiveFrom);
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const student = await tx.student.findFirst({
        where: { id: input.studentId, schoolId, status: "ACTIVE", deletedAt: null }, select: { id: true, profile: { select: { gender: true } } },
      });
      if (!student) throw new NotFoundException("Active pupil not found.");
      const open = await tx.residencyPlacement.findFirst({ where: { studentId: student.id, effectiveTo: null } });
      if (open && open.effectiveFrom >= from) throw new ConflictException(`The pupil's current placement began on ${isoDay(open.effectiveFrom)}. Choose a later date.`);

      if (input.type === "BOARDER") {
        const dormitory = await tx.dormitory.findFirst({ where: { id: input.dormitoryId!, schoolId, isActive: true } });
        if (!dormitory) throw new NotFoundException("Active dormitory not found.");
        const blocked = genderBlock(dormitory.gender, student.profile.gender);
        if (blocked) throw new ConflictException(blocked);
        const occupants = (await this.occupancy(tx, schoolId, from, student.id)).get(dormitory.id) ?? 0;
        if (!hasBed(dormitory.capacity, occupants)) throw new ConflictException(`${dormitory.name} is full (${occupants} of ${dormitory.capacity}).`);
        if (input.bedLabel) {
          const taken = await tx.residencyPlacement.count({ where: { dormitoryId: dormitory.id, bedLabel: input.bedLabel, studentId: { not: student.id }, ...coversDate(from) } });
          if (taken) throw new ConflictException(`Bed ${input.bedLabel} in ${dormitory.name} is already taken.`);
        }
      }

      if (open) await tx.residencyPlacement.update({ where: { id: open.id }, data: { effectiveTo: new Date(from.getTime() - DAY_MS) } });
      const created = await tx.residencyPlacement.create({
        data: {
          schoolId, studentId: student.id, type: input.type, dormitoryId: input.type === "BOARDER" ? input.dormitoryId! : null,
          bedLabel: input.bedLabel || null, effectiveFrom: from, notes: input.notes || null, createdById: actor.id,
        },
      });
      await this.audit(tx, schoolId, actor.id, created.id, "PLACEMENT_CREATED", { studentId: student.id, type: input.type, dormitoryId: created.dormitoryId, from: input.effectiveFrom });
      return created;
    });
  }

  async endPlacement(schoolId: string, actor: BoardingActor, id: string, input: EndPlacementInput) {
    this.assertManager(await this.access(schoolId, actor));
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const placement = await tx.residencyPlacement.findFirst({ where: { id, schoolId } });
      if (!placement) throw new NotFoundException("Placement not found.");
      if (placement.effectiveTo) throw new ConflictException("This placement has already ended.");
      const to = asDay(input.effectiveTo);
      if (to < placement.effectiveFrom) throw new BadRequestException("A placement cannot end before it began.");
      const away = await tx.boardingExeat.count({ where: { studentId: placement.studentId, status: "SIGNED_OUT" } });
      if (away) throw new ConflictException("The pupil is signed out on leave. Record their return first.");
      const updated = await tx.residencyPlacement.update({ where: { id }, data: { effectiveTo: to } });
      await this.audit(tx, schoolId, actor.id, id, "PLACEMENT_ENDED", { studentId: placement.studentId, to: input.effectiveTo });
      return updated;
    });
  }

  // ---------------------------------------------------------------- exeats

  private async currentDormitoryId(db: Prisma.TransactionClient | PrismaService["client"], studentId: string, date: Date) {
    const placement = await db.residencyPlacement.findFirst({ where: { studentId, type: "BOARDER", ...coversDate(date) }, select: { dormitoryId: true } });
    return placement?.dormitoryId ?? null;
  }

  async listExeats(schoolId: string, actor: BoardingActor, query: { status?: string; overdueOnly?: boolean }) {
    const access = await this.access(schoolId, actor);
    const today = todayUtc();
    const rows = await this.prisma.client.boardingExeat.findMany({
      where: {
        schoolId, ...(query.status ? { status: query.status as never } : {}),
        ...(query.overdueOnly ? { status: "SIGNED_OUT", expectedReturnAt: { lt: new Date() } } : {}),
        ...(access.manager ? {} : { student: { residencyPlacements: { some: { dormitoryId: { in: access.dormitoryIds }, ...coversDate(today) } } } }),
      },
      include: {
        student: { select: { admissionNumber: true, profile: { select: { firstName: true, lastName: true, otherNames: true } }, residencyPlacements: { where: { type: "BOARDER", ...coversDate(today) }, select: { dormitory: { select: { name: true } } }, take: 1 } } },
      },
      orderBy: { departAt: "desc" },
      take: 200,
    });
    const now = new Date();
    return rows.map(({ student, ...row }) => ({
      ...row, studentName: formatPersonName(student.profile), admissionNumber: student.admissionNumber,
      dormitoryName: student.residencyPlacements[0]?.dormitory?.name ?? null, overdue: isOverdue(row, now),
    }));
  }

  async requestExeat(schoolId: string, actor: BoardingActor, input: ExeatRequestInput) {
    const access = await this.access(schoolId, actor);
    const departAt = new Date(input.departAt);
    const returnAt = new Date(input.expectedReturnAt);
    if (departAt.getTime() < Date.now() - DAY_MS) throw new BadRequestException("The departure is more than a day in the past.");
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const dormitoryId = await this.currentDormitoryId(tx, input.studentId, asDay(isoDay(departAt)));
      if (!dormitoryId) throw new ConflictException("Only a pupil who boards on the departure date can have an exeat.");
      this.assertDormitory(access, dormitoryId);
      const live = await tx.boardingExeat.findMany({ where: { studentId: input.studentId, status: { in: LIVE_EXEAT_STATUSES } }, select: { departAt: true, expectedReturnAt: true } });
      if (live.some((row) => windowsOverlap(row, { departAt, expectedReturnAt: returnAt }))) throw new ConflictException("The pupil already has leave overlapping these times.");
      const created = await tx.boardingExeat.create({
        data: { schoolId, studentId: input.studentId, type: input.type, reason: input.reason, departAt, expectedReturnAt: returnAt, requestedById: actor.id },
      });
      await this.audit(tx, schoolId, actor.id, created.id, "EXEAT_REQUESTED", { studentId: input.studentId, type: input.type });
      return created;
    });
  }

  /** Moves an exeat along its workflow with an optimistic status guard, so a double click is harmless. */
  private async moveExeat(
    schoolId: string, actor: BoardingActor, id: string, to: Parameters<typeof canTransition>[1], event: string,
    data: (now: Date) => Prisma.BoardingExeatUncheckedUpdateManyInput, guard?: (exeat: { requestedById: string; expectedReturnAt: Date }, now: Date) => void,
  ) {
    const access = await this.access(schoolId, actor);
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const exeat = await tx.boardingExeat.findFirst({ where: { id, schoolId } });
      if (!exeat) throw new NotFoundException("Exeat not found.");
      this.assertDormitory(access, await this.currentDormitoryId(tx, exeat.studentId, asDay(isoDay(new Date()))) ?? (await this.currentDormitoryId(tx, exeat.studentId, asDay(isoDay(exeat.departAt)))));
      if (!canTransition(exeat.status, to)) throw new ConflictException(`An exeat that is ${exeat.status.toLowerCase().replace("_", " ")} cannot become ${to.toLowerCase().replace("_", " ")}.`);
      const now = new Date();
      guard?.(exeat, now);
      const moved = await tx.boardingExeat.updateMany({ where: { id, schoolId, status: exeat.status }, data: { ...data(now), status: to } });
      if (!moved.count) throw new ConflictException("This exeat was just changed by someone else. Refresh and try again.");
      await this.audit(tx, schoolId, actor.id, id, event, { from: exeat.status, to });
      return tx.boardingExeat.findUniqueOrThrow({ where: { id } });
    });
  }

  decide(schoolId: string, actor: BoardingActor, id: string, input: DecideExeatInput) {
    return this.moveExeat(
      schoolId, actor, id, input.approve ? "APPROVED" : "REJECTED", input.approve ? "EXEAT_APPROVED" : "EXEAT_REJECTED",
      (now) => ({ decidedById: actor.id, decidedAt: now, decisionNote: input.note || null }),
      (exeat) => {
        // A second person decides, except that the owner or headteacher may decide their own request.
        if (exeat.requestedById === actor.id && actor.role !== "owner" && actor.role !== "headteacher") {
          throw new ForbiddenException("Another person must decide a request you made.");
        }
      },
    );
  }

  signOut(schoolId: string, actor: BoardingActor, id: string, input: SignOutExeatInput) {
    return this.moveExeat(
      schoolId, actor, id, "SIGNED_OUT", "EXEAT_SIGNED_OUT",
      (now) => ({ signedOutAt: now, signedOutById: actor.id, guardianConfirmedAt: now, escortName: input.escortName ?? null, escortPhone: input.escortPhone ?? null }),
      (exeat, now) => {
        if (exeat.expectedReturnAt < now) throw new ConflictException("The approved leave window has already ended. Request a new exeat.");
      },
    );
  }

  markReturned(schoolId: string, actor: BoardingActor, id: string, input: ReturnExeatInput) {
    return this.moveExeat(schoolId, actor, id, "RETURNED", "EXEAT_RETURNED", (now) => ({ returnedAt: now, receivedById: actor.id, returnNote: input.note || null }));
  }

  cancel(schoolId: string, actor: BoardingActor, id: string, input: CancelExeatInput) {
    return this.moveExeat(schoolId, actor, id, "CANCELLED", "EXEAT_CANCELLED", (now) => ({ decidedAt: now, decisionNote: `Cancelled: ${input.reason}` }));
  }

  // ---------------------------------------------------------------- roll call

  private async sheetResidents(db: Prisma.TransactionClient | PrismaService["client"], schoolId: string, dormitoryId: string, date: Date) {
    return db.residencyPlacement.findMany({
      where: { schoolId, dormitoryId, type: "BOARDER", ...coversDate(date) },
      select: { studentId: true, bedLabel: true, student: { select: { admissionNumber: true, profile: { select: { firstName: true, lastName: true, otherNames: true } } } } },
      orderBy: { student: { profile: { lastName: "asc" } } },
    });
  }

  async rollCallSheet(schoolId: string, actor: BoardingActor, query: RollCallSheetQuery) {
    const access = await this.access(schoolId, actor);
    this.assertDormitory(access, query.dormitoryId);
    const date = asDay(query.date);
    if (date > todayUtc()) throw new BadRequestException("A roll call cannot be taken for a future date.");
    const dormitory = await this.prisma.client.dormitory.findFirst({ where: { id: query.dormitoryId, schoolId }, select: { id: true, name: true } });
    if (!dormitory) throw new NotFoundException("Dormitory not found.");
    const residents = await this.sheetResidents(this.prisma.client, schoolId, dormitory.id, date);
    const at = new Date(date.getTime() + SESSION_HOUR[query.session] * 3_600_000);
    const [exeats, taken] = await Promise.all([
      this.prisma.client.boardingExeat.findMany({
        where: { schoolId, studentId: { in: residents.map((row) => row.studentId) }, status: { in: ["SIGNED_OUT", "RETURNED"] }, signedOutAt: { lte: at } },
        select: { studentId: true, status: true, signedOutAt: true, returnedAt: true },
      }),
      this.prisma.client.boardingRollCall.findUnique({
        where: { dormitoryId_date_session: { dormitoryId: dormitory.id, date, session: query.session } },
        include: { entries: { select: { studentId: true, status: true, note: true } } },
      }),
    ]);
    const entries = new Map((taken?.entries ?? []).map((entry) => [entry.studentId, entry]));
    return {
      dormitory, date: query.date, session: query.session,
      taken: taken ? { takenAt: taken.takenAt, notes: taken.notes } : null,
      residents: residents.map((row) => ({
        studentId: row.studentId, name: formatPersonName(row.student.profile), admissionNumber: row.student.admissionNumber, bedLabel: row.bedLabel,
        // A pupil on leave is the only thing we can expect; presence must be observed by a person.
        suggested: suggestedRollCallStatus(exeats.filter((exeat) => exeat.studentId === row.studentId).map((exeat) => ({ ...exeat, status: exeat.status as never })), at),
        recorded: entries.get(row.studentId) ?? null,
      })),
    };
  }

  async saveRollCall(schoolId: string, actor: BoardingActor, input: RollCallInput) {
    const access = await this.access(schoolId, actor);
    this.assertDormitory(access, input.dormitoryId);
    const date = asDay(input.date);
    const today = todayUtc();
    if (date > today) throw new BadRequestException("A roll call cannot be taken for a future date.");
    if (!access.manager && today.getTime() - date.getTime() > 7 * DAY_MS) throw new ForbiddenException("Wardens can record roll calls for the last 7 days; ask a manager for older ones.");
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const dormitory = await tx.dormitory.findFirst({ where: { id: input.dormitoryId, schoolId }, select: { id: true, name: true } });
      if (!dormitory) throw new NotFoundException("Dormitory not found.");
      const residents = await this.sheetResidents(tx, schoolId, dormitory.id, date);
      const problems = rollCallProblems(residents.map((row) => row.studentId), input.entries.map((entry) => entry.studentId));
      if (problems.missing.length || problems.unexpected.length || problems.duplicates.length) {
        throw new ConflictException(`Account for every resident exactly once (${problems.missing.length} missing, ${problems.unexpected.length} not resident, ${problems.duplicates.length} repeated).`);
      }
      const existing = await tx.boardingRollCall.findUnique({ where: { dormitoryId_date_session: { dormitoryId: dormitory.id, date, session: input.session } }, select: { id: true } });
      if (existing) await tx.boardingRollCallEntry.deleteMany({ where: { rollCallId: existing.id } });
      const call = existing
        ? await tx.boardingRollCall.update({ where: { id: existing.id }, data: { takenById: actor.id, takenAt: new Date(), notes: input.notes || null } })
        : await tx.boardingRollCall.create({ data: { schoolId, dormitoryId: dormitory.id, date, session: input.session, takenById: actor.id, notes: input.notes || null } });
      await tx.boardingRollCallEntry.createMany({ data: input.entries.map((entry) => ({ rollCallId: call.id, studentId: entry.studentId, status: entry.status, note: entry.note || null })) });
      const absent = input.entries.filter((entry) => entry.status === "ABSENT").map((entry) => entry.studentId);
      await this.audit(tx, schoolId, actor.id, call.id, existing ? "ROLL_CALL_AMENDED" : "ROLL_CALL_TAKEN", { dormitory: dormitory.name, date: input.date, session: input.session, absent: absent.length });
      return { id: call.id, residents: residents.length, absent };
    });
  }

  // ---------------------------------------------------------------- overview

  async overview(schoolId: string, actor: BoardingActor) {
    const access = await this.access(schoolId, actor);
    const today = todayUtc();
    const dormFilter = access.manager ? {} : { id: { in: access.dormitoryIds } };
    const studentFilter = access.manager ? {} : { student: { residencyPlacements: { some: { dormitoryId: { in: access.dormitoryIds }, ...coversDate(today) } } } };
    const [dorms, occupied, exeats, overdue, calls] = await Promise.all([
      this.prisma.client.dormitory.findMany({ where: { schoolId, isActive: true, ...dormFilter }, select: { id: true, capacity: true } }),
      this.occupancy(this.prisma.client, schoolId, today),
      this.prisma.client.boardingExeat.groupBy({ by: ["status"], where: { schoolId, status: { in: ["REQUESTED", "APPROVED", "SIGNED_OUT"] }, ...studentFilter }, _count: { _all: true } }),
      this.prisma.client.boardingExeat.count({ where: { schoolId, status: "SIGNED_OUT", expectedReturnAt: { lt: new Date() }, ...studentFilter } }),
      this.prisma.client.boardingRollCall.findMany({
        where: { schoolId, date: today, ...(access.manager ? {} : { dormitoryId: { in: access.dormitoryIds } }) },
        select: { session: true, dormitoryId: true, entries: { where: { status: "ABSENT" }, select: { studentId: true } } },
      }),
    ]);
    const count = (status: string) => exeats.find((row) => row.status === status)?._count._all ?? 0;
    return {
      dormitories: dorms.length, capacity: dorms.reduce((sum, row) => sum + row.capacity, 0),
      boarders: dorms.reduce((sum, row) => sum + (occupied.get(row.id) ?? 0), 0),
      exeats: { requested: count("REQUESTED"), approved: count("APPROVED"), signedOut: count("SIGNED_OUT"), overdue },
      rollCallsToday: calls.length, absentToday: calls.reduce((sum, call) => sum + call.entries.length, 0),
    };
  }
}
