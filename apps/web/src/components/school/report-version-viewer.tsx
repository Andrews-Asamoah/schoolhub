import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Printer } from "lucide-react";
import { PortalModal } from "@/components/portal/portal-modal";
import { ServerExportButton } from "@/components/portal/server-export-button";
import { ReportCardDocument, type ReportDocApproval, type ReportDocGradeScale, type ReportDocLayout, type ReportDocSubject } from "@/components/reports/report-card-document";
import { apiFetch } from "@/lib/api";

interface ReportVersionPreview {
  version: { id: string; version: number; stage: string; publishedAt: string | null };
  school: { name: string; code: string; logo: string | null; motto: string | null; address: string | null; phone: string | null; email: string | null; website: string | null; primaryColor: string | null } | null;
  set: { name: string; academicYear: string; term: string; category?: "TERMLY" | "MOCK"; template: { name: string; layout?: ReportDocLayout | null } };
  pupil: { name: string; admissionNumber: string | null; className: string | null; photo: string | null };
  report: {
    summary: { average: number | null; subjectsGraded: number; overallPosition: number | null; classSize: number } | null;
    attendance: { present: number; total: number; rate: number | null } | null;
    subjects: ReportDocSubject[];
    gradeScale?: ReportDocGradeScale | null;
    remarks: { type: string; content: string; teacher: string }[];
  };
  approval: ReportDocApproval | null;
}

/**
 * One pupil's generated report exactly as it is printed: the school's letterhead, the pupil's
 * photo, the marks, and the class teacher's and headteacher's signatures. A signatory who has not
 * approved yet still shows their uploaded signature, marked "Awaiting approval", so management
 * and the class teacher can check and print the report before it goes out.
 */
export function ReportVersionViewer({ versionId, archiveReportId, onClose, onPrevious, onNext, position }: { versionId?: string; archiveReportId?: string; onClose: () => void; onPrevious?: () => void; onNext?: () => void; position?: string }) {
  const targetId = archiveReportId ?? versionId!;
  const archiveMode = !!archiveReportId;
  const query = useQuery({
    queryKey: ["assessments", "report-version-preview", archiveMode ? "archive" : "version", targetId],
    queryFn: () => apiFetch<ReportVersionPreview>(archiveMode
      ? `/assessments/report-cards/archive/${encodeURIComponent(targetId)}/preview`
      : `/assessments/report-cards/versions/${encodeURIComponent(targetId)}/preview`),
    retry: false,
  });
  const preview = query.data;
  const pending = !!preview && !!preview.approval && (!preview.approval.teacher.approved || !preview.approval.head.approved);

  const pdfEndpoint = archiveMode
    ? `/assessments/report-cards/archive/${encodeURIComponent(targetId)}/pdf`
    : `/assessments/report-cards/versions/${encodeURIComponent(targetId)}/pdf`;

  return (
    <PortalModal
      isOpen
      onClose={onClose}
      title={preview ? `Report: ${preview.pupil.name}` : "Student report"}
      description={pending ? "Not fully approved yet. Signatories who have not approved are shown as awaiting approval." : preview?.version.id === "legacy" ? "This older report has no signed PDF file. Use Print and choose Save as PDF if you need a PDF copy." : undefined}
      maxWidth="5xl"
      footer={
        <>
          <button type="button" onClick={onClose} className="h-9 rounded-lg border border-border px-4 text-xs font-semibold hover:bg-muted">Close</button>
          {position && <span className="self-center text-xs tabular-nums text-muted-foreground">{position}</span>}
          {onPrevious && <button type="button" onClick={onPrevious} className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-muted"><ArrowLeft className="size-3.5" />Previous</button>}
          {onNext && <button type="button" onClick={onNext} className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-muted">Next<ArrowRight className="size-3.5" /></button>}
          {preview && preview.version.id !== "legacy" && <ServerExportButton endpoint={pdfEndpoint} label="Export PDF" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-4 text-xs font-semibold hover:bg-muted disabled:opacity-50" icon={<Printer className="size-3.5" />} fileName={`academic-report-${targetId}.pdf`} />}
          <button type="button" disabled={!preview} onClick={() => window.print()} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
            <Printer className="size-3.5" /> {preview?.version.id === "legacy" ? "Print / Save as PDF" : "Print"}
          </button>
        </>
      }
    >
      {query.isPending && <p className="py-10 text-center text-xs text-muted-foreground">Loading report…</p>}
      {query.error && <p role="alert" className="py-10 text-center text-xs text-destructive">{query.error.message}</p>}
      {preview && (
        <div className="mx-auto max-w-[210mm]">
          <ReportCardDocument
            printClass="report-version-print-area"
            school={preview.school ?? { name: "School", code: "", logo: null, motto: null }}
            layout={preview.set.template.layout}
            pupil={preview.pupil}
            setName={preview.set.name}
            academicYear={preview.set.academicYear}
            term={preview.set.term}
            designName={preview.set.template.name}
            assessmentCategory={preview.set.category}
            summary={preview.report.summary}
            attendance={preview.report.attendance}
            subjects={preview.report.subjects}
            gradeScale={preview.report.gradeScale}
            approval={preview.approval}
            published={preview.version.publishedAt ? { publishedAt: preview.version.publishedAt } : null}
            legacyRemarks={preview.report.remarks}
            footer={<p>{preview.version.id === "legacy" ? "Archived report snapshot. Signatures were not stored for this report." : pending ? `Preview of report version ${preview.version.version}. Not yet fully approved or published.` : `Report version ${preview.version.version}.`}</p>}
          />
        </div>
      )}
      <style>{`@media print { body * { visibility: hidden; } .report-version-print-area, .report-version-print-area * { visibility: visible; } .report-version-print-area { position: absolute; inset: 0; width: 100%; max-width: none; border: 0; border-radius: 0; background: white !important; color: black !important; } .report-version-print-area section { break-inside: avoid; } @page { size: A4; margin: 12mm; } }`}</style>
    </PortalModal>
  );
}
