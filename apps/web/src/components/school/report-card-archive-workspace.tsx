import { FormSelect } from "@/components/forms/form-controls";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Eye, FolderArchive } from "lucide-react";
import { useEffect, useState } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { apiFetch, errorText } from "@/lib/api";
import { ReportVersionViewer } from "@/components/school/report-version-viewer";

type ArchiveItem = {
  id: string; pupilName: string; admissionNumber: string | null; className: string | null;
  setName: string; academicYear: string; term: string; publishedAt: string | null;
  version: number | null;
};
type ArchivePage = { items: ArchiveItem[]; total: number; page: number; pageSize: number };
type ArchiveFilters = {
  years: { id: string; name: string; terms: { id: string; name: string }[] }[];
  departments: { id: string; name: string }[];
  classes: { id: string; name: string; departmentId: string | null }[];
};

const BASE = "/assessments/report-cards/archive";
const PAGE_SIZE = 25;

export function archiveQueryString(filters: { page: number; q: string; yearId: string; termId: string; classId: string; departmentId?: string }) {
  const params = new URLSearchParams({ page: String(filters.page), pageSize: String(PAGE_SIZE) });
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.yearId) params.set("academicYearId", filters.yearId);
  if (filters.termId) params.set("termId", filters.termId);
  if (filters.classId) params.set("classId", filters.classId);
  if (filters.departmentId) params.set("departmentId", filters.departmentId);
  return params.toString();
}

const dateLabel = (value: string | null) => value ? new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";
/**
 * Published report cards across every year and term, for staff. The server decides what each person may
 * see (a teacher only gets pupils in classes they teach) and records each PDF opened in the audit trail,
 * so this page only asks and displays. Full report details and PDF data load only when a report is opened.
 */
