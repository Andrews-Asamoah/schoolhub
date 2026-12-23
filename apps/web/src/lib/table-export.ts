import { platform } from "@schoolhub/platform";
import { isValidElement, type ReactNode } from "react";
import { downloadXlsx } from "./download";
import { apiFetch } from "./api";

export type ExportColumnType = "text" | "number" | "money" | "date";
export interface ExportReportInfo {
  school?: string;
  schoolDetails?: { code?: string | null; motto?: string | null; address?: string | null; phone?: string | null; email?: string | null; website?: string | null };
  period?: string;
  filters?: Record<string, string | number | boolean | null | undefined>;
  generatedBy?: string;
  generatedAt?: string | Date;
}
export interface ExportTable {
  title: string;
  headers: string[];
  rows: (string | number | Date | null)[][];
  columnTypes?: ExportColumnType[];
  totals?: (string | number | null)[];
  totalLabel?: string;
  reportInfo?: ExportReportInfo;
  confidential?: boolean;
}

export function nodeToText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeToText).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  if (isValidElement(node)) return nodeToText((node.props as { children?: ReactNode }).children);
  return "";
}
const SAFE_NUMBER = /^-?(?:\d+\.?\d*|\.\d+)$/;
const MONEY_HEADER = /(amount|money|gross|net|balance|paid|billed|collected|salary|tax|ssnit|deduction|cost|price|fee|outstanding|discount|revenue|expense|total due|receivable)/i;
const DATE_HEADER = /\b(?:date|issued|due|created|updated|when|timestamp)\b|paid at/i;
function escapeCellText(value: string | number | Date | null | undefined): string {
  if (value == null) return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  const text = String(value);
  return /^[\s]*[=+\-@\t\r]/.test(text) && !SAFE_NUMBER.test(text.trim()) ? "'" + text : text;
}
function numericValue(value: string | number | Date | null | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value instanceof Date || value == null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const negative = /^\(.*\)$/.test(raw);
  const normalized = raw.replace(/[(),\s]/g, "").replace(/[^\d.+-]/g, "");
  if (!SAFE_NUMBER.test(normalized)) return null;
  const n = Number(normalized) * (negative ? -1 : 1);
  return Number.isFinite(n) ? n : null;
}
function inferColumnType(header: string, values: (string | number | Date | null)[]): ExportColumnType {
  if (MONEY_HEADER.test(header)) return "money";
  if (DATE_HEADER.test(header)) return "date";
  const nonEmpty = values.filter((value) => value != null && String(value).trim() !== "");
  if (nonEmpty.length && nonEmpty.every((value) => typeof value === "number" || (typeof value === "string" && SAFE_NUMBER.test(value.trim())))) return "number";
  return "text";
}
function columnType(table: ExportTable, index: number): ExportColumnType {
  return table.columnTypes?.[index] ?? inferColumnType(table.headers[index] ?? "", table.rows.map((row) => row[index] ?? null));
}

function displayCell(value: string | number | Date | null, type: ExportColumnType): string {
  if (value == null) return "";
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : value.toLocaleDateString("en-GB", { timeZone: "UTC" });
  }
  if (type === "date") {
    const parsed = new Date(String(value));
    return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleDateString("en-GB", { timeZone: "UTC" });
  }
  if (type === "money" || type === "number") {
    const number = numericValue(value);
    if (number !== null) {
      return new Intl.NumberFormat("en-GH", {
        minimumFractionDigits: type === "money" ? 2 : 0,
        maximumFractionDigits: 2,
      }).format(number);
    }
  }
  return String(value);
}

