/** Page ID and verb-first label. The component still checks the role may open each page. */
export const quickActions: Record<string, readonly (readonly [string, string])[]> = {
  owner: [["admissions", "Review admissions"], ["finance-approvals", "Finance approval rules"], ["students", "Find a student"], ["announcements", "Post announcement"]],
  admin: [["students", "Find a student"], ["admissions", "Review admissions"], ["attendance", "Check attendance"], ["announcements", "Post announcement"]],
  headteacher: [["report-approvals", "Approve reports"], ["assessment-tracking", "Track marks"], ["attendance", "Check attendance"], ["announcements", "Post announcement"]],
  teacher: [["attendance", "Take attendance"], ["assessments", "Enter marks"], ["assignments", "Set an assignment"], ["messages", "Send a message"]],
  accountant: [["payments", "Record a payment"], ["outstanding", "Chase unpaid fees"], ["expenses", "Add an expense"], ["payroll", "Run payroll"]],
};
