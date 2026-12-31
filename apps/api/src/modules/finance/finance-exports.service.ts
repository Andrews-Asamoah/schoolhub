import { Injectable, Logger, NotFoundException, BadRequestException } from "@nestjs/common";
import { Prisma, type School } from "@prisma/client";
import { formatPersonName } from "@schoolhub/shared";
import { MAX_REPORT_IMAGE_INPUT_BYTES, reportImageDataUrl } from "../assessments/report-images.js";
import { R2Service } from "../storage/r2.service.js";
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { ownTeacherPayslipScope } from "./teacher-payslips.js";
import { decryptPayrollDetails } from "./payroll/payroll-details-crypto.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { richTextPlainText, sanitizeRichText } from "../../common/rich-text.js";
import { buildFinanceWorkbook, type FinanceExportCell, type FinanceWorkbookInput } from "./finance-exports.helpers.js";

export interface FinanceExportFile {
  buffer: Buffer;
  fileName: string;
  contentType: string;
}

export interface FinanceExportContext {
  schoolId: string;
  actorId: string;
  ipAddress?: string;
  userAgent?: string;
  actorName?: string;
  from?: string;
  to?: string;
}

type ExportKind = "bills" | "payments" | "expenses" | "payroll" | "salaries";
type DateRange = { gte?: Date; lte?: Date };

const dayStart = (value: string) => new Date(value + "T00:00:00.000Z");
const dayEnd = (value: string) => new Date(value + "T23:59:59.999Z");
const isoDay = (value: Date | null | undefined) => value ? value.toISOString().slice(0, 10) : "";

function validateDate(value: string | undefined, label: string): Date | undefined {
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException("Enter " + label + " as YYYY-MM-DD.");
  const parsed = dayStart(value);
  if (Number.isNaN(parsed.getTime()) || isoDay(parsed) !== value) throw new BadRequestException("Enter a valid " + label + ".");
  return parsed;
}
function dateRange(from?: string, to?: string, dateOnly = false): DateRange | undefined {
  const start = validateDate(from, "start date");
  const end = validateDate(to, "end date");
  if (start && end && start.getTime() > end.getTime()) throw new BadRequestException("Start date must be before or equal to end date.");
  if (!start && !end) return undefined;
  return {
    ...(start ? { gte: start } : {}),
    ...(end ? { lte: dateOnly ? end : dayEnd(to!) } : {}),
  };
}
function asNumber(value: Prisma.Decimal | null | undefined): number | null {
  return value == null ? null : value.toNumber();
}
function studentName(student: { profile?: { firstName?: string | null; otherNames?: string | null; lastName?: string | null } | null; admissionNumber?: string | null } | null | undefined) {
  const name = formatPersonName(student?.profile);
  return name || student?.admissionNumber || "Unidentified student";
}
function formatMoney(value: Prisma.Decimal): string {
  const fixed = value.toFixed(2);
  const negative = fixed.startsWith("-");
  const absolute = negative ? fixed.slice(1) : fixed;
  const [whole = "0", fraction = "00"] = absolute.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return "GHS " + (negative ? "-" : "") + grouped + "." + fraction;
}

