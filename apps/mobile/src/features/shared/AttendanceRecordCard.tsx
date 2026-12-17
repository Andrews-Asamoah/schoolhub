import { StyleSheet, View } from "react-native";
import { Surface } from "@/components/Surface";
import { Text } from "@/components/Typography";
import { modulePalette, type Hue } from "@/theme/palette";
import { radius, spacing, type, useTheme } from "@/theme/theme";

const tiles: { status: string; label: string; hue?: Hue }[] = [
  { status: "PRESENT", label: "Present", hue: "emerald" },
  { status: "LATE", label: "Late", hue: "amber" },
  { status: "ABSENT", label: "Absent", hue: "rose" },
  { status: "EXCUSED", label: "Excused" },
  { status: "SICK", label: "Sick" },
  { status: "PERMISSION", label: "Permission" },
];

/** Attendance summary in the same card language as the student record. */
export function AttendanceRecordCard({
  recordedDays,
  attendanceRate,
  summary,
}: {
  recordedDays: number;
  attendanceRate?: number | null;
  summary: Readonly<Record<string, number>>;
}) {
  const { colors, scheme } = useTheme();
  const rate = attendanceRate ?? null;
  const bar = modulePalette(
    rate === null || rate >= 90 ? "emerald" : rate >= 75 ? "amber" : "rose",
    scheme,
  );
  return (
    <Surface style={styles.card} padding={spacing.xl}>
      <View style={styles.head}>
        <View style={styles.title}>
          <Text
            accessibilityRole="header"
            style={[type.headline, { color: colors.foreground }]}
          >
            Attendance
          </Text>
          <Text style={[type.caption, { color: colors.mutedForeground }]}>
            {recordedDays} recorded day{recordedDays === 1 ? "" : "s"}
          </Text>
        </View>
        <Text style={[type.largeTitle, styles.figure, { color: bar.ink }]}>
          {rate === null ? "–" : `${rate}%`}
        </Text>
      </View>
      {rate === null ? null : (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel="Attendance rate"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(rate) }}
          style={[styles.track, { backgroundColor: colors.muted }]}
        >
          <View
            style={[
              styles.fill,
              { width: `${Math.min(rate, 100)}%`, backgroundColor: bar.solid },
            ]}
          />
        </View>
      )}
      <View style={styles.tiles}>
        {tiles
          .filter((tile, index) => index < 3 || summary[tile.status])
          .map(({ status, label, hue }) => (
            <Surface key={status} style={styles.tile} padding={spacing.md}>
              <Text style={[type.caption, { color: colors.mutedForeground }]}>
                {label}
              </Text>
              <Text
                style={[
                  type.title,
                  styles.figure,
                  {
                    color: hue
                      ? modulePalette(hue, scheme).ink
                      : colors.foreground,
                  },
                ]}
              >
                {summary[status] ?? 0}
              </Text>
            </Surface>
          ))}
      </View>
    </Surface>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.lg },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  title: { flex: 1 },
  figure: { fontVariant: ["tabular-nums"] },
  track: { height: 8, borderRadius: radius.pill, overflow: "hidden" },
  fill: { height: "100%" },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  tile: { flexBasis: 88, flexGrow: 1, gap: spacing.xs },
});
