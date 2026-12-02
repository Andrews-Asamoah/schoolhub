import { formatPersonName } from "@schoolhub/shared";
import { Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service.js";
import { TeacherScopeService } from "../../common/scope/teacher-scope.service.js";
import { ReportVersionService } from "./report-version.service.js";

export const ARCHIVE_DEFAULT_PAGE_SIZE = 25;
export const ARCHIVE_MAX_PAGE_SIZE = 50;

export interface ArchiveQuery {
  page: number;
  pageSize: number;
  academicYearId?: string;
  termId?: string;
  /** The class the pupil was in when the report was issued. */
  classId?: string;
  departmentId?: string;
  classIds?: string[];
  /** Name or admission number; every word must match one of them. */
  q?: string;
}

/**
 * The published report cards a person may see. Owners, administrators and the headteacher see every
 * pupil's; a teacher sees pupils who are currently enrolled in a class they teach, for every year the
 * pupil has a published report. Pass the teacher's class ids as `scopeClassIds`, or null for no limit.
 * The same filter is used for the list and for each PDF request, so the two can never disagree.
 */
export function archiveWhere(schoolId: string, query: Partial<ArchiveQuery>, scopeClassIds: string[] | null): Prisma.ReportCardWhereInput {
  const words = (query.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 5);
  const contains = (value: string) => ({ contains: value, mode: "insensitive" as const });
  return {
    publishedAt: { not: null },
    set: {
      schoolId, status: "PUBLISHED",
      ...(query.academicYearId ? { academicYearId: query.academicYearId } : {}),
      ...(query.termId ? { termId: query.termId } : {}),
    },
    student: {
      schoolId, deletedAt: null,
      ...(words.length ? { AND: words.map(word => ({ OR: [
        { admissionNumber: contains(word) },
        { profile: { firstName: contains(word) } },
        { profile: { lastName: contains(word) } },
        { profile: { otherNames: contains(word) } },
      ] })) } : {}),
      ...(scopeClassIds ? { enrollments: { some: { classId: { in: scopeClassIds }, status: "ACTIVE" as const } } } : {}),
    },
    ...(query.classId ? { data: { path: ["student", "class", "id"], equals: query.classId } } : {}),
    ...(query.classIds ? { OR: query.classIds.map(id => ({ data: { path: ["student", "class", "id"], equals: id } })) } : {}),
  };
}

type StoredReport = { student?: { class?: { id?: string; name?: string } | null } | null };

@Injectable()
export class ReportArchiveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teacherScope: TeacherScopeService,
    private readonly versions: ReportVersionService,
  ) {}

  /** null means no limit (owner, administrator, headteacher); a list limits a teacher to those classes. */
  private async scopeFor(schoolId: string, userId: string, role: string): Promise<string[] | null> {
    if (role !== "teacher") return null;
    return this.teacherScope.getTaughtClassIds(schoolId, userId);
  }

  /** Choices for the archive filters: years and terms that have published reports, and the school's classes. */
  async filters(schoolId: string) {
    const db = this.prisma.client;
    const [sets, classes] = await Promise.all([
      db.reportCardSet.findMany({
        where: { schoolId, status: "PUBLISHED" },
        select: { academicYear: { select: { id: true, name: true, startDate: true } }, term: { select: { id: true, name: true, termNumber: true } } },
      }),
      db.class.findMany({
        where: { schoolId, deletedAt: null },
        orderBy: [{ name: "asc" }],
        select: { id: true, name: true, academicYear: { select: { name: true } }, department: { select: { id: true, name: true } } },
      }),
    ]);
    const years = new Map<string, { id: string; name: string; startDate: Date; terms: Map<string, { id: string; name: string; termNumber: number }> }>();
    for (const set of sets) {
      const year = years.get(set.academicYear.id) ?? { ...set.academicYear, terms: new Map() };
      year.terms.set(set.term.id, set.term);
      years.set(year.id, year);
    }
    return {
      years: [...years.values()]
        .sort((a, b) => b.startDate.getTime() - a.startDate.getTime())
        .map(year => ({ id: year.id, name: year.name, terms: [...year.terms.values()].sort((a, b) => a.termNumber - b.termNumber).map(({ id, name }) => ({ id, name })) })),
      departments: [...new Map(classes.filter(c => c.department).map(c => [c.department!.id, c.department!])).values()].sort((a, b) => a.name.localeCompare(b.name)),
      classes: classes.map(c => ({ id: c.id, name: c.academicYear?.name ? `${c.name} (${c.academicYear.name})` : c.name, departmentId: c.department?.id ?? null })),
    };
  }

  async list(schoolId: string, userId: string, role: string, query: ArchiveQuery) {
    const pageSize = Math.min(Math.max(1, query.pageSize), ARCHIVE_MAX_PAGE_SIZE);
    const page = Math.max(1, query.page);
    const scope = await this.scopeFor(schoolId, userId, role);
    if (scope && scope.length === 0) return { items: [], total: 0, page, pageSize };
    const db = this.prisma.client;
    const departmentClassIds = query.departmentId
      ? (await db.class.findMany({ where: { schoolId, deletedAt: null, departmentId: query.departmentId }, select: { id: true } })).map(row => row.id)
      : undefined;
    if (departmentClassIds && departmentClassIds.length === 0) return { items: [], total: 0, page, pageSize };
    const where = archiveWhere(schoolId, { ...query, ...(departmentClassIds ? { classIds: departmentClassIds } : {}) }, scope);
    const [total, rows] = await Promise.all([
      db.reportCard.count({ where }),
      db.reportCard.findMany({
        where, orderBy: [{ publishedAt: "desc" }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize,
        select: { id: true, setId: true, studentId: true, publishedAt: true, data: true,
          student: { select: { admissionNumber: true, profile: { select: { firstName: true, otherNames: true, lastName: true } } } },
          set: { select: { name: true, academicYear: { select: { name: true } }, term: { select: { name: true } } } } },
      }),
    ]);
    // A report issued before versioned PDFs has no signed PDF to open; the page shows that state.
    const versions = rows.length
      ? await db.reportCardVersion.findMany({
          where: { schoolId, stage: "PUBLISHED", publishedAt: { not: null },
            setId: { in: [...new Set(rows.map(r => r.setId))] }, studentId: { in: [...new Set(rows.map(r => r.studentId))] } },
          select: { setId: true, studentId: true, version: true },
          orderBy: { version: "desc" },
        })
      : [];
    const versionOf = new Map<string, number>();
    for (const v of versions) { const key = v.setId + ":" + v.studentId; if (!versionOf.has(key)) versionOf.set(key, v.version); }
    return {
      total, page, pageSize,
      items: rows.map(row => {
        const classRow = (row.data as StoredReport | null)?.student?.class;
        const version = versionOf.get(row.setId + ":" + row.studentId) ?? null;
        return {
          id: row.id,
          pupilName: formatPersonName(row.student.profile),
          admissionNumber: row.student.admissionNumber,
          className: classRow?.name ?? null,
          setName: row.set.name,
          academicYear: row.set.academicYear.name,
          term: row.set.term.name,
          publishedAt: row.publishedAt,
          version,
          hasPdf: version !== null,
        };
      }),
    };
  }

  /** Loads a report for the reusable on-screen report renderer, with the same scope as the archive. */
  async preview(schoolId: string, actor: { id: string; role: string }, role: string, reportId: string) {
    const scope = await this.scopeFor(schoolId, actor.id, role);
    if (scope && scope.length === 0) throw new NotFoundException("Published report not found.");
    const db = this.prisma.client;
    const report = await db.reportCard.findFirst({
      where: { id: reportId, ...archiveWhere(schoolId, {}, scope) },
      select: {
        id: true, setId: true, studentId: true, data: true, publishedAt: true,
        student: { select: { admissionNumber: true, profile: { select: { firstName: true, otherNames: true, lastName: true, user: { select: { image: true } } } } } },
        set: { select: {
          name: true, academicYear: { select: { name: true } }, term: { select: { name: true } },
          template: { select: { name: true, layout: true } },
          school: { select: { name: true, code: true, logo: true, motto: true, address: true, phone: true, email: true, website: true, primaryColor: true } },
        } },
      },
    });
    if (!report) throw new NotFoundException("Published report not found.");
    const version = await db.reportCardVersion.findFirst({
      where: { schoolId, setId: report.setId, studentId: report.studentId, stage: "PUBLISHED", publishedAt: { not: null } },
      orderBy: { version: "desc" }, select: { id: true },
    });
    const result = version
      ? await this.versions.previewPublishedForArchive(schoolId, { ...actor, role }, version.id)
      : this.legacyPreview(report);
    await db.auditLog.create({ data: { schoolId, userId: actor.id, action: "REPORT_VIEWED",
      entityType: "REPORT_CARD_VIEWED", entityId: report.id,
      newValues: { audience: "staff", role, setId: report.setId, studentId: report.studentId, format: "screen-preview" } } });
    return result;
  }

  private legacyPreview(report: {
    publishedAt: Date | null; data: unknown;
    student: { admissionNumber: string | null; profile: { firstName: string | null; otherNames: string | null; lastName: string | null; user: { image: string | null } | null } };
    set: { name: string; academicYear: { name: string }; term: { name: string }; template: { name: string; layout: unknown }; school: { name: string; code: string; logo: string | null; motto: string | null; address: string | null; phone: string | null; email: string | null; website: string | null; primaryColor: string | null } };
  }) {
    const data = report.data as { student?: { class?: { name?: string | null } | null }; summary?: unknown; attendance?: unknown; subjects?: unknown; remarks?: unknown } | null;
    return {
      version: { id: "legacy", version: 0, stage: "PUBLISHED", publishedAt: report.publishedAt },
      school: report.set.school,
      set: { name: report.set.name, academicYear: report.set.academicYear.name, term: report.set.term.name, template: report.set.template },
      pupil: {
        name: formatPersonName(report.student.profile),
        admissionNumber: report.student.admissionNumber,
        className: data?.student?.class?.name ?? null,
        photo: report.student.profile.user?.image ?? null,
      },
      report: { summary: data?.summary ?? null, attendance: data?.attendance ?? null, subjects: data?.subjects ?? [], remarks: data?.remarks ?? [] },
      approval: null,
    };
  }

  /**
   * A staff member opens a published report's PDF. Access is decided here on every request, never
   * from an earlier list: the report must still be in the person's scope. The download is recorded
   * in the audit trail once the PDF exists, because these are children's records.
   */
  async pdf(schoolId: string, actor: { id: string }, role: string, reportId: string) {
    const scope = await this.scopeFor(schoolId, actor.id, role);
    if (scope && scope.length === 0) throw new NotFoundException("Published report not found.");
    const db = this.prisma.client;
    const report = await db.reportCard.findFirst({
      where: { id: reportId, ...archiveWhere(schoolId, {}, scope) },
      select: { id: true, setId: true, studentId: true },
    });
    if (!report) throw new NotFoundException("Published report not found.");
    const file = await this.versions.publishedPdf(schoolId, actor.id, reportId, "staff");
    await db.auditLog.create({ data: { schoolId, userId: actor.id, action: "FILE_DOWNLOADED",
      entityType: "REPORT_CARD", entityId: report.id,
      newValues: { audience: "staff", role, setId: report.setId, studentId: report.studentId, filename: file.filename } } });
    return file;
  }
}
