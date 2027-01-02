import { memo } from "react";
import { TableCell, TableHead, TableRow } from "@/components/ui/table";
import { cellKey, type DraftCell, type EntryComponent, type EntryStudent } from "@/lib/assessment-entry";

export interface MarkRowProps {
  student: EntryStudent;
  rowIndex: number;
  components: EntryComponent[];
  /** Only this pupil's unsaved cells, so typing elsewhere does not re-render this row. */
  draft: Readonly<Record<string, DraftCell>>;
  saved: ReadonlyMap<string, string>;
  /** Components whose marks the person may change; marks on any other component make the row restricted. */
  editableComponentIds: ReadonlySet<string>;
  gradeDescriptions: ReadonlyMap<string, string>;
  excused: boolean;
  correcting: boolean;
  editable: boolean;
  canSubmit: boolean;
  /** Absence controls are off while marks are unsaved or a save, submit or clear is running. */
  absenceLocked: boolean;
  /** Mark cells are off while an absence is being recorded. */
  cellsLocked: boolean;
  unsaved: boolean;
  /** A whole-subject sheet has one total; a teaching-area sheet also shows the subject's running total. */
  hasArea: boolean;
  onCellChange: (key: string, value: string) => void;
  onExcuseChange: (student: EntryStudent, checked: boolean) => void;
  onClearMarks: (student: EntryStudent) => void;
}

/** One pupil's row. Memoised: it renders again only when its own marks or a control it shows change. */
export const MarkRow = memo(function MarkRow({
  student, rowIndex, components, draft, saved, editableComponentIds, gradeDescriptions, excused, correcting, editable, canSubmit,
  absenceLocked, cellsLocked, unsaved, hasArea, onCellChange, onExcuseChange, onClearMarks,
}: MarkRowProps) {
  const hasRestrictedMarks = student.marks.some((mark) => !editableComponentIds.has(mark.componentId));
  return (
    <TableRow>
      <TableHead scope="row" className="text-left text-foreground">
        {student.name}
        <span className="block text-xs font-normal text-muted-foreground/70">{student.admissionNumber ?? ""}</span>
      </TableHead>
      {components.flatMap((component) =>
        Array.from({ length: component.slots }, (_, slot) => {
          const key = cellKey(student.studentId, component.id, slot);
          const value = draft[key]?.value ?? saved.get(key) ?? "";
          const number = value.trim() === "" ? null : Number(value);
          const bad = number !== null && (!Number.isFinite(number) || number < 0 || number > component.maxMarks);
          return (
            <TableCell key={key} data-label={`${component.name}${component.slots > 1 ? ` ${slot + 1}` : ""} (out of ${component.maxMarks})`} className="text-center">
              <input
                type="number"
                inputMode="decimal"
                min={0}
                max={component.maxMarks}
                step="any"
                value={value}
                disabled={cellsLocked || (correcting ? !component.canCorrect : !editable || !component.canEdit)}
                data-col={`${component.id}|${slot}`}
                data-row={rowIndex}
                onKeyDown={(event) => {
                  // Enter moves down the column like a spreadsheet.
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  const next = document.querySelector<HTMLInputElement>(`input[data-col="${component.id}|${slot}"][data-row="${rowIndex + (event.shiftKey ? -1 : 1)}"]:not(:disabled)`);
                  next?.focus();
                  next?.select();
                }}
                aria-invalid={bad || undefined}
                aria-label={`${student.name}, ${component.name}${component.slots > 1 ? ` ${slot + 1}` : ""}, out of ${component.maxMarks}`}
                onChange={(event) => onCellChange(key, event.target.value)}
                className={`h-9 w-16 rounded-lg border px-2 text-center text-xs tabular-nums outline-none focus:ring-2 disabled:bg-muted/50 disabled:text-muted-foreground ${
                  bad
                    ? "border-destructive/50 bg-destructive/10 text-destructive focus:ring-destructive/20"
                    : "border-border bg-card text-foreground focus:border-primary/50 focus:ring-primary/20"
                }`}
              />
            </TableCell>
          );
        }),
      )}
      <TableCell data-label={hasArea ? "Area score" : "Total"} className="text-center font-semibold tabular-nums text-foreground">{student.marks.length ? `${student.percentage}%` : "—"}</TableCell>
      {hasArea && (
        <TableCell data-label="Subject total" className="text-center font-semibold tabular-nums text-foreground">{student.aggregateComplete ? `${student.aggregatePercentage}%` : "In progress"}</TableCell>
      )}
      <TableCell data-label="Grade" className="text-center">
        {student.grade ? (
          <span className="rounded-md bg-primary/10 px-2 py-0.5 font-bold text-primary">{student.grade}</span>
        ) : (
          <span className="text-muted-foreground/70" title={student.marks.length ? "Waiting for the remaining marks" : undefined}>{student.marks.length ? "Incomplete" : "—"}</span>
        )}
      </TableCell>
      <TableCell data-label="Description" className="text-muted-foreground">{student.grade ? gradeDescriptions.get(student.grade) || "—" : "—"}</TableCell>
      <TableCell data-label="Position" className="text-center tabular-nums text-muted-foreground">{student.position ?? "—"}</TableCell>
      <TableCell data-label="Absent / excused" className="text-center">
        <input
          type="checkbox"
          aria-label={`${student.name} is absent or excused`}
          aria-describedby="assessment-excuse-help"
          disabled={!canSubmit || correcting || absenceLocked || (!excused && hasRestrictedMarks)}
          title={!canSubmit ? "This sheet is read only." : unsaved ? "Save or discard your typed marks first." : hasRestrictedMarks && !excused ? "Only a teacher who can edit all recorded components, or a school manager, can clear these marks for an absence." : student.marks.length ? "Selecting absent / excused asks before clearing this pupil’s recorded marks." : undefined}
          checked={excused}
          onChange={(event) => onExcuseChange(student, event.target.checked)}
          className="size-4 accent-primary disabled:cursor-not-allowed disabled:opacity-50"
        />
        {canSubmit && excused && student.marks.length > 0 && (
          <button type="button"
            aria-label={`Clear recorded marks for absent pupil ${student.name}`}
            disabled={absenceLocked || hasRestrictedMarks}
            onClick={() => onClearMarks(student)}
            className="mt-1 block text-xs font-semibold text-warning underline disabled:opacity-50">
            Clear recorded marks
          </button>
        )}
      </TableCell>
    </TableRow>
  );
});