function displayTotals(table: ExportTable, types: ExportColumnType[]): string[] {
  return table.headers.map((_, index) => {
    if (index === 0) return String(table.totalLabel ?? table.totals?.[0] ?? "Total");
    const explicit = table.totals?.[index];
    const type = types[index] ?? "text";
    if (explicit !== null && explicit !== undefined && explicit !== "") {
      return displayCell(explicit, type);
    }
    if (type === "money" || type === "number") {
      const values = table.rows
        .map((row) => numericValue(row[index] ?? null))
        .filter((value): value is number => value !== null);
      if (values.length === 0) return table.rows.length === 0 ? (type === "money" ? "0.00" : "0") : "";
      return displayCell(values.reduce((sum, value) => sum + value, 0), type);
    }
    return "";
  });
}
function excelValue(value: string | number | Date | null, type: ExportColumnType): string | number | Date {
  if (value == null) return "";
  if (type === "text") return escapeCellText(value);
  if (type === "date") {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? escapeCellText(value) : value;
    const parsed = new Date(String(value));
    return !Number.isNaN(parsed.getTime()) ? parsed : escapeCellText(value);
  }
  const parsed = numericValue(value);
  return parsed == null ? escapeCellText(value) : parsed;
}
export function exportFileName(title: string, extension: string) {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "export";
  return slug + "-" + new Date().toISOString().slice(0, 10) + "." + extension;
}
function reportInfoEntries(table: ExportTable): [string, string][] {
  const info = table.reportInfo;
  const generatedAt = info?.generatedAt ?? new Date();
  const entries: [string, string][] = [
    ["Report", table.title],
    ["School", info?.school ?? ""],
    ["School code", info?.schoolDetails?.code ?? ""],
    ["School contact", [info?.schoolDetails?.address, info?.schoolDetails?.phone, info?.schoolDetails?.email, info?.schoolDetails?.website].filter(Boolean).join(" · ")],
    ["Motto", info?.schoolDetails?.motto ?? ""],
    ["Period", info?.period ?? ""],
    ["Generated by", info?.generatedBy ?? ""],
    ["Generated at", generatedAt instanceof Date ? generatedAt.toLocaleString() : String(generatedAt)],
  ];
  for (const [key, value] of Object.entries(info?.filters ?? {})) {
    if (value !== null && value !== undefined && String(value) !== "") entries.push(["Filter: " + key, String(value)]);
  }
  return entries.filter(([key, value]) => key === "Report" || value !== "");
}
async function withSchoolDetails(table: ExportTable): Promise<ExportTable> {
  if (table.reportInfo?.school && table.reportInfo.schoolDetails) return table;
  try {
    const school = await apiFetch<{ name: string; code?: string | null; motto?: string | null; address?: string | null; phone?: string | null; email?: string | null; website?: string | null }>("/schools/current");
    return { ...table, reportInfo: { ...table.reportInfo, school: table.reportInfo?.school ?? school.name, schoolDetails: school } };
  } catch {
    // Platform-wide exports and temporarily offline desktop sessions may have no active school.
    return table;
  }
}
function excelCellFormulaColumn(index: number) {
  let number = index + 1;
  let result = "";
  while (number > 0) {
    const remainder = (number - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    number = Math.floor((number - 1) / 26);
  }
  return result;
}
export async function exportXlsx(table: ExportTable) {
  table = await withSchoolDetails(table);
  const mod = await import("exceljs");
  const ExcelJS = mod.default ?? (mod as unknown as typeof mod.default);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = table.reportInfo?.generatedBy ?? "SchoolHub";
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(table.title.slice(0, 31).replace(/[\\/?*[\]:]/g, " ") || "Report", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.addRow(table.headers.map((value) => String(value)));
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
  table.rows.forEach((row) => sheet.addRow(row.map((value, index) => excelValue(value, columnType(table, index)))));
  if (table.totals) {
    const rowNumber = sheet.rowCount + 1;
    const rowValues = table.headers.map((_, index) => {
      if (index === 0) return table.totalLabel ?? String(table.totals?.[0] ?? "Total");
      const type = columnType(table, index);
      const hasValues = table.rows.some((row) => numericValue(row[index]) !== null);
      if (type === "number" || type === "money") {
        if (table.rows.length === 0) return 0;
        if (hasValues) {
          const col = excelCellFormulaColumn(index);
          return { formula: "SUM(" + col + "2:" + col + (rowNumber - 1) + ")" };
        }
      }
      return excelValue(table.totals?.[index] ?? null, type);
    });
    const totalRow = sheet.addRow(rowValues);
    totalRow.font = { bold: true };
    totalRow.border = { top: { style: "thin", color: { argb: "FF64748B" } } };
  }
  sheet.columns.forEach((column, index) => {
    const longest = Math.max(table.headers[index]?.length ?? 0, ...table.rows.map((row) => String(row[index] ?? "").length), String(table.totals?.[index] ?? "").length);
    column.width = Math.min(Math.max(longest + 2, 10), 42);
    const type = columnType(table, index);
    if (type === "money") column.numFmt = '#,##0.00;[Red](#,##0.00)';
    else if (type === "number") column.numFmt = "#,##0.##";
    else if (type === "date") column.numFmt = "yyyy-mm-dd";
  });
  const info = workbook.addWorksheet("Report info");
  info.addRows([["Field", "Value"], ...reportInfoEntries(table)]);
  info.getRow(1).font = { bold: true };
  info.columns = [{ width: 24 }, { width: 55 }];
  info.views = [{ state: "frozen", ySplit: 1 }];
  const buffer = await workbook.xlsx.writeBuffer();
  downloadXlsx(buffer, exportFileName(table.title, "xlsx"));
}
export async function exportPdf(table: ExportTable) {
  table = await withSchoolDetails(table);
  const modules = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const jsPDF = modules[0].jsPDF;
  const autoTable = modules[1].default;
  const doc = new jsPDF({ orientation: table.headers.length > 6 ? "landscape" : "portrait", unit: "pt", format: "a4" });
  const school = table.reportInfo?.school;
  const period = table.reportInfo?.period;
  doc.setFontSize(15);
  doc.setTextColor(25, 35, 50);
  const titleLines = doc.splitTextToSize(school ? school + " · " + table.title : table.title, doc.internal.pageSize.getWidth() - 72) as string[];
  doc.text(titleLines, 36, 36);
  doc.setFontSize(8);
  doc.setTextColor(100);
  const schoolDetails = table.reportInfo?.schoolDetails;
  const contacts = [schoolDetails?.code, schoolDetails?.address, schoolDetails?.phone, schoolDetails?.email, schoolDetails?.website].filter(Boolean).join(" · ");
  const subtitle = [contacts, schoolDetails?.motto, period ? "Period: " + period : "", "Generated " + (table.reportInfo?.generatedAt ? String(table.reportInfo.generatedAt) : new Date().toLocaleString()), table.reportInfo?.generatedBy ? "By " + table.reportInfo.generatedBy : ""].filter(Boolean).join(" · ");
  const subtitleLines = doc.splitTextToSize(subtitle, doc.internal.pageSize.getWidth() - 72) as string[];
  const subtitleY = 36 + titleLines.length * 17 + 3;
  doc.text(subtitleLines, 36, subtitleY);
  const tableStartY = subtitleY + subtitleLines.length * 9 + 5;
  const types = table.headers.map((_, index) => columnType(table, index));
  const body = table.rows.map((row) => row.map((cell, index) => displayCell(cell, types[index] ?? "text")));
  if (table.totals) body.push(displayTotals(table, types));
  autoTable(doc, { startY: tableStartY, head: [table.headers], body, styles: { fontSize: 7.5, cellPadding: 3, overflow: "linebreak" }, headStyles: { fillColor: [51, 65, 85] }, margin: { left: 36, right: 36, top: tableStartY, bottom: 34 } });
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    const pageHeight = doc.internal.pageSize.getHeight();
    const pageWidth = doc.internal.pageSize.getWidth();
    doc.setFontSize(8);
    doc.setTextColor(100);
    doc.text("Page " + page + " of " + pages, pageWidth - 36, pageHeight - 16, { align: "right" });
    if (table.confidential || /payroll|salary|payslip/i.test(table.title)) doc.text("CONFIDENTIAL", 36, pageHeight - 16);
  }
  doc.save(exportFileName(table.title, "pdf"));
}
const escapeHtml = (value: unknown) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export async function printTable(table: ExportTable) {
  const popup = platform.target === "desktop" ? null : window.open("", "_blank");
  if (platform.target !== "desktop" && !popup) throw new Error("The print window was blocked. Allow pop-ups for SchoolHub and try again.");
  if (popup) {
    popup.document.open();
    popup.document.write("<!doctype html><title>Preparing print view</title><p style='font:14px Arial,sans-serif;padding:24px'>Preparing your print view…</p>");
    popup.document.close();
  }
  table = await withSchoolDetails(table);
  const types = table.headers.map((_, index) => columnType(table, index));
  const row = (cells: string[], tag = "td") => "<tr>" + cells.map((cell, index) =>
    `<${tag}${types[index] === "money" || types[index] === "number" ? " class='num'" : ""}>${escapeHtml(cell)}</${tag}>`).join("") + "</tr>";
  const info = table.reportInfo;
  const details = info?.schoolDetails;
  const contacts = [details?.address, details?.phone, details?.email, details?.website].filter(Boolean).join("  |  ");
  const meta = ([["Period", info?.period], ...Object.entries(info?.filters ?? {}), ["Prepared by", info?.generatedBy],
    ["Printed", new Date(info?.generatedAt ?? Date.now()).toLocaleString("en-GB")], ["Records", table.rows.length]] as [string, unknown][])
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => `<div><small>${escapeHtml(key)}</small>${escapeHtml(value)}</div>`).join("");
  const confidential = table.confidential || /payroll|salary|payslip/i.test(table.title);
  const content = `<header><h1>${escapeHtml(info?.school ?? "SchoolHub")}</h1><p>${escapeHtml(contacts)}</p></header>`
    + `<h2>${escapeHtml(table.title)}${confidential ? " <em>Confidential</em>" : ""}</h2><div class="meta">${meta}</div>`
    + `<table><thead>${row(table.headers, "th")}</thead><tbody>`
    + table.rows.map((cells) => row(cells.map((cell, index) => displayCell(cell, types[index] ?? "text")))).join("")
    + (table.totals ? row(displayTotals(table, types)).replace("<tr>", "<tr class='totals'>") : "")
    + `</tbody></table><div class="sign"><span>Prepared by</span><span>Checked by</span><span>Approved by</span></div>`;
  if (platform.target === "desktop") {
    printDesktopTable(content);
    return;
  }
  if (!popup) return;
  const toolbar = `<nav><label>Orientation <select id="orient"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>`
    + `<label>Paper <select id="paper"><option>A4</option><option>A5</option><option>letter</option></select></label>`
    + `<label><input type="checkbox" id="compact"> Compact</label><label><input type="checkbox" id="signatures"> Signature lines</label>`
    + `<label>Colour <input type="color" id="accent" value="#1e3a5f"></label><button id="go">Print</button></nav>`;
  const doc = popup.document;
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(table.title)}</title><style>${printCss("body")}`
    + `body{margin:24px}nav{display:flex;flex-wrap:wrap;gap:14px;align-items:center;margin-bottom:20px;padding:10px;background:#f1f5f9;border-radius:8px}`
    + `@media print{body{margin:0}nav{display:none}}</style><style id="page"></style></head><body>${toolbar}${content}</body></html>`);
  doc.close();
  const get = (id: string) => doc.getElementById(id) as HTMLInputElement;
  // Remember the choices so the next print starts the same way.
  let saved: Record<string, string | boolean> = {};
  try { saved = JSON.parse(localStorage.getItem("schoolhub.print") ?? "{}"); } catch { /* use defaults */ }
  get("orient").value = String(saved.orient ?? (table.headers.length > 6 ? "landscape" : "portrait"));
  get("paper").value = String(saved.paper ?? "A4");
  get("accent").value = String(saved.accent ?? "#1e3a5f");
  get("compact").checked = saved.compact === true;
  get("signatures").checked = saved.signatures === true;
  const apply = () => {
    const choice = { orient: get("orient").value, paper: get("paper").value, accent: get("accent").value,
      compact: get("compact").checked, signatures: get("signatures").checked };
    get("page").textContent = `@page{size:${choice.paper} ${choice.orient};margin:12mm}body{--accent:${choice.accent}}`
      + (choice.compact ? "body th,body td{padding:2px 5px;font-size:10px}" : "")
      + (choice.signatures ? "body .sign{display:flex}" : "");
    try { localStorage.setItem("schoolhub.print", JSON.stringify(choice)); } catch { /* not remembered */ }
  };
  apply();
  doc.querySelector("nav")?.addEventListener("change", apply);
  get("go").addEventListener("click", () => popup.print());
}
/** One look for browser and desktop printing. */
function printCss(root: string) {
  const r = root + " ";
  return `${root}{font:12px system-ui,Arial,sans-serif;color:#111827;-webkit-print-color-adjust:exact;print-color-adjust:exact}`
    + `${r}header{border-bottom:3px solid var(--accent,#1e3a5f);padding-bottom:8px}${r}h1{margin:0;font-size:20px;color:var(--accent,#1e3a5f)}${r}header p{margin:3px 0 0;color:#6b7280}`
    + `${r}h2{font-size:15px;margin:14px 0 6px}${r}h2 em{font-size:10px;color:#b91c1c}${r}.meta{display:flex;flex-wrap:wrap;gap:6px 28px;margin-bottom:14px}${r}.meta small{display:block;color:#6b7280}`
    + `${r}table{width:100%;border-collapse:collapse}${r}thead{display:table-header-group}${r}tr{break-inside:avoid}`
    + `${r}th,${r}td{padding:6px 8px;text-align:left;vertical-align:top;border-bottom:1px solid #e5e7eb;overflow-wrap:anywhere}`
    + `${r}th{background:var(--accent,#1e3a5f);color:#fff}${r}tbody tr:nth-child(even){background:#f8fafc}${r}.num{text-align:right;font-variant-numeric:tabular-nums}`
    + `${r}.totals{font-weight:700;border-top:2px solid var(--accent,#1e3a5f)}${r}.sign{display:none;gap:32px;margin-top:48px;break-inside:avoid}${r}.sign span{flex:1;border-top:1px solid #111;padding-top:4px}`;
}
/** Print from the active webview instead of opening an unmanaged browser window. */
function printDesktopTable(content: string) {
  if (document.body.classList.contains("schoolhub-table-print")) return;
  const report = document.createElement("article");
  report.id = "schoolhub-print-table";
  // All user-provided report content was escaped before markup was assembled.
  report.innerHTML = content;
  const style = document.createElement("style");
  style.textContent = "@media screen{#schoolhub-print-table{display:none}}@media print{body.schoolhub-table-print{margin:0!important;overflow:visible!important}"
    + "body.schoolhub-table-print>:not(#schoolhub-print-table){display:none!important}#schoolhub-print-table,#schoolhub-print-table *{visibility:visible!important}}"
    + printCss("#schoolhub-print-table");
  document.head.append(style);
  document.body.append(report);
  document.body.classList.add("schoolhub-table-print");
  const cleanup = () => {
    document.body.classList.remove("schoolhub-table-print");
    report.remove();
    style.remove();
  };
  window.addEventListener("afterprint", cleanup, { once: true });
  try {
    window.print();
  } catch (error) {
    window.removeEventListener("afterprint", cleanup);
    cleanup();
    throw error;
  }
}

function schoolTitle(table: ExportTable) {
  return table.reportInfo?.school ? table.reportInfo.school + " · " + table.title : table.title;
}
