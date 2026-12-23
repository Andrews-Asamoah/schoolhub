-- Read-only finance checks. Run: psql "$DATABASE_URL" -f scripts/reconcile-finance.sql
-- Sections 1 to 3 should return no rows. Compare the two figures in section 4.
BEGIN TRANSACTION READ ONLY;

\echo '1. Completed receipts whose ledger entries do not equal the receipt'
SELECT p."schoolId", p."paymentNumber", p."amount", COALESCE(SUM(t."amount"), 0) AS ledger
FROM "payments" p
LEFT JOIN "transactions" t ON t."referenceType" = 'PAYMENT' AND t."referenceId" = p."id" AND t."schoolId" = p."schoolId"
WHERE p."status" = 'COMPLETED'
GROUP BY p."id" HAVING COALESCE(SUM(t."amount"), 0) <> p."amount";

\echo '2. Expenses that disagree with the ledger (voided ones should net to zero)'
SELECT e."schoolId", e."voucherNumber", e."amount", e."voidedAt",
  COALESCE(SUM(CASE t."referenceType" WHEN 'EXPENSE' THEN t."amount" ELSE -t."amount" END), 0) AS ledger
FROM "expenses" e
LEFT JOIN "transactions" t ON t."referenceType" IN ('EXPENSE', 'EXPENSE_VOID') AND t."referenceId" = e."id" AND t."schoolId" = e."schoolId"
GROUP BY e."id"
HAVING COALESCE(SUM(CASE t."referenceType" WHEN 'EXPENSE' THEN t."amount" ELSE -t."amount" END), 0)
  <> CASE WHEN e."voidedAt" IS NULL THEN e."amount" ELSE 0 END;

\echo '3. Receipts itemised for more than was paid'
SELECT p."schoolId", p."paymentNumber", p."amount", SUM(pi."amount") AS itemised
FROM "payments" p JOIN "payment_items" pi ON pi."paymentId" = p."id"
GROUP BY p."id" HAVING SUM(pi."amount") > p."amount";

\echo '4. Payroll: paid payslips (gross + employer SSNIT) against ledger expense postings'
SELECT s."schoolId",
  (SELECT COALESCE(SUM(ps."grossSalary" + ps."ssnitEmployer"), 0) FROM "payslips" ps
     JOIN "payroll_records" r ON r."id" = ps."payrollRecordId"
     WHERE r."schoolId" = s."schoolId" AND ps."paymentStatus" = 'COMPLETED') AS payslips,
  (SELECT COALESCE(SUM(t."amount"), 0) FROM "transactions" t
     JOIN "chart_accounts" a ON a."id" = t."debitAccountId" AND a."accountType" = 'EXPENSE'
     WHERE t."schoolId" = s."schoolId" AND t."referenceType" = 'PAYROLL') AS ledger
FROM (SELECT DISTINCT "schoolId" FROM "payroll_records") s;

ROLLBACK;
