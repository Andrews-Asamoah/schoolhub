import { Table, TableHeader, TableBody, TableFooter, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { commonWeight, ordinalParts } from "@schoolhub/shared";
import { CheckCircle2, GraduationCap, UserRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { accessibleAccentForeground } from "@/lib/accent-foreground";

export interface ReportDocSubject {
  subject: { id: string; name: string; code: string };
  totalScore: number;
  percentage: number;
  grade: string | null;
  position: number | null;
  remarks?: string | null;
  /** Report schema 2 fields. Older reports lack them and show a dash. */
  classScore?: number;
  classWeight?: number;
  examScore?: number;
  examWeight?: number;
  totalWeight?: number;
  gradeRemark?: string | null;
  components?: { name: string; marksObtained: number; maxMarks: number; percentage: number; weight: number }[];
  /** Student-portal feedback. Deliberately not rendered by the printable report. */
  learningAreas?: { id: string; name: string; score: number; contribution: number; weight: number }[];
}

export interface ReportDocGradeScale {
  name: string;
  method: string;
  rows: { grade: string; description: string; min: number; max: number }[];
}

export interface ReportDocLayout {
  type?: string;
  accentColor?: string;
  showPosition?: boolean;
  showAssessmentBreakdown?: boolean;
  /** Adds an Exam Score column between Class Score and Total Score. Off by default. */
  showExamScore?: boolean;
}

export interface ReportDocApproval {
  /** `approved: false` marks a preview of a report whose signatory has not approved it yet. */
  teacher: { name: string | null; remark: string | null; signature: string | null; approved?: boolean };
  head: { name: string | null; remark: string | null; signature: string | null; approved?: boolean };
}

export interface ReportDocumentProps {
  school: { name: string; code: string; logo: string | null; motto: string | null; address?: string | null; phone?: string | null; email?: string | null; website?: string | null; primaryColor?: string | null };
  layout: ReportDocLayout | null | undefined;
  /** `photo` is the pupil's picture URL. Without one, or if it will not load, a placeholder is shown. */
  pupil: { name: string; admissionNumber: string | null; className: string | null; photo?: string | null };
  setName: string;
  academicYear: string;
  term: string;
  designName: string;
  assessmentCategory?: "TERMLY" | "MOCK";
  summary?: { average: number | null; subjectsGraded: number; overallPosition: number | null; classSize: number } | null;
  attendance?: { present: number; total: number; rate: number | null } | null;
  subjects: ReportDocSubject[];
  /** Immutable scale captured when this report was generated. */
  gradeScale?: ReportDocGradeScale | null;
  /** Free-text remarks recorded against the pupil; shown only when there is no approval to show instead. */
  legacyRemarks?: { type: string; content: string; teacher: string }[];
  approval?: ReportDocApproval | null;
  /** Small "Prepared for / published" box shown beside the header on published copies. */
  published?: { publishedAt: string | null } | null;
  sample?: boolean;
  printClass: string;
  footer?: ReactNode;
}

/** The pupil's photo, or a plain placeholder so every report has the same layout. */
function PupilPhoto({ src, name }: { src?: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  const frame = "h-24 w-20 shrink-0 rounded-xl border border-border bg-muted";
  return src && !failed
    ? <img src={src} alt={`Photo of ${name}`} onError={() => setFailed(true)} className={`${frame} object-cover`} />
    : <span role="img" aria-label={`No photo available for ${name}`} className={`${frame} flex items-center justify-center text-muted-foreground`}><UserRound className="size-9" /></span>;
}

const REPORT_LABEL: Record<string, string> = { primary: "Primary terminal report", jhs: "JHS performance report", classic: "Classic academic report" };
const fixed = (value: number | null | undefined, digits = 1) => (value == null ? "—" : Number(value.toFixed(digits)).toString());
const gradeBoundary = (value: number) => Number(value.toFixed(2)).toString();

export function bestSixAggregate(subjects: readonly ReportDocSubject[]): number | null {
  const recordedGrades = subjects.flatMap(({ grade }) => grade?.trim() ? [grade.trim()] : []);
  if (recordedGrades.length < 6 || recordedGrades.some((grade) => !/^\d+(?:\.\d+)?$/.test(grade))) return null;
  const grades = recordedGrades.map(Number).filter(Number.isFinite);
  return grades.length < 6 ? null : grades.sort((a, b) => a - b).slice(0, 6).reduce((sum, grade) => sum + grade, 0);
}

/** A raised ordinal, e.g. 3rd. Written as plain text for screen readers. */
export function Ordinal({ value, className }: { value: number; className?: string }) {
  const { n, suffix } = ordinalParts(value);
  return (
    <span className={className}>
      {n}
      <sup className="ml-px text-[0.55em] font-bold">{suffix}</sup>
    </span>
  );
}

/**
 * The report card as pupils and guardians see it, and as the admin previews it.
 * One component for all three so a design can't look different in each place.
 * Termly reports include class score; mock reports show only their overall score.
 * Both share the same grading, position, remarks and printable layout.
 * The pupil's overall position, class size and attendance sit at the top, and
 * the class teacher's and headteacher's remarks end the page with their signatures.
 */
export function ReportCardDocument(props: ReportDocumentProps) {
  const { school, layout, pupil, subjects, summary, attendance, approval } = props;
  const type = layout?.type ?? "modern";
  const accent = layout?.accentColor ?? school.primaryColor ?? "#4f46e5";
  const onAccent = accessibleAccentForeground(accent);
  const showPosition = layout?.showPosition !== false;
  const showBreakdown = layout?.showAssessmentBreakdown !== false && subjects.some((row) => (row.components?.length ?? 0) > 0);
  const showClassScore = props.assessmentCategory !== "MOCK";
  const showExam = showClassScore && layout?.showExamScore === true;
  const classWeight = commonWeight(subjects.map((row) => row.classWeight));
  const examWeight = commonWeight(subjects.map((row) => row.examWeight));
  const totalWeight = commonWeight(subjects.map((row) => row.totalWeight)) ?? 100;
  const totalScore = subjects.reduce((sum, row) => sum + (Number.isFinite(row.totalScore) ? row.totalScore : 0), 0);
  const aggregate = bestSixAggregate(subjects);
  const contact = [school.phone, school.email, school.website].filter(Boolean).join(" · ");
  const hasOverall = showPosition && summary?.overallPosition != null;
  const heading = "p-3 font-semibold";
  const section = (index: number, kicker: string, title: string) => (
    <>
      <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: accent }}>{String(index).padStart(2, "0")} · {kicker}</p>
      <h2 className="mt-1 text-lg font-black">{title}</h2>
    </>
  );
  const scoreCell = (score: number | undefined, weight: number | undefined, shared: number | null) =>
    score === undefined ? "—" : shared ? fixed(score) : `${fixed(score)} / ${fixed(weight)}`;
  const legacy = !approval && (props.legacyRemarks?.length ?? 0) > 0;

  return (
    <article className={`${props.printClass} relative overflow-hidden rounded-3xl border border-border bg-card shadow-sm print:rounded-none print:border-0 print:shadow-none`} style={{ fontFamily: type === "classic" ? "Georgia, Times New Roman, serif" : undefined }}>
      {props.sample && (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden">
          <span className="-rotate-24 select-none text-7xl font-black uppercase tracking-widest text-foreground/[0.06]">Sample</span>
        </div>
      )}
      <div className="h-2 w-full" style={{ backgroundColor: accent }} />
      <header className="relative overflow-hidden border-b border-border p-5 sm:p-8" style={{ backgroundColor: `${accent}0D` }}>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            {school.logo
              ? <img src={school.logo} alt={`${school.name} logo`} className="size-14 shrink-0 rounded-xl border border-border bg-card object-contain p-1" />
              : <span className="flex size-14 shrink-0 items-center justify-center rounded-xl border border-border bg-background" style={{ color: accent }}><GraduationCap className="size-7" /></span>}
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.2em]" style={{ color: accent }}>{school.code}</p>
              <h1 className="mt-1 text-xl font-black tracking-tight sm:text-2xl">{school.name}</h1>
              {school.motto && <p className="mt-1 text-xs italic text-muted-foreground">{school.motto}</p>}
              {school.address && <p className="mt-2 text-xs text-muted-foreground">{school.address}</p>}
              {contact && <p className="mt-1 text-xs text-muted-foreground">{contact}</p>}
            </div>
          </div>
          <div className="sm:text-right">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.2em]" style={{ color: accent }}>{REPORT_LABEL[type] ?? "Student academic report"}</p>
            <h2 className="mt-1 text-lg font-black sm:text-xl">{props.setName}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{props.academicYear} · {props.term}</p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 border-t border-border/70 pt-4 sm:grid-cols-[1fr_auto] sm:items-center">
          <div className="flex min-w-0 items-start gap-4">
            <PupilPhoto key={pupil.photo ?? "none"} src={pupil.photo} name={pupil.name} />
            <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">Prepared for</p>
            <p className="mt-1 text-xl font-black">{pupil.name}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <span className="rounded-full border border-border bg-background/80 px-3 py-1.5 text-xs font-semibold">{pupil.className ?? "Class not specified"}</span>
              {pupil.admissionNumber && <span className="rounded-full border border-border bg-background/80 px-3 py-1.5 text-xs text-muted-foreground">Admission no. {pupil.admissionNumber}</span>}
            </div>
            {props.published && (
              <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1.5 font-semibold" style={{ color: accent }}><CheckCircle2 className="size-3.5" />Official published copy</span>
                <span>Design: {props.designName}</span>
                {props.published.publishedAt && <span>Published {new Date(props.published.publishedAt).toLocaleDateString()}</span>}
              </p>
            )}
            </div>
          </div>
          <dl className="grid grid-cols-3 gap-3 text-center sm:min-w-80">
            <div className="rounded-2xl border border-border bg-background/80 p-3">
              <dt className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Position</dt>
              <dd className="mt-1 text-2xl font-black tabular-nums" style={{ color: hasOverall ? accent : undefined }}>
                {hasOverall ? <Ordinal value={summary!.overallPosition!} /> : "—"}
              </dd>
            </div>
            <div className="rounded-2xl border border-border bg-background/80 p-3">
              <dt className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Class size</dt>
              <dd className="mt-1 text-2xl font-black tabular-nums">{summary && summary.classSize > 0 ? summary.classSize : "—"}</dd>
            </div>
            <div className="rounded-2xl border border-border bg-background/80 p-3">
              <dt className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Attendance</dt>
              <dd className="mt-1 text-2xl font-black tabular-nums">{attendance?.rate != null ? `${attendance.rate}%` : "—"}</dd>
              {attendance && <p className="mt-0.5 text-[10px] text-muted-foreground">{attendance.present} of {attendance.total} days</p>}
            </div>
          </dl>
        </div>
      </header>

      <div className="space-y-6 p-5 sm:p-8">
        <section>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>{section(1, "Academic results", "Subject performance")}</div>
            {summary?.average != null && <p className="text-xs text-muted-foreground">Average score <span className="font-semibold text-foreground">{fixed(summary.average)}%</span> across {summary.subjectsGraded} subjects</p>}
          </div>
          {subjects.length ? (
            <div className="overflow-x-auto rounded-xl border border-border">
              <Table scroll={false} className="w-full min-w-[640px] border-collapse text-left text-sm">
                <TableHeader>
                  <TableRow style={{ backgroundColor: accent, color: onAccent }}>
                    <TableHead scope="col" className={heading}>Subject</TableHead>
                    {showClassScore && <TableHead scope="col" className={`${heading} text-center`}>Class Score{classWeight ? ` (${fixed(classWeight, 0)}%)` : ""}</TableHead>}
                    {showExam && <TableHead scope="col" className={`${heading} text-center`}>Exam Score{examWeight ? ` (${fixed(examWeight, 0)}%)` : ""}</TableHead>}
                    <TableHead scope="col" className={`${heading} text-center`}>Total Score ({fixed(totalWeight, 0)}%)</TableHead>
                    <TableHead scope="col" className={`${heading} text-center`}>Grade</TableHead>
                    {showPosition && <TableHead scope="col" className={`${heading} text-center`}>Position</TableHead>}
                    <TableHead scope="col" className={heading}>Remarks</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {subjects.map((row, index) => (
                    <TableRow key={row.subject.id} className={index % 2 ? "border-t border-border bg-muted/20" : "border-t border-border"}>
                      <TableHead scope="row" className="p-3 text-left font-semibold">{row.subject.name}</TableHead>
                      {showClassScore && <TableCell className="p-3 text-center tabular-nums">{scoreCell(row.classScore, row.classWeight, classWeight)}</TableCell>}
                      {showExam && <TableCell className="p-3 text-center tabular-nums">{scoreCell(row.examScore, row.examWeight, examWeight)}</TableCell>}
                      <TableCell className="p-3 text-center font-semibold tabular-nums">{fixed(row.totalScore)}</TableCell>
                      <TableCell className="p-3 text-center"><span className="inline-flex min-w-9 justify-center rounded-lg px-2 py-1 text-xs font-black" style={{ color: accent, backgroundColor: `${accent}14` }}>{row.grade ?? "—"}</span></TableCell>
                      {showPosition && <TableCell className="p-3 text-center tabular-nums">{row.position == null ? "—" : <Ordinal value={row.position} />}</TableCell>}
                      <TableCell className="p-3 text-muted-foreground">{row.gradeRemark ?? row.remarks ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter className="print:bg-muted print:text-foreground [&_th]:text-foreground [&_td]:text-foreground">
                  <TableRow className="border-t-2 border-border hover:bg-transparent print:border-border">
                    <TableHead scope="row" className="font-bold">Total</TableHead>
                    {showClassScore && <TableCell />}
                    {showExam && <TableCell />}
                    <TableCell className="text-center font-bold tabular-nums">{fixed(totalScore)}</TableCell>
                    <TableCell />
                    {showPosition && <TableCell />}
                    <TableCell />
                  </TableRow>
                  <TableRow className="hover:bg-transparent print:border-border">
                    <TableHead scope="row" colSpan={1 + Number(showClassScore) + Number(showExam)} className="font-bold">Aggregate (best 6 grades)</TableHead>
                    <TableCell className="text-center font-bold tabular-nums">{aggregate ?? "—"}</TableCell>
                    <TableCell colSpan={showPosition ? 2 : 1} className="text-xs text-muted-foreground print:text-muted-foreground">
                      {aggregate == null ? "Requires at least six numeric grades" : "Sum of the six lowest grade numbers"}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No finalized subject results were included in this report.</div>
          )}
        </section>

        {props.gradeScale?.rows.length || (!props.sample && props.gradeScale == null) ? (
          <section aria-label="Grading scale used in this report">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: accent }}>Grading scale used</p>
            {props.gradeScale?.rows.length ? <>
              <h2 className="mt-1 text-base font-black">{props.gradeScale.name}</h2>
              {props.gradeScale.method === "CLASS_RANK" && <p className="mt-1 text-xs text-muted-foreground">Grades are assigned by class position.</p>}
              <div className="mt-2 grid gap-x-4 gap-y-1 rounded-xl border border-border p-3 text-xs sm:grid-cols-2 print:grid-cols-2">
                {props.gradeScale.rows.map((row) => (
                  <p key={row.grade} className="break-inside-avoid">
                    <span className="font-bold">{row.grade}</span>
                    {props.gradeScale?.method === "SCORE_BANDS" && <> · {gradeBoundary(row.min)}–{gradeBoundary(row.max)}</>}
                    {row.description && <> · {row.description}</>}
                  </p>
                ))}
              </div>
            </> : <p className="mt-1 text-xs text-muted-foreground">The grading scale used was not preserved in this archived report.</p>}
          </section>
        ) : null}

        {showBreakdown && (
          <section>
            {section(2, "How the marks add up", "Assessment breakdown")}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {subjects.filter((row) => (row.components?.length ?? 0) > 0).map((row) => (
                <div key={row.subject.id} className="rounded-2xl border border-border p-4">
                  <h3 className="text-sm font-bold">{row.subject.name}</h3>
                  <div className="mt-3 space-y-2">
                    {(row.components ?? []).map((component, index) => (
                      <div key={component.name + index}>
                        <div className="flex items-center justify-between gap-3 text-xs"><span className="text-muted-foreground">{component.name}</span><span className="font-semibold tabular-nums">{component.marksObtained} / {component.maxMarks}</span></div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, component.percentage))}%`, backgroundColor: accent }} /></div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {approval && (
          <section>
            {section(showBreakdown ? 3 : 2, "Teacher feedback", "Remarks")}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {([["Class teacher’s remarks", approval.teacher], ["Headteacher’s remarks", approval.head]] as const).map(([title, entry]) => (
                <div key={title} className="flex flex-col rounded-2xl border border-border p-4" style={{ borderLeftWidth: 3, borderLeftColor: accent }}>
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">{title}</p>
                  <p className="mt-2 flex-1 text-sm leading-6">{entry.remark || "No remark recorded."}</p>
                  <div className="mt-4 border-t border-border/70 pt-3">
                    <div className="flex h-14 items-end">
                      {entry.signature ? <img src={entry.signature} alt={`Signature of ${entry.name ?? "approver"}`} className="max-h-14 max-w-44 object-contain" /> : null}
                    </div>
                    <div className="border-t border-foreground/40 pt-1 text-xs font-semibold text-muted-foreground">
                      {entry.name ?? "—"}
                      {entry.approved === false && <span className="ml-2 font-normal italic">Awaiting approval</span>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
        {legacy && (
          <section>
            {section(showBreakdown ? 3 : 2, "Teacher feedback", "Remarks")}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {props.legacyRemarks!.map((remark, index) => (
                <div key={remark.type + index} className="rounded-2xl border border-border p-4" style={{ borderLeftWidth: 3, borderLeftColor: accent }}>
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">{remark.type.replaceAll("_", " ")}</p>
                  <p className="mt-2 text-sm leading-6">{remark.content}</p>
                  {remark.teacher && <p className="mt-3 text-xs font-semibold text-muted-foreground">{remark.teacher}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        <footer className="flex flex-col gap-2 border-t border-border pt-4 text-[11px] leading-5 text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          {props.footer ?? <p>This report was made available securely through SchoolHub.</p>}
          <p>{props.designName} · {props.term}</p>
        </footer>
      </div>
    </article>
  );
}
