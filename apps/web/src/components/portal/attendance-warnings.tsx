import { useQuery } from "@tanstack/react-query";
import { InlineError } from "@/components/ui/inline-error";
import { apiFetch } from "@/lib/api";

type Warning = { studentId: string; name: string; rate: number; days: number };

export function AttendanceWarnings() {
  const warnings = useQuery({ queryKey: ["dashboard", "attendance-warnings"], queryFn: () => apiFetch<Warning[]>("/dashboard/attendance-warnings") });
  if (warnings.isError) return <InlineError message="Could not check attendance warnings." />;
  if (!warnings.data?.length) return null;
  return (
    <section aria-label="Attendance warnings" className="mb-6 rounded-2xl border border-amber-500/50 bg-amber-500/10 p-4">
      <h2 className="font-semibold">Attendance below 80% this term</h2>
      <ul className="mt-2 divide-y divide-border text-sm">
        {warnings.data.map(item => (
          <li key={item.studentId} className="flex justify-between gap-3 py-2">
            <span>{item.name}</span><span className="tabular-nums">{item.rate}% of {item.days} days</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