const smallNumbers = ["zero","one","two","three","four","five","six","seven","eight","nine","ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen"];
const tensWords = ["","","twenty","thirty","forty","fifty","sixty","seventy","eighty","ninety"];
function underThousand(value: number): string {
  const parts: string[] = [];
  if (value >= 100) {
    parts.push(smallNumbers[Math.floor(value / 100)] + " hundred");
    value %= 100;
  }
  if (value >= 20) {
    parts.push(tensWords[Math.floor(value / 10)] + (value % 10 ? "-" + smallNumbers[value % 10] : ""));
  } else if (value > 0) {
    parts.push(smallNumbers[value]);
  }
  return parts.join(" ");
}
function integerWords(input: bigint): string {
  if (input === 0n) return "zero";
  if (input < 0n) return "minus " + integerWords(-input);
  const scales = ["", "thousand", "million", "billion", "trillion", "quadrillion", "quintillion"];
  const parts: string[] = [];
  let value = input;
  let scaleIndex = 0;
  while (value > 0n) {
    const group = Number(value % 1000n);
    if (group) parts.unshift(underThousand(group) + (scales[scaleIndex] ? " " + scales[scaleIndex] : ""));
    value /= 1000n;
    scaleIndex += 1;
  }
  return parts.join(" ");
}
function amountInWords(value: Prisma.Decimal): string {
  const fixed = value.toFixed(2);
  const negative = fixed.startsWith("-");
  const absolute = negative ? fixed.slice(1) : fixed;
  const [whole = "0", fraction = "00"] = absolute.split(".");
  return (negative ? "minus " : "") + integerWords(BigInt(whole)) + " Ghana cedis and " + integerWords(BigInt(fraction)) + " pesewas";
}
function primaryRgb(color: string | null | undefined): [number, number, number] {
  const normalized = (color ?? "").trim();
  const match = /^#?([0-9a-f]{6})$/i.exec(normalized);
  if (!match) return [37, 99, 235];
  const hex = match[1]!;
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

@Injectable()
export class FinanceExportsService {
  private readonly logger = new Logger(FinanceExportsService.name);

  constructor(private readonly prisma: PrismaService, private readonly r2: R2Service) {}

  private async schoolLogo(school: School): Promise<string | null> {
    if (!school.logo) return null;
    const key = this.r2.keyFromUrl(school.logo);
    if (!key?.startsWith(this.r2.keys.schoolPrefix(school.id))) return null;
    try {
      const bytes = await this.r2.read(key, MAX_REPORT_IMAGE_INPUT_BYTES);
      const logo = await reportImageDataUrl(bytes, { maxWidth: 54, maxHeight: 54, format: "png" });
      if (logo) return logo;
    } catch {
      // A storage outage must not prevent a school from issuing its financial documents.
    }
    this.logger.warn(`Could not embed the logo for school ${school.id}.`);
    return null;
  }

  private async school(schoolId: string): Promise<School> {
    const school = await this.prisma.client.school.findUnique({ where: { id: schoolId } });
    if (!school) throw new NotFoundException("School not found.");
    return school;
  }

  private async auditExport(context: FinanceExportContext, exportType: string, rowCount: number, filters: Record<string, string | undefined>) {
    // The export has already been generated successfully. Fail closed if this audit record cannot be persisted.
    await this.prisma.client.auditLog.create({
      data: {
        userId: context.actorId,
        schoolId: context.schoolId,
        action: "SCHOOL_ACCESSED",
        entityType: "FINANCE_EXPORT",
        entityId: exportType,
        newValues: {
          exportType,
          rowCount,
          filters: Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined)),
          generatedAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
        ipAddress: context.ipAddress ?? null,
        userAgent: context.userAgent ?? null,
      },
    });
  }

  async exportExcel(context: FinanceExportContext, kind: ExportKind): Promise<FinanceExportFile> {
    const school = await this.school(context.schoolId);
    const issuedAt = new Date().toISOString();
    const period = (context.from ?? "All dates") + " to " + (context.to ?? "present");
    const reportInfo = {
      School: school.name,
      "School code": school.code,
      Period: period,
      "Generated by": context.actorName ?? context.actorId,
      "Generated at": issuedAt,
      ...(context.from ? { From: context.from } : {}),
      ...(context.to ? { To: context.to } : {}),
    };
    const generatedAt = new Date();
    let input: FinanceWorkbookInput;
    let fileName: string;
    let rowCount = 0;

    if (kind === "bills") {
      const range = dateRange(context.from, context.to);
      const records = await this.prisma.client.bill.findMany({
        where: { schoolId: context.schoolId, ...(range ? { issuedAt: range } : {}) },
        orderBy: [{ issuedAt: "asc" }, { id: "asc" }],
        include: {
          student: { select: { admissionNumber: true, profile: { select: { firstName: true, otherNames: true, lastName: true } } } },
          class: { select: { name: true } },
          academicYear: { select: { name: true } },
          term: { select: { name: true } },
        },
      });
      rowCount = records.length;
      input = {
        title: "Invoice register",
        headers: ["Invoice", "Student", "Admission number", "Class", "Academic year", "Term", "Issued", "Due date", "Gross (GHS)", "Discount (GHS)", "Total billed (GHS)", "Paid (GHS)", "Balance (GHS)", "Status"],
        columnTypes: ["text","text","text","text","text","text","date","date","money","money","money","money","money","text"],
        rows: records.map((row) => [
          row.billNumber, studentName(row.student), row.student.admissionNumber ?? "", row.class?.name ?? "",
          row.academicYear.name, row.term?.name ?? "", row.issuedAt, row.dueDate, asNumber(row.grossAmount), asNumber(row.discountAmount),
          asNumber(row.totalAmount), asNumber(row.paidAmount), asNumber(row.balanceAmount), row.status,
        ] as FinanceExportCell[]),
        totalColumns: [8,9,10,11,12],
        totalLabel: "Totals",
        reportInfo,
      };
      fileName = "schoolhub-invoice-register.xlsx";
    } else if (kind === "payments") {
      const range = dateRange(context.from, context.to, true);
      const records = await this.prisma.client.payment.findMany({
        where: { schoolId: context.schoolId, ...(range ? { paymentDate: range } : {}) },
        orderBy: [{ paymentDate: "asc" }, { id: "asc" }],
        include: {
          student: { select: { admissionNumber: true, profile: { select: { firstName: true, otherNames: true, lastName: true } } } },
          bill: { select: { billNumber: true } },
        },
      });
      rowCount = records.length;
      input = {
        title: "Payment register",
        headers: ["Receipt", "Date", "Student", "Admission number", "Invoice", "Method", "Reference", "Status", "Amount (GHS)"],
        columnTypes: ["text","date","text","text","text","text","text","text","money"],
        rows: records.map((row) => [row.paymentNumber, row.paymentDate, studentName(row.student), row.student.admissionNumber ?? "", row.bill?.billNumber ?? "Unallocated", row.paymentMethod, row.referenceNumber ?? "", row.status, asNumber(row.amount)] as FinanceExportCell[]),
        totalColumns: [8],
        totalLabel: "Totals",
        reportInfo,
      };
      fileName = "schoolhub-payment-register.xlsx";
    } else if (kind === "expenses") {
      const range = dateRange(context.from, context.to, true);
      const records = await this.prisma.client.expense.findMany({
        where: {  voidedAt: null, schoolId: context.schoolId, ...(range ? { date: range } : {}) },
        orderBy: [{ date: "asc" }, { id: "asc" }],
        include: {
          registryCategory: { select: { name: true } },
          customCategory: { select: { name: true } },
          recordedBy: { select: { name: true } },
        },
      });
      rowCount = records.length;
      input = {
        title: "Expense register",
        headers: ["Date", "Voucher", "Description", "Payee", "Expense category", "Accounting group", "Payment method", "Cheque", "Reference", "Amount (GHS)", "Recorded by"],
        columnTypes: ["date","text","text","text","text","text","text","text","text","money","text"],
        rows: records.map((row) => [
          row.date, row.voucherNumber ?? "", row.description, row.payee ?? "",
          row.registryCategory?.name ?? row.customCategory?.name ?? "Uncategorised", row.category ?? "",
          row.paymentMethod, row.checkNumber ?? "", row.referenceNumber ?? "", asNumber(row.amount), row.recordedBy?.name ?? "",
        ] as FinanceExportCell[]),
        totalColumns: [9],
        totalLabel: "Totals",
        reportInfo,
      };
      fileName = "schoolhub-expense-register.xlsx";
    } else if (kind === "salaries") {
      const [teachers, staff] = await Promise.all([
        this.prisma.client.teacher.findMany({
          where: { schoolId: context.schoolId, isActive: true, deletedAt: null },
          select: {
            teacherId: true,
            staffNumber: true,
            firstName: true,
            lastName: true,
            monthlySalary: true,
            profile: { select: { firstName: true, lastName: true } },
          },
        }),
        this.prisma.client.staff.findMany({
          where: { schoolId: context.schoolId, isActive: true, deletedAt: null },
          select: {
            staffId: true,
            staffNumber: true,
            monthlySalary: true,
            profile: { select: { firstName: true, lastName: true } },
          },
        }),
      ]);
      const employees = [
        ...teachers.map((person) => ({
          type: "TEACHER",
          identifier: person.staffNumber || person.teacherId,
          name: [person.profile?.firstName || person.firstName, person.profile?.lastName || person.lastName].filter(Boolean).join(" ").trim() || person.teacherId,
          monthlySalary: person.monthlySalary,
        })),
        ...staff.map((person) => ({
          type: "STAFF",
          identifier: person.staffNumber || person.staffId,
          name: [person.profile.firstName, person.profile.lastName].filter(Boolean).join(" ").trim() || person.staffId,
          monthlySalary: person.monthlySalary,
        })),
      ].sort((a, b) => a.name.localeCompare(b.name));
      rowCount = employees.length;
      input = {
        title: "Confidential salary register",
        headers: ["Employee", "Employee ID", "Employee type", "Monthly salary (GHS)", "Salary configured"],
        columnTypes: ["text", "text", "text", "money", "text"],
        rows: employees.map((person) => [person.name, person.identifier, person.type, asNumber(person.monthlySalary), person.monthlySalary == null ? "No" : "Yes"]),
        totalColumns: [3],
        totalLabel: "Total monthly salary",
        reportInfo: { ...reportInfo, Confidentiality: "Confidential employee salary information" },
      };
      fileName = "schoolhub-confidential-salary-register.xlsx";
    } else {
      const periodFrom = validateDate(context.from, "start date");
      const periodTo = validateDate(context.to, "end date");
      if (periodFrom && periodTo && periodFrom.getTime() > periodTo.getTime()) {
        throw new BadRequestException("Start date must be before or equal to end date.");
      }
      const allRecords = await this.prisma.client.payrollRecord.findMany({
        where: { schoolId: context.schoolId },
        orderBy: [{ year: "asc" }, { month: "asc" }, { id: "asc" }],
        include: {
          payslips: {
            where: { schoolId: context.schoolId },
            include: {
              staff: { select: { staffId: true, profile: { select: { firstName: true, lastName: true } } } },
              teacher: { select: { teacherId: true, profile: { select: { firstName: true, lastName: true } } } },
            },
          },
        },
      });
      // Payroll periods are represented by month/year, not a timestamp. Filter against the run month rather than createdAt.
      const records = allRecords.filter((run) => {
        const monthStart = new Date(Date.UTC(run.year, run.month - 1, 1));
        const monthEnd = new Date(Date.UTC(run.year, run.month, 0, 23, 59, 59, 999));
        return (!periodFrom || monthEnd.getTime() >= periodFrom.getTime()) &&
          (!periodTo || monthStart.getTime() <= dayEnd(context.to!).getTime());
      });
      rowCount = records.reduce((count, record) => count + record.payslips.length, 0);
      input = {
        title: "Confidential payroll register",
        headers: ["Period", "Run status", "Employee", "Employee ID", "Basic (GHS)", "Allowances (GHS)", "Gross (GHS)", "Employee SSNIT (GHS)", "PAYE (GHS)", "Employer SSNIT (GHS)", "Other deductions (GHS)", "Net pay (GHS)", "Payment status"],
        columnTypes: ["text","text","text","text","money","money","money","money","money","money","money","money","text"],
        rows: records.flatMap((run) => run.payslips.map((slip) => [
          String(run.year) + "-" + String(run.month).padStart(2,"0"), run.status,
          studentName({ profile: slip.staff?.profile ?? slip.teacher?.profile, admissionNumber: slip.staff?.staffId ?? slip.teacher?.teacherId }),
          slip.staff?.staffId ?? slip.teacher?.teacherId ?? "",
          asNumber(slip.basicSalary), asNumber(slip.allowances), asNumber(slip.grossSalary), asNumber(slip.ssnitEmployee), asNumber(slip.incomeTax), asNumber(slip.ssnitEmployer), asNumber(slip.otherDeductions), asNumber(slip.netSalary), slip.paymentStatus,
        ] as FinanceExportCell[])),
        totalColumns: [4,5,6,7,8,9,10,11],
        totalLabel: "Totals",
        reportInfo: { ...reportInfo, Confidentiality: "Confidential payroll and salary information" },
      };
      fileName = "schoolhub-confidential-payroll-register.xlsx";
    }

    input.reportInfo = { ...input.reportInfo, "Generated at": generatedAt.toLocaleString("en-GH") };
    const buffer = await buildFinanceWorkbook(input);
    await this.auditExport(context, kind + ".xlsx", rowCount, { from: context.from, to: context.to });
    return {
      buffer,
      fileName,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }

  private async pdfDocument(school: School, title: string, reference: string) {
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const logo = await this.schoolLogo(school);
    const headerTextWidth = pageWidth - (logo ? 142 : 72);
    const [red, green, blue] = primaryRgb(school.primaryColor);
    doc.setFillColor(red, green, blue);
    doc.rect(0, 0, pageWidth, 78, "F");
    if (logo) {
      const { width, height } = doc.getImageProperties(logo);
      const scale = Math.min(46 / width, 46 / height);
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(pageWidth - 90, 12, 54, 54, 5, 5, "F");
      doc.addImage(logo, "PNG", pageWidth - 63 - width * scale / 2, 39 - height * scale / 2, width * scale, height * scale);
    }
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.setFont("helvetica", "bold");
    doc.text(school.name, 36, 25, { maxWidth: headerTextWidth });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    const contact = [school.code, school.address, school.phone, school.email, school.website].filter(Boolean).join(" · ");
    doc.text(contact || "School finance office", 36, 48, { maxWidth: headerTextWidth });
    if (school.motto) doc.text(school.motto, 36, 65, { maxWidth: headerTextWidth });
    doc.setTextColor(25, 35, 50);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text(title, 36, 106, { maxWidth: pageWidth - 72 });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text("Document reference: " + reference + " · Created " + new Date().toLocaleString("en-GH"), 36, 122, { maxWidth: pageWidth - 72 });
    return { doc, pageWidth };
  }

  private finishPdf(doc: jsPDF, kind: string, confidential = false, watermark?: "VOID" | "REVERSED") {
    const pageCount = doc.getNumberOfPages();
    for (let page = 1; page <= pageCount; page += 1) {
      doc.setPage(page);
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      if (watermark) {
        doc.setTextColor(190, 35, 45);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(28);
        doc.text(watermark, pageWidth / 2, pageHeight / 2, { align: "center", angle: 25 });
      }
      doc.setTextColor(100, 110, 120);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      if (confidential) doc.text("CONFIDENTIAL", 36, pageHeight - 18);
      doc.text("SchoolHub · " + kind + " · Page " + page + " of " + pageCount, pageWidth - 36, pageHeight - 18, { align: "right" });
    }
  }

  private pdfBuffer(doc: jsPDF): Buffer {
    return Buffer.from(doc.output("arraybuffer"));
  }

  private async findBill(schoolId: string, billId: string) {
    const bill = await this.prisma.client.bill.findFirst({
      where: { id: billId, schoolId },
      include: {
        student: { select: { id: true, admissionNumber: true, profile: { select: { firstName: true, otherNames: true, lastName: true } } } },
        class: { select: { name: true } },
        academicYear: { select: { name: true } },
        term: { select: { name: true } },
        items: { orderBy: { createdAt: "asc" } },
        concessions: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!bill) throw new NotFoundException("Invoice not found.");
    return bill;
  }

  async invoicePdf(context: FinanceExportContext, billId: string): Promise<FinanceExportFile> {
    const school = await this.school(context.schoolId);
    const bill = await this.findBill(context.schoolId, billId);
    const { doc, pageWidth } = await this.pdfDocument(school, "Student invoice", bill.billNumber);
    const margin = { left: 36, right: 36, bottom: 40 };
    const columnWidth = (pageWidth - margin.left - margin.right) / 2;
    const tableEnd = () => (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 136;
    autoTable(doc, {
      startY: 136,
      body: [
        ["Student: " + studentName(bill.student), "Admission number: " + (bill.student.admissionNumber ?? "—")],
        ["Class: " + (bill.class?.name ?? "—"), "Academic period: " + bill.academicYear.name + (bill.term?.name ? " · " + bill.term.name : "")],
        ["Issued: " + isoDay(bill.issuedAt), "Due date: " + (isoDay(bill.dueDate) || "—")],
      ],
      theme: "plain",
      styles: { fontSize: 9, cellPadding: { top: 3, bottom: 3, left: 0, right: 6 } },
      columnStyles: { 0: { cellWidth: columnWidth }, 1: { cellWidth: columnWidth } },
      margin,
    });
    autoTable(doc, {
      startY: tableEnd() + 10,
      head: [["Fee item", "Qty", "Unit amount", "Line total", "Discount"]],
      body: bill.items.map((item) => [
        item.description, String(item.quantity), formatMoney(item.amount), formatMoney(item.totalAmount), formatMoney(item.discountAmount),
      ]),
      styles: { fontSize: 8, cellPadding: 5 },
      headStyles: { fillColor: primaryRgb(school.primaryColor) },
      margin,
    });
    const totals = [
      ["Gross fees", formatMoney(bill.grossAmount)],
      ["Discounts and scholarships", formatMoney(bill.discountAmount)],
      ["Total billed", formatMoney(bill.totalAmount)],
      ["Payments recorded", formatMoney(bill.paidAmount)],
      ["Balance due", formatMoney(bill.balanceAmount)],
    ];
    autoTable(doc, {
      startY: tableEnd() + 12, body: totals, theme: "plain", pageBreak: "avoid",
      styles: { fontSize: 9, cellPadding: 3 }, columnStyles: { 1: { halign: "right" } },
      margin: { ...margin, left: pageWidth / 2, bottom: 70 },
    });
    autoTable(doc, {
      startY: tableEnd() + 9,
      body: [["Amount due in words: " + amountInWords(bill.balanceAmount)], ["Status: " + bill.status]],
      theme: "plain", pageBreak: "avoid",
      styles: { fontSize: 8, cellPadding: { top: 2, bottom: 2, left: 0, right: 0 } },
      margin,
    });
    if (bill.notes?.trim()) {
      autoTable(doc, {
        startY: tableEnd() + 7,
        head: [["Message from the school"]],
        body: [[richTextPlainText(sanitizeRichText(bill.notes))]],
        styles: { fontSize: 8, cellPadding: 5, overflow: "linebreak" },
        headStyles: { fillColor: primaryRgb(school.primaryColor) },
        margin,
      });
    }
    this.finishPdf(doc, "Invoice", false, ["CANCELLED", "WAIVED"].includes(bill.status) ? "VOID" : undefined);
    const buffer = this.pdfBuffer(doc);
    await this.auditExport(context, "invoice.pdf", bill.items.length + 1, {});
    return { buffer, fileName: "invoice-" + bill.billNumber + ".pdf", contentType: "application/pdf" };
  }

  async receiptPdf(context: FinanceExportContext, paymentId: string): Promise<FinanceExportFile> {
    const school = await this.school(context.schoolId);
    const payment = await this.prisma.client.payment.findFirst({
      where: { id: paymentId, schoolId: context.schoolId },
      include: {
        student: { select: { admissionNumber: true, profile: { select: { firstName: true, otherNames: true, lastName: true } } } },
        bill: { select: { billNumber: true } },
        recordedBy: { select: { name: true, email: true } },
      },
    });
    if (!payment) throw new NotFoundException("Receipt not found.");
    const { doc } = await this.pdfDocument(school, "Payment receipt", payment.paymentNumber);
    const fields = [
      ["Student", studentName(payment.student)],
      ["Admission number", payment.student.admissionNumber ?? "—"],
      ["Invoice", payment.bill?.billNumber ?? "Unallocated receipt"],
      ["Date", isoDay(payment.paymentDate)],
      ["Payment method", payment.paymentMethod.replaceAll("_", " ")],
      ["Transaction reference", payment.referenceNumber ?? "—"],
      ["Status", payment.status],
      ["Recorded by", payment.recordedBy?.name ?? payment.recordedBy?.email ?? "School accounts"],
      ["Amount received", formatMoney(payment.amount)],
      ["Amount in words", amountInWords(payment.amount)],
    ];
    autoTable(doc, { startY: 154, body: fields, theme: "plain", styles: { fontSize: 9, cellPadding: 6 }, columnStyles: { 0: { fontStyle: "bold", cellWidth: 130 } }, margin: { left: 36, right: 36, bottom: 48 } });
    doc.setFontSize(8);
    doc.text("This document reflects the stored SchoolHub payment record; it does not independently verify an external bank or mobile-money transaction.", 36, ((doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 220) + 24, { maxWidth: 520 });
    const watermark = payment.reversedAt || payment.status === "REFUNDED" ? "REVERSED" : payment.status === "CANCELLED" ? "VOID" : undefined;
    this.finishPdf(doc, "Receipt", false, watermark);
    const buffer = this.pdfBuffer(doc);
    await this.auditExport(context, "receipt.pdf", fields.length, {});
    return { buffer, fileName: "receipt-" + payment.paymentNumber + ".pdf", contentType: "application/pdf" };
  }

  async studentStatementPdf(context: FinanceExportContext, studentId: string): Promise<FinanceExportFile> {
    const school = await this.school(context.schoolId);
    const student = await this.prisma.client.student.findFirst({
      where: { id: studentId, schoolId: context.schoolId },
      select: { id: true, admissionNumber: true, profile: { select: { firstName: true, otherNames: true, lastName: true } } },
    });
    if (!student) throw new NotFoundException("Student not found.");
    const [bills, payments] = await Promise.all([
      this.prisma.client.bill.findMany({
        where: { schoolId: context.schoolId, studentId },
        orderBy: [{ issuedAt: "asc" }, { id: "asc" }],
        select: { billNumber: true, issuedAt: true, totalAmount: true, status: true, term: { select: { name: true } }, academicYear: { select: { name: true } } },
      }),
      this.prisma.client.payment.findMany({
        where: { schoolId: context.schoolId, studentId },
        orderBy: [{ paymentDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        select: { paymentNumber: true, paymentDate: true, amount: true, status: true, reversedAt: true, bill: { select: { billNumber: true } } },
      }),
    ]);
    type StatementEntry = { date: Date; reference: string; description: string; debit: Prisma.Decimal; credit: Prisma.Decimal; sort: number };
    const entries: StatementEntry[] = [];
    for (const bill of bills) {
      if (bill.status === "CANCELLED" || bill.status === "WAIVED") continue;
      entries.push({
        date: bill.issuedAt,
        reference: bill.billNumber,
        description: "Invoice" + (bill.academicYear?.name ? " · " + bill.academicYear.name : "") + (bill.term?.name ? " · " + bill.term.name : ""),
        debit: bill.totalAmount,
        credit: new Prisma.Decimal(0),
        sort: 0,
      });
    }
    for (const payment of payments) {
      const reversed = !!payment.reversedAt || payment.status === "REFUNDED" || payment.status === "CANCELLED";
      if (payment.status === "COMPLETED" || payment.reversedAt || payment.status === "REFUNDED") {
        entries.push({
          date: payment.paymentDate,
          reference: payment.paymentNumber,
          description: "Receipt" + (payment.bill?.billNumber ? " · " + payment.bill.billNumber : " · Unallocated"),
          debit: new Prisma.Decimal(0),
          credit: payment.amount,
          sort: 1,
        });
        if (reversed) {
          entries.push({
            date: payment.reversedAt ?? payment.paymentDate,
            reference: payment.paymentNumber,
            description: payment.status === "REFUNDED" ? "Refund / reversal" : "Voided receipt",
            debit: payment.amount,
            credit: new Prisma.Decimal(0),
            sort: 2,
          });
        }
      }
    }
    entries.sort((a,b) => a.date.getTime() - b.date.getTime() || a.sort - b.sort || a.reference.localeCompare(b.reference));
    const rangeStart = validateDate(context.from, "start date");
    const rangeEnd = validateDate(context.to, "end date");
    if (rangeStart && rangeEnd && rangeStart.getTime() > rangeEnd.getTime()) {
      throw new BadRequestException("Start date must be before or equal to end date.");
    }
    const rangeEndInclusive = context.to ? dayEnd(context.to) : undefined;
    const inSelectedPeriod = (entry: StatementEntry) =>
      (!rangeStart || entry.date.getTime() >= rangeStart.getTime()) &&
      (!rangeEndInclusive || entry.date.getTime() <= rangeEndInclusive.getTime());
    const openingBalance = entries
      .filter((entry) => rangeStart && entry.date.getTime() < rangeStart.getTime())
      .reduce((balance, entry) => balance.plus(entry.debit).minus(entry.credit), new Prisma.Decimal(0));
    const visibleEntries = entries.filter(inSelectedPeriod);
    let balance = openingBalance;
    const rows = visibleEntries.map((entry) => {
      balance = balance.plus(entry.debit).minus(entry.credit);
      return [isoDay(entry.date), entry.reference, entry.description, formatMoney(entry.debit), formatMoney(entry.credit), formatMoney(balance)];
    });
    const { doc } = await this.pdfDocument(school, "Student statement of account", student.admissionNumber ?? student.id);
    doc.setFontSize(10);
    doc.text("Student: " + studentName(student), 36, 150);
    doc.text("Admission number: " + (student.admissionNumber ?? "—"), 36, 166);
    doc.setFontSize(8);
    const periodLabel = context.from || context.to ? "Period: " + (context.from ?? "All history") + " to " + (context.to ?? "Present") : "Period: All available history";
    doc.text(periodLabel, 36, 184);
    doc.text("Opening balance for this period: " + formatMoney(openingBalance), 36, 198);
    doc.setFontSize(7.5);
    doc.text("Opening balance is calculated from available earlier bill/payment history; no separate opening balance is stored in this model.", 36, 211, { maxWidth: 520 });
    autoTable(doc, {
      startY: 224,
      head: [["Date", "Reference", "Description", "Debit", "Credit", "Running balance"]],
      body: rows,
      styles: { fontSize: 7.5, cellPadding: 4 },
      headStyles: { fillColor: primaryRgb(school.primaryColor) },
      columnStyles: { 0: { cellWidth: 52 }, 1: { cellWidth: 78 }, 2: { cellWidth: 150 }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } },
      margin: { left: 30, right: 30, bottom: 38 },
    });
    const y = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 230;
    autoTable(doc, { startY: y + 12, body: [["Closing balance", formatMoney(balance)]], theme: "plain", styles: { fontSize: 10, fontStyle: "bold" }, columnStyles: { 1: { halign: "right" } }, margin: { left: 320, right: 30 } });
    this.finishPdf(doc, "Student statement");
    const buffer = this.pdfBuffer(doc);
    await this.auditExport(context, "student-statement.pdf", visibleEntries.length, { from: context.from, to: context.to });
    return { buffer, fileName: "student-statement-" + (student.admissionNumber ?? student.id) + ".pdf", contentType: "application/pdf" };
  }

  async payslipPdf(context: FinanceExportContext, payslipId: string, options?: { ownTeacherPayslip: true }): Promise<FinanceExportFile> {
    const slip = await this.prisma.client.payslip.findFirst({
      where: {
        id: payslipId, schoolId: context.schoolId,
        ...(options?.ownTeacherPayslip ? ownTeacherPayslipScope(context.schoolId, context.actorId) : {}),
      },
      include: {
        payrollRecord: { select: { id: true, month: true, year: true, status: true, schoolId: true } },
        staff: { select: { staffId: true, profile: { select: { firstName: true, otherNames: true, lastName: true } } } },
        teacher: { select: { teacherId: true, profile: { select: { firstName: true, otherNames: true, lastName: true } } } },
      },
    });
    if (!slip || slip.payrollRecord.schoolId !== context.schoolId) throw new NotFoundException("Payslip not found.");

    const school = await this.school(context.schoolId);
    const period = String(slip.payrollRecord.year) + "-" + String(slip.payrollRecord.month).padStart(2, "0");
    const employee = studentName({
      profile: slip.staff?.profile ?? slip.teacher?.profile,
      admissionNumber: slip.staff?.staffId ?? slip.teacher?.teacherId,
    });
    const employeeId = slip.staff?.staffId ?? slip.teacher?.teacherId ?? "—";
    const { doc } = await this.pdfDocument(school, "Confidential employee payslip", employeeId);
    doc.setFontSize(10);
    doc.text("Employee: " + employee, 36, 152);
    doc.text("Employee ID: " + employeeId, 36, 168);
    doc.text("Payroll period: " + period, 36, 184);
    doc.text("Run status: " + slip.payrollRecord.status + " · Payment status: " + slip.paymentStatus, 36, 200);
    autoTable(doc, {
      startY: 218,
      head: [["Pay item", "Amount (GHS)"]],
      body: [
        ["Basic salary", formatMoney(slip.basicSalary)],
        ["Allowances", formatMoney(slip.allowances)],
        ["Gross pay", formatMoney(slip.grossSalary)],
        ["Employee SSNIT", formatMoney(slip.ssnitEmployee)],
        ["PAYE", formatMoney(slip.incomeTax)],
        ["Other deductions", formatMoney(slip.otherDeductions)],
        ["Total deductions", formatMoney(slip.grossSalary.minus(slip.netSalary))],
        ["Net pay", formatMoney(slip.netSalary)],
        ["Employer SSNIT (memo)", formatMoney(slip.ssnitEmployer)],
      ],
      styles: { fontSize: 9, cellPadding: 6 },
      headStyles: { fillColor: primaryRgb(school.primaryColor) },
      didParseCell: (cell) => {
        const label = (cell.row.raw as string[])[0] ?? "";
        if (cell.section === "body" && ["Gross pay", "Total deductions", "Net pay"].includes(label)) cell.cell.styles.fontStyle = "bold";
      },
      columnStyles: { 1: { halign: "right" } },
      margin: { left: 36, right: 36, bottom: 46 },
    });
    const y = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 340;
    doc.setFontSize(8);
    doc.text("Net pay in words: " + amountInWords(slip.netSalary), 36, y + 22, { maxWidth: 520 });
    this.finishPdf(doc, "Payslip", true, slip.payrollRecord.status === "CANCELLED" ? "VOID" : undefined);
    const buffer = this.pdfBuffer(doc);
    await this.auditExport(context, "payslip.pdf", 1, { from: period });
    return {
      buffer,
      fileName: "confidential-payslip-" + period + "-" + employeeId + ".pdf",
      contentType: "application/pdf",
    };
  }

  async payrollTier2Excel(context: FinanceExportContext, recordId: string): Promise<FinanceExportFile> {
    const db = this.prisma.client;
    const run = await db.payrollRecord.findFirst({
      where: { id: recordId, schoolId: context.schoolId },
      select: { month: true, year: true, status: true, payslips: {
        where: { schoolId: context.schoolId },
        select: {
          basicSalary: true, tier2Contribution: true, teacherId: true, staffId: true,
          staff: { select: { staffId: true, staffNumber: true, profile: { select: { firstName: true, lastName: true } } } },
          teacher: { select: { teacherId: true, staffNumber: true, firstName: true, lastName: true, profile: { select: { firstName: true, lastName: true } } } },
        },
      } },
    });
    if (!run) throw new NotFoundException("Payroll run not found.");
    if (run.status !== "APPROVED" && run.status !== "PAID") {
      throw new BadRequestException("Approve the payroll run before downloading the Tier 2 schedule.");
    }
    if (!run.payslips.length || run.payslips.some(slip => slip.tier2Contribution === null)) {
      throw new BadRequestException("This run has no saved Tier 2 allocation. Generate a new draft with an approved Tier 2 scheme.");
    }
    const details = await db.payrollPaymentDetails.findMany({
      where: { schoolId: context.schoolId, OR: [
        { teacherId: { in: run.payslips.flatMap(slip => slip.teacherId ? [slip.teacherId] : []) } },
        { staffId: { in: run.payslips.flatMap(slip => slip.staffId ? [slip.staffId] : []) } },
      ] },
      select: { teacherId: true, staffId: true, encryptedData: true },
    });
    const byEmployee = new Map(details.map(detail => [
      detail.teacherId ? `TEACHER:${detail.teacherId}` : `STAFF:${detail.staffId}`, detail.encryptedData,
    ]));
    let missing = 0;
    const ssnitNumbers = new Set<string>();
    const rows = run.payslips.map((slip, index) => {
      const kind = slip.teacherId ? "TEACHER" : "STAFF";
      const employeeId = slip.teacherId ?? slip.staffId;
      const sealed = byEmployee.get(`${kind}:${employeeId}`);
      const paymentDetails = sealed && employeeId
        ? decryptPayrollDetails(context.schoolId, kind, employeeId, sealed) : null;
      const ssnit = paymentDetails?.ssnitNumber ?? "";
      if (!ssnit) missing++;
      else if (ssnitNumbers.has(ssnit)) {
        throw new BadRequestException("A SSNIT number appears on more than one payslip. Check the employees’ payment details before exporting.");
      } else {
        ssnitNumbers.add(ssnit);
      }
      const profile = slip.teacher?.profile ?? slip.teacher ?? slip.staff?.profile;
      const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(" ");
      const employeeNumber = slip.teacher?.staffNumber || slip.staff?.staffNumber || slip.teacher?.teacherId || slip.staff?.staffId || "";
      return [index + 1, name, employeeNumber, ssnit, paymentDetails?.tier2MemberNumber ?? "",
        Number(slip.basicSalary), Number(slip.tier2Contribution)];
    });
    if (missing) {
      throw new BadRequestException(`Add SSNIT numbers for all employees before exporting. ${missing} payslip(s) are missing a number.`);
    }
    const school = await this.school(context.schoolId);
    const period = `${run.year}-${String(run.month).padStart(2, "0")}`;
    const buffer = await buildFinanceWorkbook({
      title: "Tier 2 contributions",
      headers: ["No.", "Employee", "Staff number", "SSNIT number", "Tier 2 member number", "Basic salary (GHS)", "Tier 2 contribution (GHS)"],
      columnTypes: ["number", "text", "text", "text", "text", "money", "money"],
      rows,
      totalColumns: [5, 6],
      reportInfo: {
        School: school.name, Period: period, Run: recordId, "Generated by": context.actorName ?? context.actorId,
        "Generated at": new Date().toISOString(),
        Source: "Contribution amounts are from the saved run. SSNIT numbers are from current employee payroll details.",
        Confidentiality: "Confidential pension information",
      },
    });
    await this.auditExport(context, "tier-2.xlsx", rows.length, { recordId });
    return {
      buffer, fileName: `schoolhub-tier-2-${period}.xlsx`,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }

  /**
   * Monthly statutory schedules built from an approved run: the GRA PAYE return (needs each employee's TIN)
   * and the SSNIT Tier 1 contribution schedule (needs each employee's SSNIT number). Amounts are the saved
   * run's; identifiers come from current payroll details. Missing identifiers are listed, not silently blanked.
   */
  async payrollStatutoryReturnExcel(context: FinanceExportContext, recordId: string, type: "paye" | "ssnit"): Promise<FinanceExportFile> {
    const db = this.prisma.client;
    const run = await db.payrollRecord.findFirst({
      where: { id: recordId, schoolId: context.schoolId },
      select: { month: true, year: true, status: true, payslips: {
        where: { schoolId: context.schoolId },
        select: {
          basicSalary: true, allowances: true, grossSalary: true, ssnitEmployee: true, ssnitEmployer: true, incomeTax: true, tier2Contribution: true,
          residency: true, teacherId: true, staffId: true,
          staff: { select: { staffId: true, staffNumber: true, profile: { select: { firstName: true, lastName: true } } } },
          teacher: { select: { teacherId: true, staffNumber: true, firstName: true, lastName: true, profile: { select: { firstName: true, lastName: true } } } },
        },
      } },
    });
    if (!run) throw new NotFoundException("Payroll run not found.");
    if (run.status !== "APPROVED" && run.status !== "PAID") {
      throw new BadRequestException("Approve the payroll run before downloading statutory returns.");
    }
    if (!run.payslips.length) throw new BadRequestException("This payroll run has no payslips.");
    const details = await db.payrollPaymentDetails.findMany({
      where: { schoolId: context.schoolId, OR: [
        { teacherId: { in: run.payslips.flatMap(slip => slip.teacherId ? [slip.teacherId] : []) } },
        { staffId: { in: run.payslips.flatMap(slip => slip.staffId ? [slip.staffId] : []) } },
      ] },
      select: { teacherId: true, staffId: true, encryptedData: true },
    });
    const sealedBy = new Map(details.map(detail => [
      detail.teacherId ? `TEACHER:${detail.teacherId}` : `STAFF:${detail.staffId}`, detail.encryptedData,
    ]));
    // Tier 2 is paid to the private trustee, so it must come out of what goes to SSNIT.
    if (type === "ssnit" && run.payslips.some(slip => slip.tier2Contribution === null)) {
      throw new BadRequestException("This run has no saved Tier 2 allocation, so the SSNIT amount cannot be worked out. Generate a new draft with an approved Tier 2 scheme.");
    }
    const field = type === "paye" ? "tin" : "ssnitNumber";
    const label = type === "paye" ? "TIN" : "SSNIT number";
    const missing: string[] = [];
    const seen = new Set<string>();
    const rows = run.payslips.map((slip, index) => {
      const kind = slip.teacherId ? "TEACHER" : "STAFF";
      const employeeId = slip.teacherId ?? slip.staffId;
      const sealed = sealedBy.get(`${kind}:${employeeId}`);
      const identifier = sealed && employeeId ? decryptPayrollDetails(context.schoolId, kind, employeeId, sealed)[field] : "";
      const profile = slip.teacher?.profile ?? slip.teacher ?? slip.staff?.profile;
      const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(" ") || "Unnamed employee";
      const employeeNumber = slip.teacher?.staffNumber || slip.staff?.staffNumber || slip.teacher?.teacherId || slip.staff?.staffId || "";
      if (!identifier) missing.push(name);
      else if (seen.has(identifier)) throw new BadRequestException(`The ${label} ${identifier} appears on more than one payslip. Check the employees' payroll details before exporting.`);
      else seen.add(identifier);
      return type === "paye"
        ? [index + 1, name, employeeNumber, identifier, slip.residency === "RESIDENT" ? "Resident" : "Non-resident",
          Number(slip.basicSalary), Number(slip.allowances), Number(slip.grossSalary), Number(slip.ssnitEmployee), Number(slip.incomeTax)]
        : [index + 1, name, employeeNumber, identifier, Number(slip.basicSalary), Number(slip.ssnitEmployee), Number(slip.ssnitEmployer),
          Number(slip.tier2Contribution),
          slip.ssnitEmployee.plus(slip.ssnitEmployer).minus(slip.tier2Contribution!).toNumber()];
    });
    if (missing.length) {
      const shown = missing.slice(0, 5).join(", ") + (missing.length > 5 ? `, and ${missing.length - 5} more` : "");
      throw new BadRequestException(`Add a ${label} for every employee before exporting. Missing for: ${shown}.`);
    }
    const school = await this.school(context.schoolId);
    const period = `${run.year}-${String(run.month).padStart(2, "0")}`;
    const buffer = await buildFinanceWorkbook(type === "paye" ? {
      title: "PAYE monthly return",
      headers: ["No.", "Employee", "Staff number", "TIN", "Residency", "Basic salary (GHS)", "Allowances (GHS)", "Gross emoluments (GHS)", "Employee SSNIT (GHS)", "PAYE deducted (GHS)"],
      columnTypes: ["number", "text", "text", "text", "text", "money", "money", "money", "money", "money"],
      rows, totalColumns: [5, 6, 7, 8, 9],
      reportInfo: this.statutoryInfo(school.name, period, recordId, context, "Confidential tax information. File with the Ghana Revenue Authority by the 15th of the following month."),
    } : {
      title: "SSNIT Tier 1 schedule",
      headers: ["No.", "Employee", "Staff number", "SSNIT number", "Basic salary (GHS)", "Employee contribution (GHS)", "Employer contribution (GHS)", "Less Tier 2 (GHS)", "Payable to SSNIT (GHS)"],
      columnTypes: ["number", "text", "text", "text", "money", "money", "money", "money", "money"],
      rows, totalColumns: [4, 5, 6, 7, 8],
      reportInfo: this.statutoryInfo(school.name, period, recordId, context, "Confidential pension information. Pay and file with SSNIT by the 14th of the following month."),
    });
    await this.auditExport(context, `statutory-return-${type}.xlsx`, rows.length, { recordId });
    return {
      buffer, fileName: `schoolhub-${type === "paye" ? "paye-return" : "ssnit-tier1"}-${period}.xlsx`,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }

  private statutoryInfo(school: string, period: string, recordId: string, context: FinanceExportContext, note: string) {
    return {
      School: school, Period: period, Run: recordId, "Generated by": context.actorName ?? context.actorId,
      "Generated at": new Date().toISOString(),
      Source: "Amounts are from the saved payroll run. Identifiers are from current employee payroll details.",
      Confidentiality: note,
    };
  }

  async payrollPdf(context: FinanceExportContext, recordId: string): Promise<FinanceExportFile> {
    const school = await this.school(context.schoolId);
    const run = await this.prisma.client.payrollRecord.findFirst({
      where: { id: recordId, schoolId: context.schoolId },
      include: {
        payslips: {
          where: { schoolId: context.schoolId },
          include: {
            staff: { select: { staffId: true, profile: { select: { firstName: true, lastName: true } } } },
            teacher: { select: { teacherId: true, profile: { select: { firstName: true, lastName: true } } } },
          },
        },
      },
    });
    if (!run) throw new NotFoundException("Payroll run not found.");
    const { doc } = await this.pdfDocument(school, "Payroll payslip schedule", String(run.year) + "-" + String(run.month).padStart(2,"0"));
    autoTable(doc, {
      startY: 152,
      head: [["Employee", "Employee ID", "Basic", "Allowance", "Gross", "Employee SSNIT", "PAYE", "Employer SSNIT", "Other deductions", "Net pay"]],
      body: run.payslips.map((slip) => [
        studentName({ profile: slip.staff?.profile ?? slip.teacher?.profile, admissionNumber: slip.staff?.staffId ?? slip.teacher?.teacherId }),
        slip.staff?.staffId ?? slip.teacher?.teacherId ?? "",
        formatMoney(slip.basicSalary), formatMoney(slip.allowances), formatMoney(slip.grossSalary),
        formatMoney(slip.ssnitEmployee), formatMoney(slip.incomeTax), formatMoney(slip.ssnitEmployer),
        formatMoney(slip.otherDeductions), formatMoney(slip.netSalary),
      ]),
      styles: { fontSize: 6.5, cellPadding: 3 },
      headStyles: { fillColor: primaryRgb(school.primaryColor) },
      margin: { left: 20, right: 20, bottom: 48 },
    });
    const y = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 220;
    autoTable(doc, {
      startY: y + 14,
      body: [
        ["Employees", String(run.payslips.length)],
        ["Gross payroll", formatMoney(run.totalGross)],
        ["PAYE", formatMoney(run.totalTax)],
        ["SSNIT total", formatMoney(run.totalSSNIT)],
        ["Net payroll", formatMoney(run.totalNet)],
        ["Run status", run.status],
      ],
      theme: "plain",
      styles: { fontSize: 9, cellPadding: 4 },
      columnStyles: { 1: { halign: "right" } },
      margin: { left: 300, right: 30 },
    });
    this.finishPdf(doc, "Payroll schedule", true, run.status === "CANCELLED" ? "VOID" : undefined);
    const buffer = this.pdfBuffer(doc);
    await this.auditExport(context, "payroll-payslips.pdf", run.payslips.length, { from: String(run.year), to: String(run.month) });
    return { buffer, fileName: "confidential-payslips-" + run.year + "-" + String(run.month).padStart(2,"0") + ".pdf", contentType: "application/pdf" };
  }
}
