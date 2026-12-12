import { DonutChart, type ChartValue } from "@/components/Charts";
import { Card } from "@/components/Surface";
import type { Hue } from "@/theme/palette";

const hues: Record<string, Hue> = {
  PRESENT: "emerald",
  LATE: "amber",
  ABSENT: "rose",
  EXCUSED: "sky",
};
const titleCase = (status: string) =>
  status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());

/** Attendance status counts as a donut with a keyed legend. */
export function AttendanceBreakdown({
  summary,
}: {
  summary: Readonly<Record<string, number>>;
}) {
  const data: ChartValue[] = Object.entries(summary).map(([status, count]) => ({
    label: titleCase(status),
    value: count,
    hue: hues[status] ?? "violet",
  }));
  return (
    <Card>
      <DonutChart label="Summary" data={data} />
    </Card>
  );
}
