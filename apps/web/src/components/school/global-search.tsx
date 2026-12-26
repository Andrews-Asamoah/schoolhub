import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { FormModal } from "@/components/ui/form-modal";
import { InlineError } from "@/components/ui/inline-error";
import { apiFetch } from "@/lib/api";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { useSchoolRole } from "./school-role-switcher";
import { StudentProfileModal } from "./student-profile-panel";

type Names = { firstName?: string; otherNames?: string | null; lastName?: string; phone?: string | null };
type Found = Names & { id: string; admissionNumber?: string | null; profile?: Names | null };
const SOURCES = [["Students", "/students"], ["Teachers", "/people/teachers"], ["Staff", "/people/staff"]] as const;

const nameOf = (item: Found) => {
  const names = item.profile ?? item;
  return [names.firstName, names.otherNames, names.lastName].filter(Boolean).join(" ");
};

/** Find any student, teacher or staff member from any page (Ctrl or ⌘ + K). */
export function GlobalSearch() {
  const { activeRole } = useSchoolRole();
  const allowed = ["owner", "admin", "headteacher"].includes(activeRole ?? "");
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [studentId, setStudentId] = useState<string | null>(null);
  const term = useDebouncedValue(text.trim());
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const results = useQuery({
    queryKey: ["global-search", term],
    queryFn: () => Promise.all(SOURCES.map(async ([label, path]) =>
      ({ label, rows: (await apiFetch<{ data: Found[] }>(`${path}?limit=6&search=${encodeURIComponent(term)}`)).data }))),
    enabled: allowed && open && term.length >= 2,
  });
  const close = () => { setOpen(false); setText(""); };

  if (!allowed) return null;
  return (
    <>
      <button type="button" aria-label="Search people" title="Search people (Ctrl+K)" onClick={() => setOpen(true)}
        className="inline-flex size-9 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-muted">
        <Search className="size-4" />
      </button>
      {open && (
        <FormModal title="Search people" description="Students, teachers and staff. Type at least two characters." onClose={close}>
          <input data-autofocus autoFocus aria-label="Name or admission number" placeholder="Name or number…" value={text} onChange={(event) => setText(event.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
          {results.isError && <InlineError message="Search failed. Try again." />}
          {results.isFetching && <p role="status" className="py-2 text-sm text-muted-foreground">Searching…</p>}
          {term.length >= 2 && results.data?.every((group) => group.rows.length === 0) && <p className="py-2 text-sm text-muted-foreground">No one found.</p>}
          {term.length >= 2 && results.data?.filter((group) => group.rows.length > 0).map((group) => (
            <section key={group.label} className="mt-3">
              <h3 className="text-xs font-semibold uppercase text-muted-foreground">{group.label}</h3>
              <ul className="divide-y divide-border">
                {group.rows.map((item) => (
                  <li key={item.id}>
                    {group.label === "Students" ? (
                      <button type="button" className="flex w-full justify-between gap-3 py-2 text-left text-sm hover:bg-muted" onClick={() => { close(); setStudentId(item.id); }}>
                        <span>{nameOf(item)}</span><span className="text-muted-foreground">{item.admissionNumber}</span>
                      </button>
                    ) : (
                      <p className="flex justify-between gap-3 py-2 text-sm"><span>{nameOf(item)}</span><span className="text-muted-foreground">{(item.profile ?? item).phone}</span></p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </FormModal>
      )}
      {studentId && <StudentProfileModal studentId={studentId} onClose={() => setStudentId(null)} />}
    </>
  );
}
