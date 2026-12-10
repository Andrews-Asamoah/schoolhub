import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FormField, FormInput, FormSelect } from "@/components/forms/form-controls";
import { InlineError } from "@/components/ui/inline-error";
import { apiFetch } from "@/lib/api";
import { useDebouncedValue } from "@/lib/use-debounced-value";

type Found = { id: string; admissionNumber: string | null; firstName: string; otherNames?: string | null; lastName: string; currentClass?: { name: string } | null };
export type PickedStudent = { id: string; label: string };

/** Find a pupil by name or admission number, then choose from the matches. */
export function StudentSearchPicker({ id, label = "Pupil", value, onChange }: { id: string; label?: string; value: PickedStudent | null; onChange: (student: PickedStudent | null) => void }) {
  const [term, setTerm] = useState("");
  // Search once the person pauses typing, not on every keystroke.
  const trimmed = useDebouncedValue(term.trim());
  const matches = useQuery({
    queryKey: ["student-search", trimmed],
    enabled: trimmed.length >= 2,
    queryFn: () => apiFetch<{ data: Found[] }>(`/students?limit=20&search=${encodeURIComponent(trimmed)}`),
  });
  const options = matches.data?.data ?? [];
  const nameOf = (row: Found) => [row.firstName, row.otherNames, row.lastName].filter(Boolean).join(" ");

  return (
    <div className="space-y-2">
      <FormField label={label} htmlFor={`${id}-search`} hint={value ? `Selected: ${value.label}` : "Type at least 2 letters of a name or admission number."}>
        <FormInput id={`${id}-search`} value={term} placeholder="Search pupils" autoComplete="off" onChange={(event) => { setTerm(event.target.value); if (value) onChange(null); }} />
      </FormField>
      <InlineError error={matches.error} variant="text" />
      {trimmed.length >= 2 ? (
        <FormSelect
          aria-label={`${label} matches`}
          value={value?.id ?? ""}
          onChange={(event) => {
            const row = options.find((item) => item.id === event.target.value);
            onChange(row ? { id: row.id, label: `${nameOf(row)}${row.admissionNumber ? ` (${row.admissionNumber})` : ""}` } : null);
          }}
        >
          <option value="">{matches.isPending ? "Searching…" : options.length ? "Choose a pupil" : "No pupil found"}</option>
          {options.map((row) => (
            <option key={row.id} value={row.id}>{nameOf(row)} · {row.admissionNumber ?? "no number"}{row.currentClass ? ` · ${row.currentClass.name}` : ""}</option>
          ))}
        </FormSelect>
      ) : null}
    </div>
  );
}
