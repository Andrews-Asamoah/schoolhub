import { CalendarX2 } from "lucide-react-native";
import { View } from "react-native";
import { modulePalette, type Hue } from "@/theme/palette";
import { fonts, radius, spacing, type, useTheme } from "@/theme/theme";
import { ErrorState } from "./States";
import { SectionHeader, StatusPill } from "./ModulePrimitives";
import { SkeletonRow } from "./Skeleton";
import { Card } from "./Surface";
import { Text } from "./Typography";

export type ScheduleEntry = {
  id: string;
  label: string;
  startTime: string;
  endTime: string;
  dayOfWeek: string;
  subject?: { name: string } | null;
  classroom?: { name: string } | null;
};

const DAYS = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

/** Today's lessons in start order. */
export function entriesForToday(
  entries: readonly ScheduleEntry[] | undefined,
  now = new Date(),
) {
  const today = DAYS[now.getDay()];
  return (entries ?? [])
    .filter((e) => e.dayOfWeek.toUpperCase() === today)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

export type LessonState = "done" | "now" | "next" | "later";

/** Where each lesson sits relative to `now`; exactly one is "next". */
export function lessonStates(
  entries: readonly Pick<ScheduleEntry, "startTime" | "endTime">[],
  now = new Date(),
): LessonState[] {
  const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  let nextSeen = false;
  return entries.map((e) => {
    if (e.endTime <= clock) return "done";
    if (e.startTime <= clock) return "now";
    if (!nextSeen) {
      nextSeen = true;
      return "next";
    }
    return "later";
  });
}

const stateStyle: Record<LessonState, { hue: Hue; label: string | null }> = {
  done: { hue: "indigo", label: null },
  now: { hue: "emerald", label: "Now" },
  next: { hue: "indigo", label: "Next" },
  later: { hue: "indigo", label: null },
};

export function TodaySchedule({
  title = "Today",
  entries,
  loading,
  failed,
  onRetry,
  onOpen,
  max = 4,
}: {
  title?: string;
  entries: readonly ScheduleEntry[] | undefined;
  loading?: boolean;
  failed?: boolean;
  onRetry?: () => void;
  onOpen?: () => void;
  max?: number;
}) {
  const { colors, scheme } = useTheme();
  const today = entriesForToday(entries);
  const states = lessonStates(today);
  const shown = today.slice(0, max);
  return (
    <View style={{ gap: spacing.sm }}>
      <SectionHeader
        title={title === "Today" ? "Today's timetable" : title}
        actionLabel="Full week"
        onPress={onOpen}
      />
      <Card padding={spacing.lg}>
        {loading ? (
          <SkeletonRow />
        ) : failed ? (
          <ErrorState
            title="Timetable unavailable"
            message="The timetable could not be loaded."
            actionLabel="Retry"
            onAction={onRetry}
            hue="violet"
          />
        ) : shown.length === 0 ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: spacing.md,
            }}
          >
            <CalendarX2 size={22} color={colors.mutedForeground} />
            <Text style={[type.body, { color: colors.mutedForeground }]}>
              No classes are scheduled for today.
            </Text>
          </View>
        ) : (
          shown.map((entry, i) => {
            const state = states[i]!;
            const s = stateStyle[state];
            const p = modulePalette(s.hue, scheme);
            const active = state === "now";
            const dim = state === "done";
            return (
              <View
                key={entry.id}
                accessible
                accessibilityLabel={`${entry.subject?.name ?? entry.label}, ${entry.startTime} to ${entry.endTime}${s.label ? `, ${s.label}` : ""}`}
                style={{ flexDirection: "row", gap: spacing.md }}
              >
                <View style={{ width: 48 }}>
                  <Text
                    style={[
                      type.caption,
                      {
                        color: dim ? colors.mutedForeground : colors.foreground,
                        fontFamily: fonts.bold,
                        fontVariant: ["tabular-nums"],
                      },
                    ]}
                  >
                    {entry.startTime}
                  </Text>
                  <Text
                    style={[
                      type.caption,
                      {
                        color: colors.mutedForeground,
                        fontVariant: ["tabular-nums"],
                      },
                    ]}
                  >
                    {entry.endTime}
                  </Text>
                </View>
                <View style={{ alignItems: "center", width: 12 }}>
                  <View
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: 6,
                      marginTop: 4,
                      backgroundColor: dim ? colors.border : p.solid,
                    }}
                  />
                  {i < shown.length - 1 ? (
                    <View
                      style={{
                        width: 2,
                        flex: 1,
                        marginVertical: 4,
                        borderRadius: 1,
                        backgroundColor: colors.border,
                      }}
                    />
                  ) : null}
                </View>
                <View
                  style={{
                    flex: 1,
                    marginBottom: i < shown.length - 1 ? spacing.md : 0,
                    padding: spacing.md,
                    gap: 2,
                    borderRadius: radius.md,
                    backgroundColor: active ? p.tint : colors.muted,
                    opacity: dim ? 0.6 : 1,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: spacing.sm,
                    }}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        type.bodyStrong,
                        {
                          flexShrink: 1,
                          color: colors.foreground,
                          fontFamily: fonts.bold,
                        },
                      ]}
                    >
                      {entry.subject?.name ?? entry.label}
                    </Text>
                    {s.label ? (
                      <StatusPill label={s.label} hue={s.hue} solid={active} />
                    ) : null}
                  </View>
                  {entry.classroom?.name ? (
                    <Text
                      style={[type.caption, { color: colors.mutedForeground }]}
                    >
                      {entry.classroom.name}
                    </Text>
                  ) : null}
                </View>
              </View>
            );
          })
        )}
        {!loading && !failed && today.length > shown.length ? (
          <Text
            style={[
              type.caption,
              { color: colors.mutedForeground, marginTop: spacing.sm },
            ]}
          >
            +{today.length - shown.length} more today
          </Text>
        ) : null}
      </Card>
    </View>
  );
}
