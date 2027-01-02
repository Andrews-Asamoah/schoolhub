import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { Button } from "@/components/ui/button";

type Owing = { billNumber: string; admissionNumber: string | null; student: string; className: string; feeStructure: string; owed: Record<string, number> };
type Row = { billNumber: string; paymentDate: string; method: string; reference: string; amounts: Record<string, number> };
type Result = { valid: boolean; results: { row: number; billNumber: string; student: string; total: number; error: string; saved: boolean }[] };

// Quote every cell and neutralise text that a spreadsheet would run as a formula.
const cell = (value: unknown) => {
  const text = String(value ?? "");
  return `"${(/^[=+@-]/.test(text) ? "\'" + text : text).replaceAll('"', '""')}"`;
};

function parseCsv(text: string) {
  const rows: string[][] = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const row = rows[rows.length - 1]!;
    if (quoted) {
      if (c !== '"') row[row.length - 1] += c;
      else if (text[i + 1] === '"') { row[row.length - 1] += c; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push("");
    else if (c === "\n") rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  return rows;
}

async function downloadTemplate() {
  const bills = await apiFetch<Owing[]>("/finance/bulk-payments/template");
  const categories = [...new Set(bills.flatMap(bill => Object.keys(bill.owed)))].sort();
  const header = ["Bill number", "Admission no", "Student", "Class", "Fee structure",
    ...categories.flatMap(name => [`${name} (owes)`, `${name} (paying)`]), "Payment date", "Method", "Reference"];
  const lines = bills.map(bill => [bill.billNumber, bill.admissionNumber, bill.student, bill.className, bill.feeStructure,
    ...categories.flatMap(name => [bill.owed[name]?.toFixed(2) ?? "", ""]), "", "", ""]);
  const url = URL.createObjectURL(new Blob(["\uFEFF" + [header, ...lines].map(line => line.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
  Object.assign(document.createElement("a"), { href: url, download: "fee-payments.csv" }).click();
  URL.revokeObjectURL(url);
}

/** Only rows with an amount are sent. */
function readRows(text: string): Row[] {
  const [header = [], ...lines] = parseCsv(text.replace(/^\uFEFF/, ""));
  const at = (line: string[], name: string) => (line[header.indexOf(name)] ?? "").trim();
  if (!header.includes("Bill number") || !header.includes("Reference")) throw new Error("Use the downloaded template.");
  return lines.flatMap(line => {
    const amounts: Record<string, number> = {};
    header.forEach((name, i) => {
      const raw = (line[i] ?? "").replaceAll(",", "").trim();
      if (!name.endsWith(" (paying)") || !raw) return;
      if (!/^\d+(\.\d{1,2})?$/.test(raw)) throw new Error(`"${raw}" is not a valid amount (bill ${at(line, "Bill number")}).`);
      if (Number(raw) > 0) amounts[name.slice(0, -" (paying)".length)] = Number(raw);
    });
    if (!Object.keys(amounts).length) return [];
    // Excel often rewrites dates as day/month/year.
    const date = at(line, "Payment date").replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, (_, d, m, y) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`);
    return [{ billNumber: at(line, "Bill number"), paymentDate: date, method: at(line, "Method"), reference: at(line, "Reference"), amounts }];
  });
}

export function BulkPayments() {
  const client = useQueryClient();
  const [rows, setRows] = useState<Row[]>([]);
  const [message, setMessage] = useState("");
  const upload = useMutation({
    mutationFn: (input: { rows: Row[]; commit: boolean }) => apiFetch<Result>("/finance/bulk-payments", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: (_, input) => (input.commit ? client.invalidateQueries() : undefined),
    onError: (error: Error) => setMessage(error.message),
  });
  const result = upload.data;
  const committed = upload.variables?.commit === true;

  async function choose(file?: File) {
    upload.reset(); setRows([]); setMessage("");
    if (!file) return;
    try {
      const next = readRows(await file.text());
      if (!next.length || next.length > 200) return setMessage(next.length ? "Upload at most 200 payments at a time." : "No amounts were entered.");
      setRows(next);
      upload.mutate({ rows: next, commit: false });
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not read the file."); }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-5">
      <h3 className="text-lg font-semibold">Bulk fee payments</h3>
      <p className="text-sm text-muted-foreground">Download the list of students who owe fees, fill in the “paying” columns, date, method and reference, save as CSV and upload.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" onClick={() => downloadTemplate().catch((error: Error) => setMessage(error.message))}>Download template</Button>
        <input type="file" accept=".csv" aria-label="Upload completed template" className="text-sm" disabled={upload.isPending}
          onChange={event => { void choose(event.target.files?.[0]); event.target.value = ""; }} />
      </div>
      {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
      {upload.isPending && <p className="text-sm">{committed ? "Recording payments…" : "Checking…"}</p>}
      {result && (<>
        <p className="text-sm font-semibold">
          {committed && result.valid ? `${result.results.filter(r => r.saved).length} of ${result.results.length} payments recorded.`
            : `${result.results.length} payments, GHS ${result.results.reduce((sum, r) => sum + r.total, 0).toFixed(2)}. ${result.valid ? "Ready to record." : "Fix the errors and upload again. Nothing was saved."}`}
        </p>
        <div className="max-h-80 overflow-auto">
          <div className="mobile-cards"><Table dense>
            <TableHeader><TableRow><TableHead>Student</TableHead><TableHead>Bill</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>{result.results.map(line => (
              <TableRow key={line.row}>
                <TableCell data-label="Student">{line.student}</TableCell><TableCell data-label="Bill">{line.billNumber}</TableCell><TableCell data-label="Amount" className="text-right tabular-nums">{line.total.toFixed(2)}</TableCell>
                <TableCell data-label="Status" className={line.error ? "text-destructive" : undefined}>{line.error || (line.saved ? "Recorded" : "OK")}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table></div>
        </div>
        {!committed && result.valid && <Button disabled={upload.isPending} onClick={() => upload.mutate({ rows, commit: true })}>Record {rows.length} payments</Button>}
      </>)}
    </section>
  );
}