export function ReportCardArchiveWorkspace({ role }: { role?: string }) {
  const [search, setSearch] = useState("");
  const [yearId, setYearId] = useState("");
  const [termId, setTermId] = useState("");
  const [classId, setClassId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pendingNavigation, setPendingNavigation] = useState<-1 | 1 | null>(null);
  const q = useDebouncedValue(search, 300);

  // Any change to what is being looked for starts again from the first page.
  useEffect(() => { setPage(1); }, [q, yearId, termId, classId, departmentId]);

  const filters = useQuery({
    queryKey: ["assessments", "report-cards", "archive-filters"],
    queryFn: () => apiFetch<ArchiveFilters>(`${BASE}/filters`),
    retry: false,
    staleTime: 5 * 60_000,
  });
  const archive = useQuery({
    queryKey: ["assessments", "report-cards", "archive", { page, q, yearId, termId, classId, departmentId }],
    queryFn: () => apiFetch<ArchivePage>(`${BASE}?${archiveQueryString({ page, q, yearId, termId, classId, departmentId })}`),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const terms = filters.data?.years.find((year) => year.id === yearId)?.terms
    ?? [...new Map((filters.data?.years ?? []).flatMap((year) => year.terms).map((term) => [term.id, term])).values()];
  const data = archive.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const firstShown = data && data.total > 0 ? (data.page - 1) * data.pageSize + 1 : 0;
  const lastShown = data ? Math.min(data.total, data.page * data.pageSize) : 0;
  const filtering = !!(q.trim() || yearId || termId || classId || departmentId);

  const selectedIndex = data?.items.findIndex((item) => item.id === previewId) ?? -1;
  const visibleClasses = (filters.data?.classes ?? []).filter((item) => !departmentId || item.departmentId === departmentId);
  useEffect(() => {
    if (!pendingNavigation || !data || data.page !== page || data.items.length === 0) return;
    setPreviewId((pendingNavigation < 0 ? data.items[data.items.length - 1] : data.items[0])?.id ?? null);
    setPendingNavigation(null);
  }, [data, page, pendingNavigation]);

  const navigate = (direction: -1 | 1) => {
    if (!data || selectedIndex < 0 || archive.isFetching || pendingNavigation) return;
    const adjacent = selectedIndex + direction;
    if (adjacent >= 0 && adjacent < data.items.length) {
      setPreviewId(data.items[adjacent]!.id);
      return;
    }
    const targetPage = page + direction;
    if (targetPage < 1 || targetPage > totalPages || archive.isFetching) return;
    setPendingNavigation(direction);
    setPage(targetPage);
  };
  return <section className="space-y-4 rounded-2xl border border-border bg-card p-5">
    <div>
      <h2 className="flex items-center gap-2 text-base font-bold"><FolderArchive className="size-5 text-primary" /> Report card archive</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        {role === "teacher"
          ? "Published report cards for pupils currently in classes you teach, from every year and term."
          : "Published report cards for every pupil, from every year and term."}
        {" "}Opening a report card is recorded in the audit trail.
      </p>
    </div>

    <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-2 xl:grid-cols-6">
      <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
        placeholder="Search by name or admission number" aria-label="Search pupils"
        className="h-10 min-w-0 rounded-lg border border-input bg-background px-3 text-sm xl:col-span-2" />
      <FormSelect value={yearId} aria-label="Academic year" className="h-10 min-w-0"
        onChange={(event) => { setYearId(event.target.value); setTermId(""); }}>
        <option value="">All years</option>
        {(filters.data?.years ?? []).map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
      </FormSelect>
      <FormSelect value={termId} aria-label="Term" className="h-10 min-w-0" onChange={(event) => setTermId(event.target.value)}>
        <option value="">All terms</option>
        {terms.map((term) => <option key={term.id} value={term.id}>{term.name}{yearId ? "" : ` · ${(filters.data?.years ?? []).find((year) => year.terms.some((row) => row.id === term.id))?.name ?? ""}`}</option>)}
      </FormSelect>
      <FormSelect value={departmentId} aria-label="Department" className="h-10 min-w-0" onChange={(event) => { setDepartmentId(event.target.value); setClassId(""); }}>
        <option value="">All departments</option>
        {(filters.data?.departments ?? []).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
      </FormSelect>
      <FormSelect value={classId} aria-label="Class when the report was issued" className="h-10 min-w-0" onChange={(event) => setClassId(event.target.value)}>
        <option value="">All classes</option>
        {visibleClasses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </FormSelect>
      {filtering && <button type="button" className="text-xs font-bold text-primary underline sm:justify-self-start"
        onClick={() => { setSearch(""); setYearId(""); setTermId(""); setClassId(""); setDepartmentId(""); }}>Clear filters</button>}
    </div>

    {filters.isError && <p role="alert" className="text-xs text-destructive">Filter options could not be loaded: {errorText(filters.error, "Try again shortly.")}</p>}
    {archive.isPending && <p className="text-sm text-muted-foreground">Loading report cards…</p>}
    {archive.isError && <p role="alert" className="text-sm text-destructive">{errorText(archive.error, "The archive could not be loaded.")}</p>}
    {data && data.total === 0 && <p className="text-sm text-muted-foreground">
      {filtering ? "No published report cards match these filters." : "No report cards have been published yet."}
    </p>}

    {data && data.items.length > 0 && <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Pupil</TableHead>
            <TableHead>Class</TableHead>
            <TableHead>Report</TableHead>
            <TableHead>Published</TableHead>
            <TableHead className="w-32"><span className="sr-only">Report card</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.items.map((item) => <TableRow key={item.id}>
            <TableCell className="align-top">
              <span className="block text-sm font-semibold">{item.pupilName}</span>
              <span className="block text-xs text-muted-foreground">{item.admissionNumber ?? "No admission number"}</span>
            </TableCell>
            <TableCell className="align-top text-sm">{item.className ?? "—"}</TableCell>
            <TableCell className="align-top text-sm">
              <span className="block">{item.setName}</span>
              <span className="block text-xs text-muted-foreground">{item.academicYear} · {item.term}</span>
            </TableCell>
            <TableCell className="align-top text-sm">{dateLabel(item.publishedAt)}</TableCell>
            <TableCell className="align-top">
              <button type="button" onClick={() => setPreviewId(item.id)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Eye className="size-3.5" /> View report
              </button>
            </TableCell>
          </TableRow>)}
        </TableBody>
      </Table>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <span role="status">Showing {firstShown}–{lastShown} of {data.total}</span>
        <div className="flex items-center gap-2">
          <button type="button" disabled={data.page <= 1 || archive.isFetching} onClick={() => setPage(data.page - 1)}
            className="rounded-lg border border-border px-3 py-1.5 font-bold disabled:opacity-40">Previous</button>
          <span>Page {data.page} of {totalPages}</span>
          <button type="button" disabled={data.page >= totalPages || archive.isFetching} onClick={() => setPage(data.page + 1)}
            className="rounded-lg border border-border px-3 py-1.5 font-bold disabled:opacity-40">Next</button>
        </div>
      </div>
    </>}
    {previewId && <ReportVersionViewer
      archiveReportId={previewId}
      onClose={() => { setPreviewId(null); setPendingNavigation(null); }}
      onPrevious={!archive.isFetching && !pendingNavigation && (selectedIndex > 0 || page > 1) ? () => navigate(-1) : undefined}
      onNext={!archive.isFetching && !pendingNavigation && selectedIndex >= 0 && (selectedIndex < (data?.items.length ?? 0) - 1 || page < totalPages) ? () => navigate(1) : undefined}
      position={data && selectedIndex >= 0 ? `${(data.page - 1) * data.pageSize + selectedIndex + 1} of ${data.total}` : undefined}
    />}
  </section>;
}
