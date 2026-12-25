import { toast } from "@/components/ui/toaster";
import { useViewedPeriod } from "@/lib/viewed-period";
import { ChevronLeft, ChevronRight, ChevronsLeft } from "lucide-react";
import { BulkPayments } from "@/components/portal/bulk-payments";
import { PrintPaperButton } from "@/components/portal/print-paper-button";
import { amountInWords } from "@/lib/amount-in-words";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { DatePicker } from "@/components/ui/date-picker";
import { DataTable, TableExportMenu, type DataTableColumn } from "@/components/ui/data-table";
import { ServerExportButton } from "@/components/portal/server-export-button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  CircleDollarSign,
  FileText,
  LoaderCircle,
  Package,
  Plus,
  Printer,
  Receipt,
  Search,
  Wallet,
} from "lucide-react";
import {
  formatPersonName,
  createExpenseSchema,
  generateBillSchema,
  createInventoryItemSchema,
  inventoryStockMovementSchema,
  type CreateInventoryItemInput,
  type InventoryStockMovementInput,
  type CreateExpenseInput,
  type GenerateBillInput,
  type RecordPaymentInput,
} from "@schoolhub/shared";
import { AdminAnnouncementsWorkspace } from "./admin-announcements-workspace";
import { AccountantFinanceCharts } from "./accountant-finance-charts";
import { AccountantFinanceReportingWorkspace } from "./accountant-finance-reporting-workspace";
import { AccountantFinanceDetailedReportingWorkspace } from "./accountant-finance-detailed-reporting-workspace";
import { FinanceBreakdownReports } from "./finance-breakdown-reports";
import { AccountantActionCentre } from "./accountant-action-centre";
import { AccountantRecordPaymentDialog } from "./accountant-record-payment-dialog";
import { OptionalFeeRoster, type BillingStudent } from "./optional-fee-roster";
import { apiDownload, apiFetch } from "@/lib/api";
import { PortalModal } from "@/components/portal/portal-modal";
import { cn } from "@/lib/utils";
import { useFinanceAccess } from "@/components/portal/finance-access";
import { LabeledField } from "@/components/forms/labeled-controls";
import { FormattedMessageBody, MessageBodyField } from "@/components/ui/message-body-field";

import { formatGhs as currency } from "@/lib/format";
import { InlineError } from "@/components/ui/inline-error";
type AccountantTab =
  | "overview"
  | "invoices"
  | "payments"
  | "debtors"
  | "reports"
  | "payroll"
  | "expenses"
  | "inventory"
  | "announcements";

interface AccountantPortalWorkspaceProps {
  defaultTab?: AccountantTab;
}

interface StudentSummary {
  id: string;
  admissionNumber: string;
  profile?: { firstName?: string | null; otherNames?: string | null; lastName?: string | null } | null;
}

interface FinanceSchool {
  name: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  logo?: string | null;
}

interface ApiBill {
  id: string;
  billNumber: string;
  studentId: string;
  student: StudentSummary;
  class?: { id: string; name: string } | null;
  feeStructure?: { name: string } | null;
  academicYear?: { name: string } | null;
  term?: { name: string } | null;
  totalAmount: number | string;
  grossAmount?: number | string;
  discountAmount?: number | string;
  concessions?: { id: string; type: "SCHOLARSHIP" | "SIBLING_DISCOUNT"; label: string; amount: number | string }[];
  paidAmount: number | string;
  balanceAmount: number | string;
  status: "PAID" | "PARTIALLY_PAID" | "PENDING" | "OVERDUE" | "WAIVED" | "CANCELLED";
  notes?: string | null;
  dueDate?: string | null;
  issuedAt: string;
  items?: { id: string; description: string; amount: number | string; quantity: number; totalAmount: number | string; discountAmount?: number | string; paidAmount: number | string; balanceAmount: number | string }[];
  carryForwards?: { id: string; sourceBillId: string; sourceBillNumber: string; sourceAcademicYearName?: string | null; sourceTermName?: string | null; amount: number | string }[];
  overdueDays?: number | null;
  previousBalanceTotal?: string;
  totalDueAtIssue?: string;
}

interface FinancePage<T> {
  items: T[];
  nextCursor: string | null;
  total: number;
}

interface FinanceSummary {
  asOf: string;
  billed: string;
  billedCount: number;
  collected: string;
  receiptCount: number;
  outstanding: string;
  outstandingBillCount: number;
  overdue: string;
  overdueBillCount: number;
  collectionRate: string | null;
  byMethod: { method: string; amount: string; receiptCount: number }[];
  byClass: { classId: string | null; className: string; billed: string; collected: string; outstanding: string; billCount: number }[];
  ageing: { days0To30: string; days31To60: string; days61To90: string; days90Plus: string; notDue: string };
}

interface ApiPaymentItem {
  amount: number | string;
  billItem: {
    description: string;
    feeItem?: {
      category?: string | null;
      customCategory?: { name: string } | null;
      registryItem?: { name: string } | null;
    } | null;
  };
}

interface ApiPayment {
  id: string;
  paymentNumber: string;
  studentId: string;
  student: StudentSummary;
  bill?: { id: string; billNumber: string; classId?: string | null; class?: { id: string; name: string } | null; academicYearId?: string; termId?: string | null } | null;
  billAllocations?: { id: string; billId: string; amount: number | string; bill: { id: string; billNumber: string; classId?: string | null; academicYearId?: string; termId?: string | null } }[];
  amount: number | string;
  paymentMethod: RecordPaymentInput["paymentMethod"];
  referenceNumber?: string | null;
  paymentDate: string;
  status: string;
  paymentItems?: ApiPaymentItem[];
  recordedBy?: { name?: string | null; email?: string | null } | null;
}

interface ApiExpense {
  id: string;
  date: string;
  voucherNumber?: string | null;
  payee?: string | null;
  description: string;
  category?: string | null;
  customCategory?: { name: string } | null;
  registryCategory?: { name: string } | null;
  amount: number | string;
  paymentMethod: string;
  referenceNumber?: string | null;
}

interface ApiFeeStructure {
  id: string;
  name: string;
  description?: string | null;
  items: { id: string; name: string; amount: number | string; isOptional?: boolean; followsBusRoster?: boolean }[];
  targetClasses: { class: { id: string; name: string } }[];
}

interface ApiClass {
  id: string;
  name: string;
  isActive: boolean;
  _count?: { students: number };
}

interface ApiTerm {
  id: string;
  name: string;
  isCurrent: boolean;
  startDate?: string;
  endDate?: string;
}

interface ApiAcademicYear {
  id: string;
  name: string;
  isCurrent: boolean;
  startDate?: string;
  endDate?: string;
  terms: ApiTerm[];
}

interface ApiInventoryItem {
  id: string;
  name: string;
  description?: string | null;
  category?: string | null;
  quantity: number;
  unit?: string | null;
  minQuantity: number;
  updatedAt: string;
}

interface ApiPayroll {
  id: string;
  month: number;
  year: number;
  status: string;
  totalGross: number | string;
  totalNet: number | string;
  totalTax: number | string;
  totalSSNIT: number | string;
  payslips: {
    id: string;
    staffId?: string | null;
    teacherId?: string | null;
    basicSalary: number | string;
    allowances: number | string;
    grossSalary: number | string;
    netSalary: number | string;
    paymentStatus: string;
    paymentMethod: string;
    paidAt?: string | null;
  }[];
}


const dateLabel = (value?: string | null) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en-GH", { dateStyle: "medium" }).format(date);
};

const studentName = (student?: StudentSummary | null) => {
  const name = formatPersonName(student?.profile);
  return name || student?.admissionNumber || "Unknown student";
};

const inputClass =
  "h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none transition placeholder:text-muted-foreground focus:ring-2 focus:ring-ring/30";
const buttonPrimary =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
const buttonSecondary =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50";

/** Add GHS money amounts as integer pesewas, avoiding floating-point drift. */
function sumCurrency<T>(rows: readonly T[], pick: (row: T) => string | number): number {
  const cents = rows.reduce((total, row) => {
    const value = pick(row);
    const raw = typeof value === "number" ? value.toFixed(2) : String(value);
    const parsed = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
    if (!parsed) throw new Error("Invalid financial amount.");
    const amount = BigInt(parsed[2]!) * 100n + BigInt((parsed[3] ?? "").padEnd(2, "0"));
    return total + (parsed[1] ? -amount : amount);
  }, 0n);
  if (cents > BigInt(Number.MAX_SAFE_INTEGER) || cents < BigInt(-Number.MAX_SAFE_INTEGER)) {
    throw new Error("Total is too large for safe display.");
  }
  return Number(cents) / 100;
}

export function AccountantPortalWorkspace({
  defaultTab = "overview",
}: AccountantPortalWorkspaceProps) {
  const { canWrite } = useFinanceAccess();
  const queryClient = useQueryClient();
  const activeTab = defaultTab;
  const [search, setSearch] = useState("");
  const invoiceSearch = useDebouncedValue(search.trim(), 250);
  const billSearch = activeTab === "invoices" ? invoiceSearch : search.trim();
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [pageSize, setPageSize] = useState(10);
  const period = useViewedPeriod();
  const currentYear = period.year;
  const currentTerm = period.term;
  const [billCursorStack, setBillCursorStack] = useState<Array<string | null>>([null]);
  const [paymentCursorStack, setPaymentCursorStack] = useState<Array<string | null>>([null]);
  const [billCursorSearch, setBillCursorSearch] = useState("");
  const invoiceCursorStack = billCursorSearch === invoiceSearch ? billCursorStack : [null];
  const activeBillCursorStack = activeTab === "invoices" ? invoiceCursorStack : billCursorStack;
  const billCursor = activeBillCursorStack[activeBillCursorStack.length - 1] ?? null;
  const paymentCursor = paymentCursorStack[paymentCursorStack.length - 1] ?? null;
  const [overdueSearch, setOverdueSearch] = useState("");
  const [overdueClassFilter, setOverdueClassFilter] = useState("ALL");
  const [reportPeriod, setReportPeriod] = useState<"term" | "year" | "all">("term");
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [selectedBillId, setSelectedBillId] = useState("");
  const [selectedReceipt, setSelectedReceipt] = useState<ApiPayment | null>(null);
  const [reverseTarget, setReverseTarget] = useState<ApiPayment | null>(null);
  const [reverseKind, setReverseKind] = useState<"VOID" | "REFUND">("VOID");
  const [reverseReason, setReverseReason] = useState("");
  // One key per payment attempt: if the request is retried (double click, bad network)
  // the server returns the receipt it already recorded instead of creating a second one.
  const paymentKeyRef = useRef<string | null>(null);
  const [selectedInvoiceForPrint, setSelectedInvoiceForPrint] = useState<ApiBill | null>(null);
  const [selectedFeeStructureId, setSelectedFeeStructureId] = useState("");
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [optionalFees, setOptionalFees] = useState<{ scope: string; recipients: Record<string, string[]> } | null>(null);
  const [showBillForm, setShowBillForm] = useState(false);
  const [billNote, setBillNote] = useState("");
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [showInventoryForm, setShowInventoryForm] = useState(false);
  const [stockItemId, setStockItemId] = useState("");
  const [selectedPayrollId, setSelectedPayrollId] = useState("");


  const schoolQuery = useQuery({
    meta: { silent: true }, // only the school's name and logo for a header
    queryKey: ["school", "current"],
    queryFn: () => apiFetch<FinanceSchool>("/schools/current"),
    enabled: Boolean(selectedInvoiceForPrint || selectedReceipt),
    retry: false,
  });
  // A page cursor belongs to one term's list.
  useEffect(() => {
    setBillCursorStack([null]);
    setPaymentCursorStack([null]);
  }, [currentTerm?.id]);
  const billsQuery = useQuery({
    queryKey: ["finance", "bills", billCursor, billSearch, statusFilter, activeTab, pageSize, currentTerm?.id],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ limit: String(activeTab === "invoices" || activeTab === "debtors" ? pageSize : 50) });
      if (billCursor) params.set("cursor", billCursor);
      if ((activeTab === "invoices" || activeTab === "overview") && currentYear && currentTerm) {
        params.set("yearId", currentYear.id);
        params.set("termId", currentTerm.id);
      }
      if (billSearch) params.set("search", billSearch);
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (activeTab === "debtors") params.set("outstanding", "true");
      return apiFetch<FinancePage<ApiBill>>(`/finance/bills?${params.toString()}`, { signal });
    },
    enabled: period.ready && ["overview", "invoices", "debtors", "payments"].includes(activeTab),
    placeholderData: activeTab === "invoices" ? keepPreviousData : undefined,
    retry: false,
  });
  const paymentsQuery = useQuery({
    queryKey: ["finance", "payments", paymentCursor, search, activeTab === "payments" ? pageSize : 50, currentTerm?.id],
    queryFn: () => {
      const params = new URLSearchParams({ limit: String(activeTab === "payments" ? pageSize : 50) });
      if (paymentCursor) params.set("cursor", paymentCursor);
      if (currentYear && currentTerm) {
        params.set("yearId", currentYear.id);
        params.set("termId", currentTerm.id);
      }
      if (search.trim()) params.set("search", search.trim());
      return apiFetch<FinancePage<ApiPayment>>(`/finance/payments?${params.toString()}`);
    },
    enabled: period.ready && ["overview", "payments"].includes(activeTab),
    retry: false,
  });
  const expensesQuery = useQuery({
    queryKey: ["finance", "expenses", currentTerm?.id],
    queryFn: () => apiFetch<ApiExpense[]>(currentTerm
      ? `/finance/expenses?from=${currentTerm.startDate.slice(0, 10)}&to=${currentTerm.endDate.slice(0, 10)}` : "/finance/expenses"),
    enabled: period.ready && ["overview", "expenses"].includes(activeTab),
    retry: false,
  });
  const feeStructuresQuery = useQuery({
    queryKey: ["finance", "fee-structures"],
    queryFn: () => apiFetch<ApiFeeStructure[]>("/finance/fee-structures"),
    enabled: canWrite && (activeTab === "invoices" || showBillForm),
    retry: false,
  });
  const classesQuery = useQuery({
    queryKey: ["academics", "classes"],
    queryFn: () => apiFetch<ApiClass[]>("/academics/classes"),
    enabled: ["overview", "invoices"].includes(activeTab),
    retry: false,
  });
  const yearsQuery = useQuery({
    queryKey: ["schools", "academic-years"],
    queryFn: () => apiFetch<ApiAcademicYear[]>("/schools/academic-years"),
    enabled: ["overview", "invoices"].includes(activeTab),
    retry: false,
  });
  const summaryPeriodReady =
    reportPeriod === "all" ||
    (yearsQuery.isSuccess &&
      Boolean(currentYear?.startDate) &&
      (reportPeriod === "year" || Boolean(currentTerm?.startDate)));
  const summaryQuery = useQuery({
    queryKey: ["finance", "summary", reportPeriod, currentYear?.id ?? null, currentTerm?.id ?? null],
    queryFn: () => {
      const params = new URLSearchParams();
      if (reportPeriod !== "all" && currentYear) params.set("yearId", currentYear.id);
      if (reportPeriod === "term" && currentTerm) params.set("termId", currentTerm.id);
      return apiFetch<FinanceSummary>(`/finance/summary${params.size ? `?${params.toString()}` : ""}`);
    },
    enabled: activeTab === "overview" && summaryPeriodReady,
    retry: false,
  });
  const overdueBillsQuery = useQuery({
    queryKey: ["finance", "overdue-bills", overdueSearch, overdueClassFilter, activeTab],
    queryFn: () => {
      const params = new URLSearchParams({ limit: "50", overdue: "true" });
      if (overdueSearch.trim()) params.set("search", overdueSearch.trim());
      if (overdueClassFilter !== "ALL") params.set("classId", overdueClassFilter);
      return apiFetch<FinancePage<ApiBill>>(`/finance/bills?${params.toString()}`);
    },
    enabled: activeTab === "overview",
    retry: false,
  });

  const inventoryQuery = useQuery({
    queryKey: ["inventory", "items"],
    queryFn: () => apiFetch<ApiInventoryItem[]>("/inventory/items"),
    enabled: activeTab === "inventory",
    retry: false,
  });
  const payrollQuery = useQuery({
    queryKey: ["finance", "payroll"],
    queryFn: () => apiFetch<ApiPayroll[]>("/finance/payroll"),
    enabled: ["overview", "payroll"].includes(activeTab),
    retry: false,
  });

  const bills = billsQuery.data?.items ?? [];
  const payments = paymentsQuery.data?.items ?? [];
  const expenses = expensesQuery.data ?? [];
  const feeStructures = feeStructuresQuery.data ?? [];
  const classes = (classesQuery.data ?? []).filter((schoolClass) => schoolClass.isActive);
  const payroll = payrollQuery.data ?? [];
  const summaryUnavailable =
    !summaryPeriodReady || summaryQuery.isError;
  const selectedPayroll = payroll.find((run) => run.id === selectedPayrollId);
  const inventoryItems = inventoryQuery.data ?? [];

  const invoiceResultsUpdating = search.trim() !== invoiceSearch || billsQuery.isPlaceholderData;

  const recentPayments = useMemo(
    () => [...payments].sort((a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime()),
    [payments],
  );

  const filteredPayments = useMemo(() => payments.filter((payment) => {
    const term = search.trim().toLowerCase();
    return !term ||
      payment.paymentNumber.toLowerCase().includes(term) ||
      studentName(payment.student).toLowerCase().includes(term) ||
      (payment.referenceNumber ?? "").toLowerCase().includes(term);
  }), [payments, search]);

  const debtors = bills.filter((bill) => Number(bill.balanceAmount) > 0 && bill.status !== "CANCELLED" && bill.status !== "WAIVED");

  // Financial totals and ageing come from SQL/Prisma server aggregates, never
  // from a paginated page of receipt or bill rows.
  const collected = Number(summaryQuery.data?.collected ?? 0);
  const outstanding = Number(summaryQuery.data?.outstanding ?? 0);
  const reportStartDate = useMemo(() => {
    if (reportPeriod === "all") return null;
    if (reportPeriod === "year" && currentYear?.startDate) return new Date(currentYear.startDate);
    if (reportPeriod === "term" && currentTerm?.startDate) return new Date(currentTerm.startDate);
    return null;
  }, [reportPeriod, currentYear?.startDate, currentTerm?.startDate]);
  const reportEndDate = useMemo(() => {
    if (reportPeriod === "year" && currentYear?.endDate) return new Date(currentYear.endDate);
    if (reportPeriod === "term" && currentTerm?.endDate) return new Date(currentTerm.endDate);
    return new Date();
  }, [reportPeriod, currentYear?.endDate, currentTerm?.endDate]);
  const isInReportPeriod = (value?: string | null) => {
    if (!summaryPeriodReady) return false;
    if (!reportStartDate) return true;
    if (!value) return false;
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date >= reportStartDate && date <= reportEndDate;
  };
  const reportExpenses = useMemo(
    () => expenses.filter((expense) => isInReportPeriod(expense.date)),
    [expenses, reportStartDate, reportEndDate, summaryPeriodReady],
  );
  const reportExpenseTotal = sumCurrency(reportExpenses, (expense) => expense.amount);
  const reportPayroll = useMemo(() => {
    if (!summaryPeriodReady) return [];
    if (!reportStartDate) return payroll;
    return payroll.filter((run) => {
      const periodDate = new Date(run.year, run.month - 1, 1);
      return periodDate >= reportStartDate && periodDate <= reportEndDate;
    });
  }, [payroll, reportStartDate, reportEndDate, summaryPeriodReady]);
  const reportPayrollPaid = reportPayroll.filter((run) => run.status === "PAID");
  const reportPayrollNet = sumCurrency(reportPayrollPaid, (run) => run.totalNet);
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);
  const overdueBills = overdueBillsQuery.data?.items ?? [];
  const overdueTotal = Number(summaryQuery.data?.overdue ?? 0);
  const billedInPeriod = Number(summaryQuery.data?.billed ?? 0);
  const reportCollected = collected;
  const reportSettledPaymentCount = summaryQuery.data?.receiptCount ?? 0;
  const collectionRate = summaryQuery.data?.collectionRate == null ? null : Number(summaryQuery.data.collectionRate);
  const visibleOverdueBills = overdueBills;

  const selectedFeeStructure = feeStructures.find((fee) => fee.id === selectedFeeStructureId);
  const billTargetClasses = selectedFeeStructure?.targetClasses.length
    ? classes.filter((schoolClass) => selectedFeeStructure.targetClasses.some((target) => target.class.id === schoolClass.id))
    : classes;
  const optionalFeeItems = selectedFeeStructure?.items.filter(item => item.isOptional) ?? [];
  const billingClassIds = [...selectedClassIds].sort();
  const feeScope = `${currentTerm?.id ?? ""}/${billingClassIds.join(",")}/${selectedFeeStructureId}`;
  const optionalRecipients = optionalFees?.scope === feeScope ? optionalFees.recipients : {};
  const billingRosterQuery = useQuery({
    queryKey: ["finance", "billing-roster", currentYear?.id, currentTerm?.id, billingClassIds],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ academicYearId: currentYear!.id, termId: currentTerm!.id, classes: billingClassIds.join(",") });
      return apiFetch<BillingStudent[]>(`/finance/billing-roster?${params}`, { signal });
    },
    enabled: showBillForm && !!selectedFeeStructure && billingClassIds.length > 0 && !!currentYear && !!currentTerm,
    retry: false,
  });

  const busRiders = billingRosterQuery.data?.filter(student => student.busStatus === "RIDING") ?? [];
  const billingUnavailable = !currentYear || !currentTerm || !selectedFeeStructure
    || !billingRosterQuery.isSuccess || !billingRosterQuery.data.length;

  const createInventoryItem = useMutation({
    mutationFn: (input: CreateInventoryItemInput) =>
      apiFetch<ApiInventoryItem>("/inventory/items", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      toast.success("Inventory item created and opening stock recorded.");
      setShowInventoryForm(false);
      await queryClient.invalidateQueries({ queryKey: ["inventory", "items"] });
    },
    meta: { silent: true },
  });

  const recordStockMovement = useMutation({
    mutationFn: ({ itemId, input }: { itemId: string; input: InventoryStockMovementInput }) =>
      apiFetch("/inventory/items/" + itemId + "/movements", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      toast.success("Stock movement recorded and inventory quantity updated.");
      setStockItemId("");
      await queryClient.invalidateQueries({ queryKey: ["inventory", "items"] });
    },
    meta: { silent: true },
  });

  const recordPayment = useMutation({
    mutationFn: (input: RecordPaymentInput) =>
      apiFetch<ApiPayment>("/finance/payments", {
        method: "POST",
        body: JSON.stringify({ ...input, idempotencyKey: (paymentKeyRef.current ??= crypto.randomUUID()) }),
      }),
    onSuccess: async (payment) => {
      paymentKeyRef.current = null;
      toast.success(`Payment recorded. Receipt ${payment.paymentNumber} is ready.`);
      setShowPaymentForm(false);
      setSelectedBillId("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["finance", "payments"] }),
        queryClient.invalidateQueries({ queryKey: ["finance", "complete-report-dataset"] }),
        queryClient.invalidateQueries({ queryKey: ["finance", "action-centre"] }),
        queryClient.invalidateQueries({ queryKey: ["finance", "bills"] }),
        queryClient.invalidateQueries({ queryKey: ["finance", "students", "outstanding"] }),
        queryClient.invalidateQueries({ queryKey: ["students"] }),
      ]);
    },
    meta: { silent: true },
  });

  useEffect(() => {
    if (!showPaymentForm) paymentKeyRef.current = null;
  }, [showPaymentForm]);

  useEffect(() => {
    setBillCursorStack([null]);
  }, [billSearch, statusFilter, activeTab]);

  useEffect(() => {
    if (activeTab === "payments") setPaymentCursorStack([null]);
  }, [activeTab, search]);

  const reversePayment = useMutation({
    mutationFn: (input: { id: string; kind: "VOID" | "REFUND"; reason: string }) =>
      apiFetch<ApiPayment>(`/finance/payments/${encodeURIComponent(input.id)}/reverse`, {
        method: "POST",
        body: JSON.stringify({ kind: input.kind, reason: input.reason }),
      }),
    onSuccess: async (payment) => {
      toast.success(`Receipt ${payment.paymentNumber} was reversed and the bill balance restored.`);
      setReverseTarget(null);
      setReverseReason("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["finance", "payments"] }),
        queryClient.invalidateQueries({ queryKey: ["finance", "complete-report-dataset"] }),
        queryClient.invalidateQueries({ queryKey: ["finance", "action-centre"] }),
        queryClient.invalidateQueries({ queryKey: ["finance", "bills"] }),
        queryClient.invalidateQueries({ queryKey: ["finance", "students", "outstanding"] }),
        queryClient.invalidateQueries({ queryKey: ["students"] }),
      ]);
    },
    meta: { silent: true },
  });

  const generateBills = useMutation({
    mutationFn: (input: GenerateBillInput) =>
      apiFetch<{ count: number; totalBilled: string; skippedExisting: number; message?: string }>("/finance/bills/generate", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: async (result) => {
      toast.success([
          result.count ? `Generated ${result.count} bill(s), totalling ${currency(result.totalBilled)}.`
            : result.message ?? "No bills were generated.",
          result.skippedExisting ? `Skipped ${result.skippedExisting} student(s) with an existing invoice for this fee structure.` : "",
        ].filter(Boolean).join(" "));
      setShowBillForm(false);
      setOptionalFees(null);
      setSelectedFeeStructureId("");
      setSelectedClassIds([]);
      setBillNote("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["finance", "bills"] }),
        queryClient.invalidateQueries({ queryKey: ["finance", "students", "outstanding"] }),
        queryClient.invalidateQueries({ queryKey: ["finance", "complete-report-dataset"] }),
        queryClient.invalidateQueries({ queryKey: ["finance", "fee-structures"] }),
      ]);
    },
    meta: { silent: true },
  });

  const createExpense = useMutation({
    mutationFn: (input: CreateExpenseInput) =>
      apiFetch<ApiExpense>("/finance/expenses", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      toast.success("Expense saved to the school finance records.");
      setShowExpenseForm(false);
      await queryClient.invalidateQueries({ queryKey: ["finance", "expenses"] });
    },
    meta: { silent: true },
  });

  function submitInventoryItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = createInventoryItemSchema.safeParse({
      name: form.get("name"),
      description: String(form.get("description") ?? "").trim() || undefined,
      category: String(form.get("category") ?? "").trim() || undefined,
      unit: form.get("unit"),
      minQuantity: Number(form.get("minQuantity")),
      initialQuantity: Number(form.get("initialQuantity")),
    });
    if (!result.success) {
      toast.error(result.error.issues[0]?.message ?? "Check the inventory details.");
      return;
    }

    createInventoryItem.mutate(result.data);
  }

  function submitStockMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = inventoryStockMovementSchema.safeParse({
      type: form.get("type"),
      quantity: Number(form.get("quantity")),
      date: form.get("date"),
      description: String(form.get("description") ?? "").trim() || undefined,
      recipientName: String(form.get("recipientName") ?? "").trim() || undefined,
    });
    if (!result.success) {
      toast.error(result.error.issues[0]?.message ?? "Check the stock movement details.");
      return;
    }

    recordStockMovement.mutate({ itemId: stockItemId, input: result.data });
  }

  function submitBill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (billingUnavailable || generateBills.isPending) return;
    const form = new FormData(event.currentTarget);
    const result = generateBillSchema.safeParse({
      academicYearId: currentYear?.id,
      termId: currentTerm?.id,
      feeStructureId: selectedFeeStructureId,
      classIds: billingClassIds,
      dueDate: String(form.get("dueDate") ?? "") || undefined,
      notes: billNote.trim() || undefined,
      optionalSelections: Object.entries(optionalRecipients)
        .filter(([, studentIds]) => studentIds.length > 0)
        .map(([feeItemId, studentIds]) => ({ feeItemId, studentIds })),
    });
    if (!currentYear || !currentTerm) {
      toast.error("Set a current academic year and term before generating bills.");
      return;
    }
    if (!result.success) {
      toast.error(result.error.issues[0]?.message ?? "Check the billing details.");
      return;
    }

    generateBills.mutate(result.data);
  }

  function submitExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = createExpenseSchema.safeParse({
      date: form.get("date"),
      amount: Number(form.get("amount")),
      description: form.get("description"),
      payee: String(form.get("payee") ?? "").trim() || undefined,
      category: form.get("category"),
      paymentMethod: form.get("paymentMethod"),
      referenceNumber: String(form.get("referenceNumber") ?? "").trim() || undefined,
    });
    if (!result.success) {
      toast.error(result.error.issues[0]?.message ?? "Check the expense details.");
      return;
    }

    createExpense.mutate(result.data);
  }

  const loading =
    (activeTab === "overview" && (
      summaryQuery.isFetching ||
      overdueBillsQuery.isPending ||
      expensesQuery.isPending ||
      payrollQuery.isPending ||
      paymentsQuery.isPending ||
      classesQuery.isPending ||
      billsQuery.isPending ||
      yearsQuery.isPending
    )) ||
    (["invoices", "debtors"].includes(activeTab) && billsQuery.isPending) ||
    (activeTab === "invoices" && (
      feeStructuresQuery.isPending ||
      classesQuery.isPending ||
      yearsQuery.isPending
    )) ||
    (activeTab === "payments" && (paymentsQuery.isPending || billsQuery.isPending)) ||
    (activeTab === "expenses" && expensesQuery.isPending) ||
    (activeTab === "payroll" && payrollQuery.isPending) ||
    (activeTab === "inventory" && inventoryQuery.isPending);

  return (
    <div className="space-y-6"><style>{`@media print {
        body:has(.finance-document-print) {
          overflow: visible !important;
          min-height: 0 !important;
          background: white !important;
        }
        body:has(.finance-document-print) > :not(:has(.finance-document-print)),
        [role="dialog"]:has(.finance-document-print) > :not(:has(.finance-document-print)),
        [role="dialog"] > div:has(> .finance-document-print) > :not(.finance-document-print) {
          display: none !important;
        }
        body > div:has(> [role="dialog"] .finance-document-print),
        [role="dialog"]:has(.finance-document-print),
        [role="dialog"] > div:has(> .finance-document-print) {
          display: block !important;
          position: static !important;
          width: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          max-width: none !important;
          overflow: visible !important;
          margin: 0 !important;
          padding: 0 !important;
          border: 0 !important;
          box-shadow: none !important;
          background: transparent !important;
          backdrop-filter: none !important;
        }
        .finance-document-print {
          page: school-finance-document;
          padding: 0 !important;
          border: 0 !important;
          background: white !important;
          font-size: 10pt;
        }
        .finance-document-print *, .finance-document-print { visibility: visible !important; color: #161616 !important; }
        .finance-document-print .overflow-x-auto { overflow: visible !important; }
        .finance-document-print table { min-width: 0 !important; }
        .finance-document-print tr { break-inside: avoid; }
        .finance-document-print thead { display: table-header-group; }
        .invoice-print-header { margin-bottom: 8pt !important; padding-bottom: 6pt !important; }
        .invoice-print-header img { width: 34pt !important; height: 34pt !important; }
        .invoice-print-summary { padding-bottom: 6pt !important; }
        .invoice-print-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5pt 13pt !important; padding-block: 8pt !important; }
        .invoice-print-items, .invoice-print-totals { padding-block: 6pt !important; }
        .invoice-print-items th, .invoice-print-items td, .invoice-print-totals > div { padding-block: 4pt !important; }
        .invoice-print-totals, .invoice-print-header, .invoice-print-summary { break-inside: avoid; }
        @page school-finance-document { size: A4 portrait; margin: 14mm; }
      }`}</style>
      {activeTab === "overview" && <AccountantActionCentre />}
      {activeTab === "overview" && (
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-success via-success to-foreground p-6 text-background shadow-lg sm:p-8">
          <div className="pointer-events-none absolute -right-12 -top-20 size-64 rounded-full bg-success/10 blur-3xl" />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-background/20 bg-background/10 px-3 py-1 text-xs font-semibold">
                <CircleDollarSign className="size-4" />
                Finance & bursary
              </div>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Accountant workspace</h1>
              <p className="text-sm leading-6 text-success-foreground/90">
                Manage fee billing, record collections, track debtors, review expenses, and monitor payroll records.
                Figures on this page are calculated from the school’s saved finance records.
              </p>
            </div>
            {canWrite ? (<div className="flex flex-wrap gap-2">
              <button className={buttonPrimary} onClick={() => {  setSelectedBillId(""); setShowPaymentForm(true); }}>
                <Plus className="size-4" /> Record payment
              </button>
              <button className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-background/30 bg-background/10 px-4 py-2 text-sm font-semibold text-background transition hover:bg-background/20" onClick={() => {  setSelectedFeeStructureId(""); setSelectedClassIds([]); setShowBillForm(true); }}>
                <Receipt className="size-4" /> Generate bills
              </button>
              <button className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-background/30 bg-background/10 px-4 py-2 text-sm font-semibold text-background transition hover:bg-background/20" onClick={() => {  setShowExpenseForm(true); }}>
                <Plus className="size-4" /> Add expense
              </button>
            </div>) : <p className="max-w-xs text-sm text-background/80">View only. Only the school accountant can record or change financial data.</p>}
          </div>
        </section>
      )}



      {activeTab === "overview" && (
        <section aria-label="Financial performance indicators" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><h2 className="text-lg font-semibold text-foreground">Financial performance</h2><p className="mt-1 text-sm text-muted-foreground">A live summary of saved records. Select a card to review its supporting records.</p></div>
            <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">Reporting period
              <Select value={reportPeriod} onValueChange={(value) => setReportPeriod(value as typeof reportPeriod)}>
                <SelectTrigger aria-label="Dashboard reporting period" className={cn(inputClass, "w-auto min-w-40")}><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="term">Current term</SelectItem><SelectItem value="year">Current academic year</SelectItem><SelectItem value="all">All available records</SelectItem></SelectContent>
              </Select>
            </label>
          </div>
          {summaryUnavailable && (
            <p role="alert" className="rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm text-foreground">
              {yearsQuery.error
                ? `Academic periods could not be loaded. ${yearsQuery.error.message}`
                : !currentYear?.startDate
                  ? "A current academic year with a start date is required. Select all available records or configure the current year in School Settings."
                  : reportPeriod === "term" && !currentTerm?.startDate
                    ? "A current academic term with a start date is required. Select another reporting period or configure the current term in School Settings."
                    : summaryQuery.error?.message ?? "The selected reporting period is unavailable."}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <DashboardMetricLink to="payments" label="Fees collected" value={summaryUnavailable ? "Unavailable" : currency(reportCollected)} detail={summaryUnavailable ? "Collection data unavailable" : `${reportSettledPaymentCount} completed receipts in period`} icon={ArrowUpRight} />
            <DashboardMetricLink to="invoices" label="Fees billed" value={summaryUnavailable ? "Unavailable" : currency(billedInPeriod)} detail={summaryUnavailable ? "Billing data unavailable" : "Bills issued in selected period"} icon={Receipt} />
            <DashboardMetricLink to="debtors" label="Outstanding fees" value={summaryUnavailable ? "Unavailable" : currency(outstanding)} detail={summaryUnavailable ? "Receivable data unavailable" : `${summaryQuery.data?.outstandingBillCount ?? 0} bills with balances`} icon={AlertCircle} />
            <DashboardMetricLink to="debtors" label="Overdue balances" value={summaryUnavailable ? "Unavailable" : currency(overdueTotal)} detail={summaryUnavailable ? "Receivable data unavailable" : `${summaryQuery.data?.overdueBillCount ?? 0} overdue bills`} icon={ArrowDownRight} />
            <DashboardMetricLink to="expenses" label="Operating expenses" value={summaryUnavailable || expensesQuery.error ? "Unavailable" : currency(reportExpenseTotal)} detail={summaryUnavailable || expensesQuery.error ? "Expense data unavailable" : `${reportExpenses.length} expense records in period`} icon={Wallet} />
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-3"><span className="text-sm font-medium text-muted-foreground">Collection rate</span><span className="text-lg font-bold tabular-nums text-foreground">{summaryUnavailable || collectionRate === null ? "—" : `${collectionRate.toFixed(1)}%`}</span></div>
              <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.min(100, Math.max(0, collectionRate ?? 0))}%` }} /></div>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">{summaryUnavailable ? "Collection-rate data is unavailable for the selected reporting period." : collectionRate === null ? "No bills were issued in this reporting period, so a collection rate cannot be calculated." : "Completed collections divided by bills issued in the selected period; collections may include payments against earlier bills, so this is an operational indicator rather than a cohort collection rate."}</p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-3"><span className="text-sm font-medium text-muted-foreground">Payroll paid (net)</span><span className="text-lg font-bold tabular-nums text-foreground">{summaryUnavailable || payrollQuery.error ? "Unavailable" : currency(reportPayrollNet)}</span></div>
              <p className="mt-2 text-xs text-muted-foreground">{summaryUnavailable || payrollQuery.error ? "Payroll data unavailable" : `${reportPayrollPaid.length} paid payroll run(s) in the selected period`}</p>
              <Link to="/$page" params={{ page: "payroll" }} className="mt-3 inline-flex text-xs font-semibold text-primary hover:underline">Review payroll records →</Link>
            </div>
          </div>
        </section>
      )}

      {loading && activeTab !== "announcements" && (
        <div role="status" className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card p-12 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" /> Loading live finance records…
        </div>
      )}

      {!loading && activeTab === "overview" && (
        <div className="space-y-5">
          <AccountantFinanceCharts summary={summaryQuery.data ?? null} expenses={reportExpenses} />
          <section className="rounded-2xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="text-lg font-semibold text-foreground">Overdue-fees management</h2><p className="mt-1 text-sm text-muted-foreground">Prioritise bills past their due date with an outstanding balance, then open the bill or record a payment.</p></div>
              <div className="rounded-xl bg-destructive/5 px-4 py-3 text-right"><p className="text-xs text-muted-foreground">Overdue balance</p><p className="mt-1 text-lg font-bold tabular-nums text-destructive">{summaryUnavailable ? "Unavailable" : currency(overdueTotal)}</p><p className="text-xs text-muted-foreground">{summaryUnavailable ? "Period totals unavailable" : `${summaryQuery.data?.overdueBillCount ?? 0} overdue bill(s)`}</p></div>
            </div>
            <div className="my-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
              <div className="relative"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><input className={cn(inputClass, "pl-9")} value={overdueSearch} onChange={(event) => setOverdueSearch(event.target.value)} placeholder="Search student, admission no., bill or class" aria-label="Search overdue bills" /></div>
              <Select value={overdueClassFilter} onValueChange={setOverdueClassFilter}><SelectTrigger aria-label="Filter overdue bills by class" className={inputClass}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ALL">All classes</SelectItem>{classes.map((schoolClass) => <SelectItem key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</SelectItem>)}</SelectContent></Select>
            </div>
            {overdueBillsQuery.error ? <QueryError message={overdueBillsQuery.error.message} /> : visibleOverdueBills.length ? (
              <div className="overflow-x-auto"><DataTable rows={visibleOverdueBills} columns={[{ id: "student", header: "Student / bill", cell: (bill) => <><button type="button" className="text-left font-semibold text-primary hover:underline" onClick={() => openStudentStatement(bill.studentId)}>{studentName(bill.student)}</button><p className="text-xs text-muted-foreground">{bill.billNumber} · {bill.student?.admissionNumber ?? "No admission number"}</p></>, value: (bill) => studentName(bill.student) },
{ id: "class", header: "Class", cell: (bill) => bill.class?.name ?? "Class not recorded", value: (bill) => bill.class?.name ?? "" },
{ id: "due", header: "Due date", cell: (bill) => dateLabel(bill.dueDate), value: (bill) => bill.dueDate ?? '' },
{ id: "days", header: "Days overdue", cell: (bill) => bill.overdueDays ?? "—", value: (bill) => bill.overdueDays ?? 0, className: "text-right tabular-nums" },
{ id: "balance", header: "Outstanding", cell: (bill) => currency(bill.balanceAmount), value: (bill) => Number(bill.balanceAmount), className: "text-right tabular-nums" },
{ id: "actions", header: "Actions", cell: (bill) => <div className="flex items-center gap-3"><button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => setSelectedInvoiceForPrint(bill)}>View bill</button>{canWrite && <button type="button" className="text-xs font-semibold text-foreground hover:underline" onClick={() => { setSelectedBillId(bill.id); setShowPaymentForm(true); }}>Record payment</button>}</div>, sortable: false } ] satisfies DataTableColumn<(typeof visibleOverdueBills)[number]>[]} getRowId={(bill) => bill.id} emptyTitle="No records" emptyDescription="No records match the current selection." exportTitle="Overdue bills" searchable={false} embedded />
              {visibleOverdueBills.length > 8 && <p className="mt-3 text-xs text-muted-foreground">Showing 8 of {visibleOverdueBills.length} matching overdue bills. Use the Debtors page for the full list.</p>}</div>
            ) : <EmptyState icon={CheckCircle2} title={overdueBills.length ? "No matching overdue bills" : "No overdue fees"} description={overdueBills.length ? "Try another search or class filter." : "There are no bills past their due date with an outstanding balance. Keep monitoring this panel as payments are recorded."} />}
            <div className="mt-4 flex flex-wrap gap-2"><Link to="/$page" params={{ page: "debtors" }} className={buttonSecondary}>View all outstanding fees</Link><Link to="/$page" params={{ page: "invoices" }} className={buttonSecondary}>Open all invoices</Link></div>
          </section>
          <div className="grid gap-5 xl:grid-cols-[1.3fr_0.7fr]">
            <section className="rounded-2xl border border-border bg-card p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-foreground">Recent payments</h2><p className="mt-1 text-sm text-muted-foreground">Latest receipts recorded for this school</p></div><Link to="/$page" params={{ page: "payments" }} className={buttonSecondary}>View payments</Link></div>
              {paymentsQuery.error ? <QueryError message={paymentsQuery.error.message} /> : <PaymentsTable payments={recentPayments.slice(0, 6)} onViewReceipt={setSelectedReceipt} />}
            </section>
            <section className="rounded-2xl border border-border bg-card p-5">
              <h2 className="font-semibold text-foreground">Finance activity</h2><p className="mt-1 text-sm text-muted-foreground">Quick access to records that need attention.</p>
              <div className="mt-4 space-y-3"><AttentionItem title="Bills with balances" value={summaryUnavailable ? "—" : String(summaryQuery.data?.outstandingBillCount ?? 0)} detail={summaryUnavailable ? "Could not load receivables" : currency(outstanding)} to="debtors" /><AttentionItem title="Overdue bills" value={summaryUnavailable ? "—" : String(summaryQuery.data?.overdueBillCount ?? 0)} detail={summaryUnavailable ? "Could not load receivables" : currency(overdueTotal)} to="debtors" /><AttentionItem title="Expense records" value={summaryUnavailable || expensesQuery.error ? "—" : String(reportExpenses.length)} detail={summaryUnavailable || expensesQuery.error ? "Could not load expense records" : currency(reportExpenseTotal)} to="expenses" /></div>
            </section>
          </div>
        </div>
      )}

      {!loading && activeTab === "invoices" && (
        <section className="rounded-2xl border border-border bg-card p-5">
          <SectionHeader title="Invoices & bills" description="Search bills, review balances, and generate billing for one or more classes." action={<div className="flex flex-wrap gap-2"><TableExportMenu build={() => ({ title: "Invoice register", headers: ["Invoice","Student","Admission number","Class","Fee structure","Due date","Gross (GHS)","Discount (GHS)","Total (GHS)","Paid (GHS)","Balance (GHS)","Status"], columnTypes: ["text","text","text","text","text","date","money","money","money","money","money","text"], rows: bills.map(bill => [bill.billNumber, studentName(bill.student), bill.student?.admissionNumber ?? "", bill.class?.name ?? "", bill.feeStructure?.name ?? "", dateLabel(bill.dueDate), Number(bill.grossAmount ?? bill.totalAmount), Number(bill.discountAmount ?? 0), Number(bill.totalAmount), Number(bill.paidAmount), Number(bill.balanceAmount), bill.status]), reportInfo: { school: schoolQuery.data?.name, filters: { search: invoiceSearch, status: statusFilter } } })} note="Export reflects the current invoice filters." /><ServerExportButton endpoint="/finance/exports/bills.xlsx" label="Full Excel" className={buttonSecondary} />{canWrite && <button className={buttonPrimary} onClick={() => {  setSelectedFeeStructureId(""); setSelectedClassIds([]); setOptionalFees(null); setShowBillForm(true); }}><Plus className="size-4" /> Generate bills</button>}</div>} />
          <SearchFilters search={search}
            setSearch={setSearch}
            statusFilter={statusFilter} setStatusFilter={value => { setStatusFilter(value); setBillCursorStack([null]); }} statuses={["PENDING", "PARTIALLY_PAID", "PAID", "OVERDUE"]} />
          {invoiceResultsUpdating && <p role="status" className="text-xs text-muted-foreground">Updating invoice results…</p>}
          {billsQuery.error ? <QueryError message={billsQuery.error.message} /> : <BillsTable bills={bills} onViewStudentStatement={openStudentStatement} onRecordPayment={canWrite ? (bill) => { setSelectedBillId(bill.id); setShowPaymentForm(true); } : undefined} onViewInvoice={setSelectedInvoiceForPrint} />}
          <PageControls page={invoiceCursorStack.length} pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setBillCursorStack([null]); setPaymentCursorStack([null]); }} onFirst={() => setBillCursorStack([null])} shown={bills.length} total={billsQuery.data?.total ?? 0}
            canPrevious={!invoiceResultsUpdating && invoiceCursorStack.length > 1}
            canNext={!invoiceResultsUpdating && Boolean(billsQuery.data?.nextCursor)}
            onPrevious={() => setBillCursorStack(invoiceCursorStack.slice(0, -1))}
            onNext={() => {
              const cursor = billsQuery.data?.nextCursor;
              if (!cursor) return;
              setBillCursorSearch(invoiceSearch);
              setBillCursorStack([...invoiceCursorStack, cursor]);
            }} />
        </section>
      )}

      {!loading && activeTab === "payments" && canWrite && <BulkPayments />}

      {!loading && activeTab === "payments" && (
        <section className="rounded-2xl border border-border bg-card p-5">
          <SectionHeader title="Payments & receipts" description="Saved payment transactions from the school finance ledger." action={<div className="flex flex-wrap gap-2"><TableExportMenu build={() => ({ title: "Payment register", headers: ["Receipt","Student","Admission number","Bill","Date","Method","Reference","Amount (GHS)","Status"], columnTypes: ["text","text","text","text","date","text","text","money","text"], rows: filteredPayments.map(payment => [payment.paymentNumber, studentName(payment.student), payment.student?.admissionNumber ?? "", payment.bill?.billNumber ?? "", dateLabel(payment.paymentDate), payment.paymentMethod, payment.referenceNumber ?? "", Number(payment.amount), payment.status]), reportInfo: { school: schoolQuery.data?.name, filters: { search } } })} note="Export reflects the current payment filters." /><ServerExportButton endpoint="/finance/exports/payments.xlsx" label="Full Excel" className={buttonSecondary} />{canWrite && <button className={buttonPrimary} onClick={() => {  setSelectedBillId(""); setShowPaymentForm(true); }}><Plus className="size-4" /> Record payment</button>}</div>} />
          <div className="relative my-4 max-w-md"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><input className={cn(inputClass, "pl-9")} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search receipt, student, or reference" /></div>
          {paymentsQuery.error ? <QueryError message={paymentsQuery.error.message} /> : <PaymentsTable payments={filteredPayments} onViewStudentStatement={openStudentStatement} onViewReceipt={setSelectedReceipt} onReverse={canWrite ? (payment) => { setReverseKind("VOID"); setReverseReason(""); setReverseTarget(payment); } : undefined} />}
          <PageControls page={paymentCursorStack.length} pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setBillCursorStack([null]); setPaymentCursorStack([null]); }} onFirst={() => setPaymentCursorStack([null])} shown={filteredPayments.length} total={paymentsQuery.data?.total ?? 0} canPrevious={paymentCursorStack.length > 1} canNext={Boolean(paymentsQuery.data?.nextCursor)} onPrevious={() => setPaymentCursorStack((stack) => stack.slice(0, -1))} onNext={() => { if (paymentsQuery.data?.nextCursor) setPaymentCursorStack((stack) => [...stack, paymentsQuery.data!.nextCursor!]); }} />
        </section>
      )}

      {!loading && activeTab === "debtors" && (
        <section className="rounded-2xl border border-border bg-card p-5">
          <SectionHeader title="Outstanding fees" description="Bills with a positive balance, calculated from saved billing records." />
          {billsQuery.error ? <QueryError message={billsQuery.error.message} /> : <BillsTable bills={debtors.filter((bill) => {
            const term = search.trim().toLowerCase();
            return !term || bill.billNumber.toLowerCase().includes(term) || studentName(bill.student).toLowerCase().includes(term) || (bill.class?.name ?? "").toLowerCase().includes(term);
          })} onViewStudentStatement={openStudentStatement} onRecordPayment={canWrite ? (bill) => { setSelectedBillId(bill.id); setShowPaymentForm(true); } : undefined} onViewInvoice={setSelectedInvoiceForPrint} />}
          <PageControls page={billCursorStack.length} pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setBillCursorStack([null]); setPaymentCursorStack([null]); }} onFirst={() => setBillCursorStack([null])} shown={debtors.filter((bill) => { const term = search.trim().toLowerCase(); return !term || bill.billNumber.toLowerCase().includes(term) || studentName(bill.student).toLowerCase().includes(term) || (bill.class?.name ?? "").toLowerCase().includes(term); }).length} total={billsQuery.data?.total ?? 0} canPrevious={billCursorStack.length > 1} canNext={Boolean(billsQuery.data?.nextCursor)} onPrevious={() => setBillCursorStack((stack) => stack.slice(0, -1))} onNext={() => { if (billsQuery.data?.nextCursor) setBillCursorStack((stack) => [...stack, billsQuery.data!.nextCursor!]); }} />
        </section>
      )}

      {!loading && activeTab === "reports" && (
        <div className="space-y-6">
          <AccountantFinanceReportingWorkspace />
          <FinanceBreakdownReports />
          <AccountantFinanceDetailedReportingWorkspace
            bills={bills}
            payments={payments}
            classes={classes}
          />
        </div>
      )}

      {!loading && activeTab === "expenses" && (
        <section className="rounded-2xl border border-border bg-card p-5">
          <SectionHeader title="Operating expenses" description="Expense entries saved to the school database." action={canWrite ? <button className={buttonPrimary} onClick={() => {  setShowExpenseForm(true); }}><Plus className="size-4" /> Add expense</button> : undefined} />
          {expensesQuery.error ? <QueryError message={expensesQuery.error.message} /> : <ExpensesTable expenses={expenses} />}
        </section>
      )}

      {!loading && !payrollQuery.isPending && activeTab === "payroll" && (
        <section className="rounded-2xl border border-border bg-card p-5">
          <SectionHeader title="Payroll records" description="Saved payroll runs and totals. This workspace does not fabricate salary data." />
          {payrollQuery.error ? <QueryError message={payrollQuery.error.message} /> : payroll.length ? (
            <div className="mt-4 overflow-x-auto">
              <DataTable rows={payroll} columns={[{ id: "period", header: "Payroll period", cell: (run) => new Date(run.year, run.month - 1, 1).toLocaleDateString("en-GH", { month: "long", year: "numeric" }), value: (run) => run.year * 100 + run.month },
{ id: "status", header: "Status", cell: (run) => <StatusBadge value={run.status} />, value: (run) => run.status },
{ id: "totalGross", header: "Gross", cell: (run) => currency(run.totalGross), value: (run) => Number(run.totalGross), className: "text-right tabular-nums" },
{ id: "totalTax", header: "Tax", cell: (run) => currency(run.totalTax), value: (run) => Number(run.totalTax), className: "text-right tabular-nums" },
{ id: "totalNet", header: "Net", cell: (run) => currency(run.totalNet), value: (run) => Number(run.totalNet), className: "text-right tabular-nums" },
{ id: "slips", header: "Payslips", cell: (run) => run.payslips.length, value: (run) => run.payslips.length },
{ id: "actions", header: "Actions", cell: (run) => <button className="text-xs font-semibold text-primary hover:underline" onClick={() => setSelectedPayrollId(run.id)}>View payslips</button>, sortable: false } ] satisfies DataTableColumn<(typeof payroll)[number]>[]} getRowId={(run) => run.id} emptyTitle="No records" emptyDescription="No records match the current selection." exportTitle="Payroll register" searchable={false} embedded />
            </div>
          ) : <EmptyState icon={Wallet} title="No payroll runs yet" description="Payroll becomes available here when an authorised payroll process creates a saved payroll run." />}
        </section>
      )}

      {!loading && activeTab === "inventory" && (
        <section className="rounded-2xl border border-border bg-card p-5">
          <SectionHeader
            title="Supplies & inventory"
            description="Track stock quantities, minimum levels, and auditable stock-in / stock-out movements."
            action={<button className={buttonPrimary} onClick={() => {  setShowInventoryForm(true); }}><Plus className="size-4" /> Add item</button>}
          />
          {inventoryQuery.error ? <QueryError message={inventoryQuery.error.message} /> : inventoryItems.length ? (
            <div className="mt-4 overflow-x-auto">
              <DataTable rows={inventoryItems} columns={[{ id: "item", header: "Item", cell: (item) => <><div className="font-semibold text-foreground">{item.name}</div><div className="text-xs text-muted-foreground">{item.description || item.unit || "—"}</div></>, value: (item) => item.name },
{ id: "category", header: "Category", cell: (item) => item.category || "Uncategorised", value: (item) => item.category ?? "" },
{ id: "quantity", header: "On hand", cell: (item) => `${item.quantity} ${item.unit || "pcs"}`, value: (item) => item.quantity, className: "text-right tabular-nums" },
{ id: "minimum", header: "Minimum", cell: (item) => item.minQuantity, value: (item) => item.minQuantity },
{ id: "status", header: "Stock status", cell: (item) => <StatusBadge value={item.quantity <= item.minQuantity ? "LOW STOCK" : "IN STOCK"} />, value: (item) => item.quantity <= item.minQuantity ? "LOW STOCK" : "IN STOCK" },
{ id: "updated", header: "Updated", cell: (item) => dateLabel(item.updatedAt), value: (item) => item.updatedAt },
{ id: "actions", header: "Actions", cell: (item) => <button className="text-xs font-semibold text-primary hover:underline" onClick={() => {  setStockItemId(item.id); }}>Record movement</button>, sortable: false } ] satisfies DataTableColumn<(typeof inventoryItems)[number]>[]} getRowId={(item) => item.id} emptyTitle="No records" emptyDescription="No records match the current selection." exportTitle="Inventory items" searchable={false} embedded />
            </div>
          ) : <EmptyState icon={Package} title="No inventory items yet" description="Create an item and record its opening quantity. Every subsequent stock-in or stock-out is stored as a dated movement." />}
        </section>
      )}

      {activeTab === "announcements" && <AdminAnnouncementsWorkspace mode="accountant" />}

      {selectedInvoiceForPrint && (
        <Modal title="Invoice summary" description="Print-ready summary of the saved bill record."
          onClose={() => setSelectedInvoiceForPrint(null)}
          footer={<TableExportMenu
            triggerClassName={buttonPrimary}
            openUp
            officialPdf={() => apiDownload(`/finance/bills/${encodeURIComponent(selectedInvoiceForPrint.id)}/invoice.pdf`)}
            onPrint={() => window.print()}
            build={() => {
              const invoice = selectedInvoiceForPrint;
              return {
                title: "Invoice " + invoice.billNumber,
                headers: ["Field", "Value"],
                rows: [
                  ["Invoice", invoice.billNumber],
                  ["Student", studentName(invoice.student)],
                  ["Admission number", invoice.student?.admissionNumber ?? ""],
                  ["Class", invoice.class?.name ?? ""],
                  ["Fee structure", invoice.feeStructure?.name ?? ""],
                  ["Academic year", invoice.academicYear?.name ?? ""],
                  ["Term", invoice.term?.name ?? ""],
                  ["Issued", dateLabel(invoice.issuedAt)],
                  ["Due date", dateLabel(invoice.dueDate)],
                  ["Gross fees (GHS)", Number(invoice.grossAmount ?? invoice.totalAmount)],
                  ["Discounts (GHS)", Number(invoice.discountAmount ?? 0)],
                  ["Total (GHS)", Number(invoice.totalAmount)],
                  ["Paid (GHS)", Number(invoice.paidAmount)],
                  ["Balance (GHS)", Number(invoice.balanceAmount)],
                  ["Status", invoice.status],
                ],
                reportInfo: {
                  school: schoolQuery.data?.name,
                  period: [invoice.academicYear?.name, invoice.term?.name].filter(Boolean).join(" · "),
                },
              };
            }}
          />}>
          <section className="finance-document-print rounded-xl border border-border p-5">
            <div className="invoice-print-header mb-5 flex items-center gap-3 border-b border-border pb-4">
              {schoolQuery.data?.logo ? <img src={schoolQuery.data.logo} alt="" className="size-14 rounded-lg object-contain" /> : <div aria-hidden="true" className="flex size-14 items-center justify-center rounded-lg bg-muted text-lg font-bold text-foreground">{(schoolQuery.data?.name ?? "SH").slice(0, 2).toUpperCase()}</div>}
              <div className="min-w-0 flex-1"><p className="font-bold text-foreground">{schoolQuery.data?.name ?? "SchoolHub"}</p><p className="mt-1 text-xs text-muted-foreground">{[schoolQuery.data?.address, schoolQuery.data?.phone, schoolQuery.data?.email].filter(Boolean).join(" · ") || "School finance office"}</p></div>
            </div>
            <div className="invoice-print-summary flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div><p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">SchoolHub · Student invoice</p><h2 className="mt-1 text-xl font-bold text-foreground">{selectedInvoiceForPrint.billNumber}</h2><p className="mt-1 text-sm text-muted-foreground">Issued {dateLabel(selectedInvoiceForPrint.issuedAt)}</p></div>
              <div className="text-right"><p className="text-xs text-muted-foreground">Current invoice charge</p><p className="mt-1 text-xl font-bold tabular-nums text-foreground">{currency(selectedInvoiceForPrint.totalAmount)}</p><p className="mt-1 text-xs text-muted-foreground">Total due at issue incl. previous balances</p><p className="font-bold tabular-nums text-foreground">{currency(selectedInvoiceForPrint.totalDueAtIssue ?? selectedInvoiceForPrint.totalAmount)}</p><StatusBadge value={selectedInvoiceForPrint.status} /></div>
            </div>
            <div className="invoice-print-meta grid gap-x-6 gap-y-4 py-4 sm:grid-cols-2">
              <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Student</p><p className="mt-1 font-semibold text-foreground">{studentName(selectedInvoiceForPrint.student)}</p><p className="mt-1 text-xs text-muted-foreground">Admission no. {selectedInvoiceForPrint.student?.admissionNumber || "—"}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Class</p><p className="mt-1 font-semibold text-foreground">{selectedInvoiceForPrint.class?.name || "Class not recorded"}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Fee structure</p><p className="mt-1 font-semibold text-foreground">{selectedInvoiceForPrint.feeStructure?.name || "Fee bill"}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Academic period</p><p className="mt-1 font-semibold text-foreground">{[selectedInvoiceForPrint.academicYear?.name, selectedInvoiceForPrint.term?.name].filter(Boolean).join(" · ") || "Not specified"}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Due date</p><p className="mt-1 font-semibold text-foreground">{dateLabel(selectedInvoiceForPrint.dueDate)}</p></div>
            </div>
            {selectedInvoiceForPrint.notes?.trim() && <section className="invoice-print-message my-3 rounded-xl border border-border bg-muted/30 p-4"><h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Message from the school</h3><FormattedMessageBody value={selectedInvoiceForPrint.notes} html={/^<(?:p|ul|ol|blockquote|pre)[>\s]/i.test(selectedInvoiceForPrint.notes.trim()) ? selectedInvoiceForPrint.notes : null} className="mt-2 break-words text-sm leading-6 text-foreground" /> </section>}
            {selectedInvoiceForPrint.carryForwards?.length ? <section className="rounded-xl border border-warning/30 bg-warning/5 p-4"><h3 className="text-sm font-semibold text-foreground">Previous balance brought forward</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Amounts below are snapshots from earlier invoices. Those original invoices remain open; this section does not create a second charge.</p><div className="mt-3 space-y-2">{selectedInvoiceForPrint.carryForwards.map((carry) => <div key={carry.id} className="grid grid-cols-[1fr_auto] gap-3 text-sm"><span className="text-foreground">{carry.sourceBillNumber} · {[carry.sourceAcademicYearName,carry.sourceTermName].filter(Boolean).join(" / ") || "Earlier term"}</span><span className="font-semibold tabular-nums">{currency(carry.amount)}</span></div>)}</div><div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-sm font-semibold"><span>Total of prior-balance snapshots</span><span className="tabular-nums">{currency(selectedInvoiceForPrint.previousBalanceTotal ?? "0.00")}</span></div></section> : null}
            {selectedInvoiceForPrint.items?.length ? <div className="invoice-print-items py-4"><h3 className="mb-2 text-sm font-semibold text-foreground">Fee items</h3><div className="overflow-x-auto"><Table dense scroll={false} className="w-full min-w-[520px] text-left text-sm"><TableHeader><TableRow className="border-b border-border text-xs text-muted-foreground"><TableHead>Description</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Unit amount</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="text-right">Discount</TableHead></TableRow></TableHeader><TableBody>{selectedInvoiceForPrint.items.map(item => <TableRow key={item.id} className="border-b border-border/70 last:border-0"><TableCell className="text-foreground">{item.description}</TableCell><TableCell className="text-right tabular-nums">{item.quantity}</TableCell><TableCell className="text-right tabular-nums">{currency(item.amount)}</TableCell><TableCell className="text-right font-medium tabular-nums">{currency(item.totalAmount)}</TableCell><TableCell className="text-right tabular-nums text-success">{Number(item.discountAmount ?? 0) > 0 ? "−" + currency(item.discountAmount ?? 0) : "—"}</TableCell></TableRow>)}</TableBody></Table></div></div> : null}
            <div className="invoice-print-totals border-y border-border py-4">{Number(selectedInvoiceForPrint.discountAmount ?? 0) > 0 && <><div className="grid grid-cols-[1fr_auto] gap-3 py-2 text-sm"><span className="text-muted-foreground">Original fees</span><span className="font-medium tabular-nums text-foreground">{currency(selectedInvoiceForPrint.grossAmount ?? selectedInvoiceForPrint.totalAmount)}</span></div>{selectedInvoiceForPrint.concessions?.map((concession) => <div key={concession.id} className="grid grid-cols-[1fr_auto] gap-3 py-1 text-sm"><span className="text-success">{concession.label}</span><span className="font-medium tabular-nums text-success">−{currency(concession.amount)}</span></div>)}<div className="grid grid-cols-[1fr_auto] gap-3 border-t border-border py-2 text-sm"><span className="text-muted-foreground">Discounts & scholarships</span><span className="font-semibold tabular-nums text-success">−{currency(selectedInvoiceForPrint.discountAmount ?? 0)}</span></div></>}<div className="grid grid-cols-[1fr_auto] gap-3 py-2 text-sm"><span className="text-muted-foreground">Current-term charge</span><span className="font-semibold tabular-nums text-foreground">{currency(selectedInvoiceForPrint.totalAmount)}</span></div><div className="grid grid-cols-[1fr_auto] gap-3 py-2 text-sm"><span className="text-muted-foreground">Payments recorded</span><span className="font-semibold tabular-nums text-foreground">{currency(selectedInvoiceForPrint.paidAmount)}</span></div><div className="grid grid-cols-[1fr_auto] gap-3 border-t border-border pt-3 text-base"><span className="font-semibold text-foreground">Current-invoice balance</span><span className="font-bold tabular-nums text-foreground">{currency(selectedInvoiceForPrint.balanceAmount)}</span></div></div><p className="mt-3 text-xs leading-5 text-muted-foreground">Previous-term receivables remain open against their original invoices. The total due at issue is shown for family convenience; payment allocation clears the oldest open invoice first.</p>
            <p className="py-3 text-sm font-medium capitalize">{amountInWords(selectedInvoiceForPrint.totalAmount)}</p>
          </section>
          <div className="mt-4 flex justify-end"><PrintPaperButton className={buttonPrimary} /></div>
        </Modal>
      )}

      {selectedReceipt && (
        <Modal title="Payment receipt" description="Saved receipt details from the school payment ledger." onClose={() => setSelectedReceipt(null)}>
          <section className="finance-document-print rounded-xl border border-border p-5">
            <div className="mb-5 flex items-center gap-3 border-b border-border pb-4">
              {schoolQuery.data?.logo ? <img src={schoolQuery.data.logo} alt="" className="size-14 rounded-lg object-contain" /> : <div aria-hidden="true" className="flex size-14 items-center justify-center rounded-lg bg-muted text-lg font-bold text-foreground">{(schoolQuery.data?.name ?? "SH").slice(0, 2).toUpperCase()}</div>}
              <div className="min-w-0 flex-1"><p className="font-bold text-foreground">{schoolQuery.data?.name ?? "SchoolHub"}</p><p className="mt-1 text-xs text-muted-foreground">{[schoolQuery.data?.address, schoolQuery.data?.phone, schoolQuery.data?.email].filter(Boolean).join(" · ") || "School finance office"}</p></div>
            </div>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div><p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">SchoolHub · Official receipt record</p><h2 className="mt-1 text-xl font-bold text-foreground">{selectedReceipt.paymentNumber}</h2><p className="mt-1 text-sm text-muted-foreground">{dateLabel(selectedReceipt.paymentDate)}</p></div>
              <div className="text-right"><p className="text-xs text-muted-foreground">Amount received</p><p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{currency(selectedReceipt.amount)}</p><StatusBadge value={selectedReceipt.status} /></div>
            </div>
            <div className="grid gap-x-6 gap-y-4 py-4 sm:grid-cols-2">
              <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Student</p><p className="mt-1 font-semibold text-foreground">{studentName(selectedReceipt.student)}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Admission number</p><p className="mt-1 font-semibold text-foreground">{selectedReceipt.student?.admissionNumber || "—"}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Invoice</p><p className="mt-1 font-semibold text-foreground">{selectedReceipt.bill?.billNumber || "Unallocated payment"}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Payment method</p><p className="mt-1 font-semibold text-foreground">{selectedReceipt.paymentMethod.replaceAll("_", " ")}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Transaction reference</p><p className="mt-1 font-semibold text-foreground">{selectedReceipt.referenceNumber || "—"}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Recorded by</p><p className="mt-1 font-semibold text-foreground">{selectedReceipt.recordedBy?.name || selectedReceipt.recordedBy?.email || "School accounts"}</p></div>
            </div>
            {selectedReceipt.status !== "COMPLETED" && <p className="border-t border-border pt-3 text-xs leading-5 text-muted-foreground">This transaction is marked {selectedReceipt.status.replaceAll("_", " ")}. It should not be treated as a completed receipt until its status is confirmed.</p>}
            <div className="border-t border-border pt-4"><p className="text-xs text-muted-foreground">This document reflects the saved SchoolHub payment record. It does not independently verify a bank or mobile-money transaction.</p><div className="mt-8 grid grid-cols-2 gap-8 text-xs text-muted-foreground"><div className="border-t border-border pt-2">Received by</div><div className="border-t border-border pt-2">Authorised by</div></div></div>
            <p className="mt-4 text-sm font-medium capitalize">{amountInWords(selectedReceipt.amount)}</p>
          </section>
          <div className="payment-receipt-actions mt-4 flex flex-wrap justify-end gap-2">
            <ServerExportButton endpoint={`/finance/payments/${encodeURIComponent(selectedReceipt.id)}/receipt.pdf`} label="Official PDF" className={buttonSecondary} /><TableExportMenu build={() => ({ title: "Receipt " + selectedReceipt.paymentNumber, headers: ["Field","Value"], rows: [["Receipt",selectedReceipt.paymentNumber],["Student",studentName(selectedReceipt.student)],["Admission number",selectedReceipt.student?.admissionNumber ?? ""],["Invoice",selectedReceipt.bill?.billNumber ?? ""],["Date",dateLabel(selectedReceipt.paymentDate)],["Payment method",selectedReceipt.paymentMethod],["Reference",selectedReceipt.referenceNumber ?? ""],["Amount (GHS)",Number(selectedReceipt.amount)],["Status",selectedReceipt.status]], reportInfo: { school: schoolQuery.data?.name, period: dateLabel(selectedReceipt.paymentDate) } })} />
            <PrintPaperButton className={buttonPrimary} />
          </div>
        </Modal>
      )}

      {showPaymentForm && (
        <AccountantRecordPaymentDialog
          bills={bills}
          classes={classes}
          initialBillId={selectedBillId}
          isSubmitting={recordPayment.isPending}
          errorMessage={recordPayment.error?.message}

          onClose={() => {
            setShowPaymentForm(false);
            setSelectedBillId("");
          }}
          onSubmit={(input) => {

            recordPayment.mutate(input);
          }}
        />
      )}

        {reverseTarget && (
          <Modal
            title={`Reverse receipt ${reverseTarget.paymentNumber}`}
            description="The receipt is kept on record as reversed. The amount is taken back off the bill and the ledger is corrected."
            onClose={() => setReverseTarget(null)}
          >
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                reversePayment.mutate({ id: reverseTarget.id, kind: reverseKind, reason: reverseReason.trim() });
              }}
            >
              <LabeledField label="Reason for reversal">
                <Select value={reverseKind} onValueChange={(value) => setReverseKind(value as "VOID" | "REFUND")}><SelectTrigger aria-label="Reversal type" className={inputClass}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="VOID">Recorded in error (void)</SelectItem><SelectItem value="REFUND">Money returned to the payer (refund)</SelectItem></SelectContent></Select>
              </LabeledField>
              <LabeledField label="Explain what happened (kept in the audit trail)">
                <textarea className={inputClass} rows={3} minLength={10} maxLength={500} required value={reverseReason} onChange={(event) => setReverseReason(event.target.value)} />
              </LabeledField>
              <InlineError error={reversePayment.error} />
              <ModalActions onCancel={() => setReverseTarget(null)} busy={reversePayment.isPending} submitLabel="Reverse payment" />
            </form>
          </Modal>
        )}

      {showBillForm && (
        <Modal title="Generate student bills" description="Bill multiple classes on the same fee structure in one run." onClose={() => { if (generateBills.isPending) return; setShowBillForm(false); setSelectedFeeStructureId(""); setSelectedClassIds([]); setOptionalFees(null); setBillNote(""); }}>
          <form onSubmit={submitBill} className="space-y-4">

            {yearsQuery.error && <QueryError message={yearsQuery.error.message} />}
            {feeStructuresQuery.error && <QueryError message={feeStructuresQuery.error.message} />}
            {classesQuery.error && <QueryError message={classesQuery.error.message} />}
            {!currentYear || !currentTerm ? <div role="alert" className="rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm text-foreground">A current academic year and term must be selected in School Settings before billing.</div> : <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">Billing period: <span className="font-semibold text-foreground">{currentYear.name} · {currentTerm.name}</span></p>}
            <fieldset disabled={generateBills.isPending} className="space-y-4">
            <LabeledField label="Fee structure">
              <Select name="feeStructureId" required disabled={generateBills.isPending} value={selectedFeeStructureId} onValueChange={(value) => { setSelectedFeeStructureId(value); setSelectedClassIds([]); setOptionalFees(null); }}>
                <SelectTrigger aria-label="Fee structure" className={inputClass}><SelectValue placeholder="Select a fee structure…" /></SelectTrigger>
                <SelectContent>{feeStructures.map((fee) => <SelectItem key={fee.id} value={fee.id}>{fee.name} · {currency(fee.items.filter((item) => !item.isOptional).reduce((sum, item) => sum + Number(item.amount), 0))}{fee.items.some((item) => item.isOptional) ? " + optional items" : ""}</SelectItem>)}</SelectContent>
              </Select>
            </LabeledField>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-foreground">Classes to bill</legend>
              {!selectedFeeStructure ? <p className="text-sm text-muted-foreground">Choose a fee structure to see its eligible classes.</p>
                : !billTargetClasses.length ? <p className="text-sm text-muted-foreground">There are no eligible active classes.</p>
                : <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-muted-foreground">{billingClassIds.length} of {billTargetClasses.length} classes selected</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={buttonSecondary} disabled={billingClassIds.length === billTargetClasses.length || billTargetClasses.length > 100}
                        onClick={() => { setSelectedClassIds(billTargetClasses.map(schoolClass => schoolClass.id)); setOptionalFees(null); }}>Select all</button>
                      <button type="button" className={buttonSecondary} disabled={!billingClassIds.length}
                        onClick={() => { setSelectedClassIds([]); setOptionalFees(null); }}>Clear</button>
                    </div>
                  </div>
                  {billTargetClasses.length > 100 && <p className="text-xs text-muted-foreground">Select up to 100 classes per run.</p>}
                  <div className="grid max-h-48 gap-1 overflow-auto rounded-xl border border-border p-2 sm:grid-cols-2">
                    {billTargetClasses.map(schoolClass => {
                      const checked = selectedClassIds.includes(schoolClass.id);
                      return <label className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-foreground hover:bg-muted" key={schoolClass.id}>
                        <input type="checkbox" checked={checked} disabled={!checked && billingClassIds.length >= 100} className="size-4 shrink-0 accent-primary"
                          onChange={event => {
                            setSelectedClassIds(event.target.checked ? [...selectedClassIds, schoolClass.id] : selectedClassIds.filter(id => id !== schoolClass.id));
                            setOptionalFees(null);
                          }} />
                        {schoolClass.name}
                      </label>;
                    })}
                  </div>
                </>}
            </fieldset>
            {billingClassIds.length > 0 && currentTerm && (billingRosterQuery.isPending
              ? <p role="status" className="text-sm text-muted-foreground">Loading billing roster…</p>
              : billingRosterQuery.error ? <div className="space-y-2"><QueryError message={billingRosterQuery.error.message} />
                <button type="button" className={buttonSecondary} onClick={() => void billingRosterQuery.refetch()}>Retry roster</button></div>
              : <p role="status" className="rounded-xl bg-muted p-3 text-sm text-foreground">
                {billingRosterQuery.data?.length ? `${billingRosterQuery.data.length} active students across the selected classes. Existing invoices are skipped.` : "No active students in the selected classes for this term."}
              </p>)}
            {optionalFeeItems.length > 0 && !!billingRosterQuery.data?.length && <section aria-labelledby="optional-fees-heading" className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
              <div>
                <h3 id="optional-fees-heading" className="text-sm font-semibold text-foreground">Optional fee items</h3>
                <p className="mt-1 text-xs text-muted-foreground">Choose which students use each service. Only those students will be charged for it.</p>
              </div>
              {optionalFeeItems.map(item => item.followsBusRoster ? (
                  <details key={item.id} className="rounded-lg border border-border bg-card p-3 text-sm">
                    <summary className="cursor-pointer font-medium">
                      {item.name} · {currency(item.amount)} · {busRiders.length} {busRiders.length === 1 ? "rider" : "riders"}
                    </summary>
                    {busRiders.length ? (
                      <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs text-muted-foreground">
                        {busRiders.map(student => <li key={student.id}>{student.name} · {student.reference}</li>)}
                      </ul>
                    ) : <p className="mt-2 text-xs text-muted-foreground">No riders in the selected classes for this term.</p>}
                  </details>
                ) : (
                  <OptionalFeeRoster key={item.id} name={item.name} amount={currency(item.amount)}
                    students={billingRosterQuery.data} selected={optionalRecipients[item.id] ?? []}
                    onChange={ids => setOptionalFees({ scope: feeScope, recipients: { ...optionalRecipients, [item.id]: ids } })} />
                ))}
            </section>}
            <LabeledField label="Due date (optional)"><DatePicker name="dueDate" buttonClassName={inputClass} /></LabeledField>
            <MessageBodyField id="generated-bill-note" label="Message for families (optional)" value={billNote} onChange={setBillNote} maxLength={2000} helperText="Printed on each generated invoice" placeholder="Add a short note for families about this bill…" />
            </fieldset>
            <InlineError error={generateBills.error} />
            <ModalActions onCancel={() => { setShowBillForm(false); setSelectedFeeStructureId(""); setSelectedClassIds([]); setOptionalFees(null); setBillNote(""); }} busy={generateBills.isPending} disabled={billingUnavailable} submitLabel="Generate bills" />
          </form>
        </Modal>
      )}

      {selectedPayroll && (
        <Modal
          title={`Payslips · ${new Date(selectedPayroll.year, selectedPayroll.month - 1, 1).toLocaleDateString("en-GH", { month: "long", year: "numeric" })}`}
          description="Review the saved salary components and payment status for this payroll run."
          onClose={() => setSelectedPayrollId("")}
        >
          {selectedPayroll.payslips.length ? (
            <div className="overflow-x-auto">
              <DataTable rows={selectedPayroll.payslips} columns={[{ id: "staff", header: "Staff reference", cell: (slip) => slip.staffId ? `Staff · ${slip.staffId}` : slip.teacherId ? `Teacher · ${slip.teacherId}` : "Staff not linked", value: (slip) => slip.staffId ?? slip.teacherId ?? "" },
{ id: "basicSalary", header: "Basic", cell: (slip) => currency(slip.basicSalary), value: (slip) => Number(slip.basicSalary), className: "text-right tabular-nums" },
{ id: "allowances", header: "Allowances", cell: (slip) => currency(slip.allowances), value: (slip) => Number(slip.allowances), className: "text-right tabular-nums" },
{ id: "grossSalary", header: "Gross", cell: (slip) => currency(slip.grossSalary), value: (slip) => Number(slip.grossSalary), className: "text-right tabular-nums" },
{ id: "netSalary", header: "Net", cell: (slip) => currency(slip.netSalary), value: (slip) => Number(slip.netSalary), className: "text-right tabular-nums" },
{ id: "payment", header: "Payment", cell: (slip) => <StatusBadge value={slip.paymentStatus} />, value: (slip) => slip.paymentStatus } ] satisfies DataTableColumn<(typeof selectedPayroll.payslips)[number]>[]} getRowId={(slip) => slip.id} emptyTitle="No records" emptyDescription="No records match the current selection." exportTitle="Payroll payslips" searchable={false} embedded />
            </div>
          ) : <EmptyState icon={Wallet} title="No payslips in this run" description="This payroll record does not contain saved payslips." />}
          <div className="mt-5 flex justify-end"><button type="button" className={buttonSecondary} onClick={() => setSelectedPayrollId("")}>Close</button></div>
        </Modal>
      )}

      {showInventoryForm && (
        <Modal title="Add inventory item" description="Create a stock item with a minimum quantity threshold and optional opening stock." onClose={() => setShowInventoryForm(false)}>
          <form onSubmit={submitInventoryItem} className="space-y-4">

            <LabeledField label="Item name"><input name="name" required minLength={2} maxLength={150} className={inputClass} placeholder="e.g. Exercise books, lab glassware" /></LabeledField>
            <div className="grid gap-4 sm:grid-cols-2">
              <LabeledField label="Category"><input name="category" className={inputClass} placeholder="Books, stationery, equipment…" /></LabeledField>
              <LabeledField label="Unit"><input name="unit" required defaultValue="pcs" className={inputClass} placeholder="pcs, boxes, litres…" /></LabeledField>
              <LabeledField label="Opening quantity"><input name="initialQuantity" type="number" min="0" step="1" required defaultValue="0" className={inputClass} /></LabeledField>
              <LabeledField label="Minimum quantity"><input name="minQuantity" type="number" min="0" step="1" required defaultValue="0" className={inputClass} /></LabeledField>
            </div>
            <LabeledField label="Description (optional)"><textarea name="description" maxLength={500} className={cn(inputClass, "h-20 py-2")} placeholder="Storage location or item details" /></LabeledField>
            <InlineError error={createInventoryItem.error} />
            <ModalActions onCancel={() => setShowInventoryForm(false)} busy={createInventoryItem.isPending} submitLabel="Create item" />
          </form>
        </Modal>
      )}

      {stockItemId && (
        <Modal title="Record stock movement" description={`Update quantities for ${inventoryItems.find((item) => item.id === stockItemId)?.name ?? "this item"}. Stock cannot go below zero.`} onClose={() => setStockItemId("")}>
          <form onSubmit={submitStockMovement} className="space-y-4">

            <div className="grid gap-4 sm:grid-cols-2">
              <LabeledField label="Movement type"><Select name="type" required defaultValue="IN"><SelectTrigger aria-label="Movement type" className={inputClass}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="IN">Stock in — received</SelectItem><SelectItem value="OUT">Stock out — issued</SelectItem></SelectContent></Select></LabeledField>
              <LabeledField label="Quantity"><input name="quantity" type="number" required min="1" step="1" className={inputClass} /></LabeledField>
              <LabeledField label="Movement date"><DatePicker name="date" required defaultValue={new Date().toISOString().slice(0, 10)} buttonClassName={inputClass} /></LabeledField>
              <LabeledField label="Recipient (optional)"><input name="recipientName" maxLength={150} className={inputClass} placeholder="Staff member / department" /></LabeledField>
            </div>
            <LabeledField label="Description (optional)"><textarea name="description" maxLength={500} className={cn(inputClass, "h-20 py-2")} placeholder="Reason or reference" /></LabeledField>
            <InlineError error={recordStockMovement.error} />
            <ModalActions onCancel={() => setStockItemId("")} busy={recordStockMovement.isPending} submitLabel="Save movement" />
          </form>
        </Modal>
      )}

      {showExpenseForm && (
        <Modal title="Record an expense" description="Save a school expense to the database. Enter the actual payment and reference details." onClose={() => setShowExpenseForm(false)}>
          <form onSubmit={submitExpense} className="space-y-4">

            <div className="grid gap-4 sm:grid-cols-2">
              <LabeledField label="Date"><DatePicker name="date" required defaultValue={new Date().toISOString().slice(0, 10)} buttonClassName={inputClass} /></LabeledField>
              <LabeledField label="Amount (GHS)"><input name="amount" type="number" required min="0.01" step="0.01" className={inputClass} placeholder="0.00" /></LabeledField>
              <LabeledField label="Payee (optional)"><input name="payee" className={inputClass} placeholder="Supplier or recipient" /></LabeledField>
              <LabeledField label="Category"><Select name="category" required defaultValue="OTHER"><SelectTrigger aria-label="Expense category" className={inputClass}><SelectValue /></SelectTrigger><SelectContent>{["UTILITIES", "SUPPLIES", "MAINTENANCE", "TRANSPORT", "RENT", "INSURANCE", "TAXES", "SALARY", "OTHER"].map((category) => <SelectItem key={category} value={category}>{category.replaceAll("_", " ")}</SelectItem>)}</SelectContent></Select></LabeledField>
              <LabeledField label="Payment method"><Select name="paymentMethod" required defaultValue="BANK_TRANSFER"><SelectTrigger aria-label="Payment method" className={inputClass}><SelectValue /></SelectTrigger><SelectContent>{["BANK_TRANSFER", "CASH", "CHEQUE", "MOBILE_MONEY", "CARD", "ONLINE", "OTHER"].map((method) => <SelectItem key={method} value={method}>{method.replaceAll("_", " ")}</SelectItem>)}</SelectContent></Select></LabeledField>
              <LabeledField label="Reference number (optional)"><input name="referenceNumber" className={inputClass} placeholder="Voucher / transaction reference" /></LabeledField>
            </div>
            <LabeledField label="Description"><textarea name="description" required minLength={3} className={cn(inputClass, "h-20 py-2")} placeholder="What was purchased or paid for?" /></LabeledField>
            <InlineError error={createExpense.error} />
            <ModalActions onCancel={() => setShowExpenseForm(false)} busy={createExpense.isPending} submitLabel="Save expense" />
          </form>
        </Modal>
      )}
    </div>
  );
}

function DashboardMetricLink({ to, label, value, detail, icon: Icon }: { to: string; label: string; value: string; detail: string; icon: typeof Wallet }) {
  return <Link to="/$page" params={{ page: to }} className="group rounded-2xl border border-border bg-card p-4 transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <div className="flex items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{label}</p><span className="rounded-xl bg-muted p-2 transition group-hover:bg-primary/10"><Icon className="size-4 text-foreground" /></span></div>
    <p className="mt-3 break-words text-xl font-bold tracking-tight text-foreground sm:text-2xl">{value}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary">View records <span aria-hidden="true">→</span></span>
  </Link>;
}

function SectionHeader({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold text-foreground">{title}</h2><p className="mt-1 text-sm text-muted-foreground">{description}</p></div>{action}</div>;
}

function SearchFilters({ search, setSearch, statusFilter, setStatusFilter, statuses }: { search: string; setSearch: (value: string) => void; statusFilter: string; setStatusFilter: (value: string) => void; statuses: string[] }) {
  return <div className="my-4 flex flex-wrap gap-3"><div className="relative min-w-56 flex-1"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><input className={cn(inputClass, "pl-9")} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search bill, student, or class" /></div><Select value={statusFilter} onValueChange={setStatusFilter}><SelectTrigger aria-label="Filter bills by status" className={cn(inputClass, "w-auto min-w-40")}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ALL">All statuses</SelectItem>{statuses.map((status) => <SelectItem key={status} value={status}>{status.replaceAll("_", " ")}</SelectItem>)}</SelectContent></Select></div>;
}

function openStudentStatement(studentId: string) {
  window.location.href = `/student-statements?studentId=${encodeURIComponent(studentId)}`;
}

/** Server-side pager with the same look as the built-in table footer used on Payroll. Cursor paging has no "last page" jump. */
function PageControls({ shown, total, page, pageSize, canPrevious, canNext, onFirst, onPrevious, onNext, onPageSizeChange }: { shown: number; total: number; page: number; pageSize: number; canPrevious: boolean; canNext: boolean; onFirst: () => void; onPrevious: () => void; onNext: () => void; onPageSizeChange: (size: number) => void }) {
  const from = (page - 1) * pageSize + 1;
  const arrow = "inline-flex size-7 items-center justify-center rounded-md border border-border text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-[11px] text-muted-foreground">
      <span role="status">{shown === 0 ? "0 rows" : `${from}–${from + shown - 1} of ${total}`}</span>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">Rows per page
          <select className="h-8 rounded-md border border-border bg-background px-2 text-xs" value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))}>
            {[10, 25, 50, 100].map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
        <span>Page {page} of {Math.max(page, Math.ceil(total / pageSize))}</span>
        <div className="flex gap-1">
          <button type="button" aria-label="First page" className={arrow} disabled={!canPrevious} onClick={onFirst}><ChevronsLeft className="size-3.5" /></button>
          <button type="button" aria-label="Previous page" className={arrow} disabled={!canPrevious} onClick={onPrevious}><ChevronLeft className="size-3.5" /></button>
          <button type="button" aria-label="Next page" className={arrow} disabled={!canNext} onClick={onNext}><ChevronRight className="size-3.5" /></button>
        </div>
      </div>
    </div>
  );
}

function BillsTable({ bills, onRecordPayment, onViewInvoice, onViewStudentStatement }: { bills: ApiBill[]; onRecordPayment?: (bill: ApiBill) => void; onViewInvoice: (bill: ApiBill) => void; onViewStudentStatement?: (studentId: string) => void }) {
  if (!bills.length) return <EmptyState icon={FileText} title="No matching bills" description="Bills appear here after they are generated for an active class and term." />;
  return <div className="mt-4 overflow-x-auto"><DataTable rows={bills} columns={[{ id: "bill", header: "Bill", cell: (bill) => <><div className="font-semibold text-foreground">{bill.billNumber}</div><div className="text-xs text-muted-foreground">{bill.feeStructure?.name ?? "Fee bill"}</div></>, value: (bill) => bill.billNumber },
{ id: "student", header: "Student / class", cell: (bill) => <><button type="button" className="text-left font-medium text-primary hover:underline" onClick={() => onViewStudentStatement?.(bill.studentId)}>{studentName(bill.student)}</button><div className="text-xs text-muted-foreground">{bill.student?.admissionNumber} · {bill.class?.name ?? "Class not recorded"}</div></>, value: (bill) => studentName(bill.student) },
{ id: "due", header: "Due date", cell: (bill) => dateLabel(bill.dueDate), value: (bill) => bill.dueDate ?? "" },
{ id: "totalAmount", header: "Amount", cell: (bill) => currency(bill.totalAmount), value: (bill) => Number(bill.totalAmount), className: "text-right tabular-nums" },
{ id: "paidAmount", header: "Paid", cell: (bill) => currency(bill.paidAmount), value: (bill) => Number(bill.paidAmount), className: "text-right tabular-nums" },
{ id: "balanceAmount", header: "Balance", cell: (bill) => currency(bill.balanceAmount), value: (bill) => Number(bill.balanceAmount), className: "text-right tabular-nums" },
{ id: "status", header: "Status", cell: (bill) => <StatusBadge value={bill.status} />, value: (bill) => bill.status },
{ id: "actions", header: "Actions", cell: (bill) => <div className="flex flex-col items-end gap-1"><button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => onViewInvoice(bill)}>View invoice</button>{onRecordPayment && Number(bill.balanceAmount) > 0 && <button type="button" className="text-xs font-semibold text-foreground hover:underline" onClick={() => onRecordPayment(bill)}>Record payment</button>}</div>, sortable: false } ] satisfies DataTableColumn<(typeof bills)[number]>[]} getRowId={(bill) => bill.id} emptyTitle="No records" emptyDescription="No records match the current selection." exportTitle="Bills" searchable={false} embedded paginate={false} /></div>;
}

function PaymentsTable({ payments, onViewReceipt, onReverse, onViewStudentStatement }: { payments: ApiPayment[]; onViewReceipt: (payment: ApiPayment) => void; onReverse?: (payment: ApiPayment) => void; onViewStudentStatement?: (studentId: string) => void }) {
  if (!payments.length) return <EmptyState icon={Receipt} title="No payments recorded" description="When an accountant records a payment, the saved receipt will appear here." />;
  return <div className="mt-4 overflow-x-auto"><DataTable rows={payments} columns={[{ id: "number", header: "Receipt", cell: (payment) => payment.paymentNumber, value: (payment) => payment.paymentNumber },
{ id: "student", header: "Student", cell: (payment) => <><button type="button" className="text-left font-medium text-primary hover:underline" onClick={() => onViewStudentStatement?.(payment.studentId)}>{studentName(payment.student)}</button><div className="text-xs text-muted-foreground">{payment.student?.admissionNumber}</div></>, value: (payment) => studentName(payment.student) },
{ id: "date", header: "Date", cell: (payment) => dateLabel(payment.paymentDate), value: (payment) => payment.paymentDate },
{ id: "method", header: "Method / reference", cell: (payment) => <><div>{payment.paymentMethod.replaceAll("_", " ")}</div><div className="text-xs text-muted-foreground">{payment.referenceNumber || "No reference"}</div></>, value: (payment) => payment.paymentMethod },
{ id: "amount", header: "Amount", cell: (payment) => currency(payment.amount), value: (payment) => Number(payment.amount), className: "text-right tabular-nums" },
{ id: "status", header: "Status", cell: (payment) => <StatusBadge value={payment.status} />, value: (payment) => payment.status },
{ id: "actions", header: "Actions", cell: (payment) => <><button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => onViewReceipt(payment)}>View receipt</button>{onReverse && payment.status === "COMPLETED" && <button type="button" className="ml-3 text-xs font-semibold text-destructive hover:underline" onClick={() => onReverse(payment)}>Reverse</button>}</>, sortable: false } ] satisfies DataTableColumn<(typeof payments)[number]>[]} getRowId={(payment) => payment.id} emptyTitle="No records" emptyDescription="No records match the current selection." exportTitle="Receipts" searchable={false} embedded paginate={false} /></div>;
}

function ExpensesTable({ expenses }: { expenses: ApiExpense[] }) {
  if (!expenses.length) return <EmptyState icon={ArrowDownRight} title="No expenses recorded" description="Use Add expense to save an operating expense. No demonstration figures are shown." />;
  return <div className="mt-4 overflow-x-auto"><DataTable rows={expenses} columns={[{ id: "date", header: "Date / voucher", cell: (expense) => <><div>{dateLabel(expense.date)}</div><div className="text-xs text-muted-foreground">{expense.voucherNumber ?? expense.referenceNumber ?? "—"}</div></>, value: (expense) => expense.date },
{ id: "payee", header: "Payee / description", cell: (expense) => <><div className="font-medium">{expense.payee || "Payee not specified"}</div><div className="max-w-sm text-xs text-muted-foreground">{expense.description}</div></>, value: (expense) => [expense.payee,expense.description].filter(Boolean).join(" ") },
{ id: "category", header: "Category", cell: (expense) => (expense.customCategory?.name ?? expense.registryCategory?.name ?? expense.category ?? "OTHER").replaceAll("_", " "), value: (expense) => expense.customCategory?.name ?? expense.registryCategory?.name ?? expense.category ?? "OTHER" },
{ id: "method", header: "Method", cell: (expense) => expense.paymentMethod.replaceAll("_", " "), value: (expense) => expense.paymentMethod },
{ id: "amount", header: "Amount", cell: (expense) => currency(expense.amount), value: (expense) => Number(expense.amount), className: "text-right tabular-nums" } ] satisfies DataTableColumn<(typeof expenses)[number]>[]} getRowId={(expense) => expense.id} emptyTitle="No records" emptyDescription="No records match the current selection." exportTitle="Expenses" searchable={false} embedded /></div>;
}

function StatusBadge({ value }: { value: string }) {
  const normalized = value.replaceAll("_", " ").toUpperCase();
  const positive = ["PAID", "COMPLETED", "APPROVED", "DISBURSED", "IN STOCK"].includes(normalized);
  const negative = ["OVERDUE", "FAILED", "CANCELLED", "REJECTED", "LOW STOCK"].includes(normalized);
  return <span className={cn("inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold", positive ? "bg-success/10 text-success" : negative ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>{normalized}</span>;
}

function AttentionItem({ title, value, detail, to }: { title: string; value: string; detail: string; to: string }) {
  return <Link to="/$page" params={{ page: to }} className="flex w-full items-center justify-between gap-3 rounded-xl border border-border p-3 text-left transition hover:bg-muted/50"><span><span className="block text-sm font-medium text-foreground">{title}</span><span className="mt-1 block text-xs text-muted-foreground">{detail}</span></span><span className="text-lg font-bold tabular-nums text-foreground">{value}</span></Link>;
}

function Modal({ title, description, onClose, children, footer }: { title: string; description: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return <PortalModal isOpen onClose={onClose} title={title} description={description} maxWidth="2xl" footer={footer}>{children}</PortalModal>;
}

function ModalActions({ onCancel, busy, disabled, submitLabel }: { onCancel: () => void; busy: boolean; disabled?: boolean; submitLabel: string }) {
  return <div className="flex justify-end gap-2 border-t border-border pt-4"><button type="button" className={buttonSecondary} onClick={onCancel} disabled={busy}>Cancel</button><button type="submit" className={buttonPrimary} disabled={busy || disabled}>{busy && <LoaderCircle className="size-4 animate-spin" />}{submitLabel}</button></div>;
}

function EmptyState({ icon: Icon, title, description }: { icon: typeof Wallet; title: string; description: string }) {
  return <div className="flex min-h-52 flex-col items-center justify-center px-5 py-10 text-center"><span className="rounded-2xl bg-muted p-3"><Icon className="size-6 text-muted-foreground" /></span><h3 className="mt-4 font-semibold text-foreground">{title}</h3><p className="mt-2 max-w-lg text-sm leading-6 text-muted-foreground">{description}</p></div>;
}

function QueryError({ message }: { message: string }) {
  return <div role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{message}</div>;
}
