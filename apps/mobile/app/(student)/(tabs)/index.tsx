import { openPortalTool } from "@/lib/portal-tools";
import { router, type Href } from "expo-router";
import {
  BookOpen,
  CalendarDays,
  ClipboardList,
  Clock3,
  FileText,
  Megaphone,
  MessageSquare,
} from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { ProgressRing } from "@/components/Charts";
import { HeroCard } from "@/components/HeroCard";
import { ListRow } from "@/components/ListRow";
import { SectionHeader, StatusPill } from "@/components/ModulePrimitives";
import { QuickActions } from "@/components/QuickActions";
import { Screen } from "@/components/Screen";
import { SkeletonHero, SkeletonRow } from "@/components/Skeleton";
import { EmptyState, ErrorState } from "@/components/States";
import { Card } from "@/components/Surface";
import { entriesForToday, TodaySchedule } from "@/components/TodaySchedule";
import { Text } from "@/components/Typography";
import { useAnnouncementsQuery } from "@/features/announcements/queries";
import { formatDateTime } from "@/features/shared/format";
import {
  useMyAssignmentsQuery,
  useMyAttendanceQuery,
  useMyFeeStatusQuery,
  useMyStudentProfileQuery,
  useMyTimetableQuery,
} from "@/features/student/queries";
import { spacing, type, useTheme } from "@/theme/theme";

const go = (href: string) => () => router.push(href as Href);
const firstName = (name: string) => name.trim().split(/\s+/)[0] || "Student";
const feeHue = { FULLY_PAID: "emerald", UNKNOWN: "indigo" } as const;

export default function StudentHomeScreen() {
  const profile = useMyStudentProfileQuery();
  const fees = useMyFeeStatusQuery();
  const timetable = useMyTimetableQuery();
  const attendance = useMyAttendanceQuery();
  const assignments = useMyAssignmentsQuery();
  const announcements = useAnnouncementsQuery();
  const { colors } = useTheme();
  const queries = [
    profile,
    fees,
    timetable,
    attendance,
    assignments,
    announcements,
  ];
  const [now, setNow] = useState(() => Date.now());
  const refresh = () => {
    setNow(Date.now());
    void Promise.all(queries.map((q) => q.refetch()));
  };

  const open = (assignments.data?.assignments ?? []).filter(
    (a) =>
      a.submission?.status !== "GRADED" && a.submission?.status !== "SUBMITTED",
  );
  const overdue = open.filter((a) => a.dueAt && Date.parse(a.dueAt) < now);
  const notice = (announcements.data ?? [])
    .filter((n) => n.status === "PUBLISHED")
    .sort(
      (a, b) =>
        Number(b.isPinned) - Number(a.isPinned) ||
        b.createdAt.localeCompare(a.createdAt),
    )[0];
  const rate = attendance.data?.attendanceRate;

  return (
    <Screen
      title="Home"
      subtitle="Your school day at a glance"
      refreshing={queries.some((q) => q.isRefetching)}
      onRefresh={refresh}
    >
      <View style={{ gap: spacing.xl }}>
        {profile.isPending ? (
          <SkeletonHero />
        ) : profile.isError ? (
          <ErrorState
            title="Unable to load your profile"
            message="Check your connection and try again."
            actionLabel="Retry"
            onAction={refresh}
          />
        ) : profile.data ? (
          <>
            <HeroCard
              greeting={`Hello, ${firstName(profile.data.profile.firstName)}`}
              detail={
                [profile.data.class?.name, profile.data.house?.name]
                  .filter(Boolean)
                  .join(" · ") || "Your student dashboard"
              }
              stats={[
                {
                  label: "Attendance",
                  value:
                    typeof rate === "number" ? `${Math.round(rate)}%` : "—",
                },
                {
                  label: "To do",
                  value: assignments.data ? String(open.length) : "—",
                },
                {
                  label: "Classes today",
                  value: timetable.data
                    ? String(entriesForToday(timetable.data.entries).length)
                    : "—",
                },
              ]}
            />

            <QuickActions
              actions={[
                {
                  label: "Timetable",
                  hue: "violet",
                  icon: <CalendarDays size={22} color={colors.primary} />,
                  onPress: go("/(student)/my-timetable"),
                },
                {
                  label: "Work",
                  hue: "orange",
                  icon: <BookOpen size={22} color={colors.primary} />,
                  onPress: go("/(student)/my-learning"),
                },
                {
                  label: "Reports",
                  hue: "emerald",
                  icon: <FileText size={22} color={colors.primary} />,
                  onPress: go("/(student)/student-reports"),
                },
                {
                  label: "Messages",
                  hue: "sky",
                  icon: <MessageSquare size={22} color={colors.primary} />,
                  onPress: go("/(student)/student-messages"),
                },
              ]}
            />

            <TodaySchedule
              entries={timetable.data?.entries}
              loading={timetable.isPending}
              failed={timetable.isError && !timetable.data}
              onRetry={() => void timetable.refetch()}
              onOpen={go("/(student)/my-timetable")}
            />

            <View style={{ gap: spacing.sm }}>
              <SectionHeader
                title="Assignments"
                onPress={go("/(student)/my-learning")}
              />
              <Card>
                {assignments.isPending ? (
                  <SkeletonRow />
                ) : assignments.isError && !assignments.data ? (
                  <ErrorState
                    title="Assignments unavailable"
                    message="Your assignments could not be loaded."
                    actionLabel="Retry"
                    onAction={() => void assignments.refetch()}
                    hue="orange"
                  />
                ) : open.length ? (
                  <>
                    {open.slice(0, 2).map((a, i, list) => (
                      <ListRow
                        key={a.id}
                        title={a.title}
                        subtitle={`${a.subject.name}${a.dueAt ? ` · Due ${new Date(a.dueAt).toLocaleDateString()}` : ""}`}
                        leading={<Clock3 size={18} color={colors.primary} />}
                        hue={overdue.includes(a) ? "rose" : "orange"}
                        status={overdue.includes(a) ? "Overdue" : undefined}
                        divider={i < list.length - 1}
                        onPress={go(
                          `/(student)/assignment/${encodeURIComponent(a.id)}`,
                        )}
                      />
                    ))}
                    {open.length > 2 ? (
                      <Text
                        style={[
                          type.caption,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        +{open.length - 2} more to do
                      </Text>
                    ) : null}
                  </>
                ) : (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: spacing.md,
                    }}
                  >
                    <ClipboardList size={22} color={colors.mutedForeground} />
                    <Text
                      style={[type.body, { color: colors.mutedForeground }]}
                    >
                      No assignments need your attention.
                    </Text>
                  </View>
                )}
              </Card>
            </View>

            <View style={{ gap: spacing.sm }}>
              <SectionHeader
                title="This term"
                actionLabel="Details"
                onPress={go("/(student)/my-attendance")}
              />
              <Card>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.xl,
                  }}
                >
                  {attendance.isPending ? (
                    <View style={{ flex: 1 }}>
                      <SkeletonRow />
                    </View>
                  ) : attendance.isError ? (
                    <View style={{ flex: 1 }}>
                      <ErrorState
                        title="Attendance unavailable"
                        message="Your summary could not be loaded."
                        actionLabel="Retry"
                        onAction={() => void attendance.refetch()}
                        hue="emerald"
                      />
                    </View>
                  ) : typeof rate === "number" ? (
                    <ProgressRing
                      label="Attendance"
                      value={rate}
                      hue="emerald"
                    />
                  ) : (
                    <Text
                      style={[
                        type.caption,
                        { color: colors.mutedForeground, flex: 1 },
                      ]}
                    >
                      Attendance rate unavailable
                    </Text>
                  )}
                  <View style={{ flex: 1, gap: spacing.md }}>
                    {attendance.data ? (
                      <View style={{ gap: 2 }}>
                        <Text
                          style={[type.title, { color: colors.foreground }]}
                        >
                          {attendance.data.recordedDays}
                        </Text>
                        <Text
                          style={[
                            type.caption,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          days recorded
                        </Text>
                      </View>
                    ) : null}
                    {fees.isPending ? (
                      <SkeletonRow />
                    ) : fees.isError ? (
                      <ListRow
                        title="Fee status unavailable"
                        subtitle="Tap to retry"
                        onPress={() => void fees.refetch()}
                      />
                    ) : fees.data ? (
                      <View style={{ gap: spacing.xs }}>
                        <Text
                          style={[
                            type.caption,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Fee status
                        </Text>
                        <StatusPill
                          label={fees.data.label}
                          hue={
                            feeHue[fees.data.status as keyof typeof feeHue] ??
                            "amber"
                          }
                        />
                      </View>
                    ) : null}
                  </View>
                </View>
              </Card>
            </View>

            <View style={{ gap: spacing.sm }}>
              <SectionHeader
                title="Latest notice"
                onPress={() => openPortalTool("/announcements")}
              />
              <Card>
                {announcements.isPending ? (
                  <SkeletonRow />
                ) : announcements.isError && !announcements.data ? (
                  <ErrorState
                    title="Notices unavailable"
                    message="School announcements could not be loaded."
                    actionLabel="Retry"
                    onAction={() => void announcements.refetch()}
                    hue="amber"
                  />
                ) : notice ? (
                  <ListRow
                    title={notice.title}
                    subtitle={`${notice.category} · ${formatDateTime(notice.createdAt)}`}
                    leading={<Megaphone size={20} color={colors.primary} />}
                    hue="amber"
                    onPress={() =>
                      openPortalTool(`/announcements/${notice.id}`)
                    }
                  />
                ) : (
                  <Text style={[type.body, { color: colors.mutedForeground }]}>
                    No published notices yet.
                  </Text>
                )}
              </Card>
            </View>
          </>
        ) : (
          <EmptyState
            title="Student profile unavailable"
            message="Ask your school to link a student record to your account."
          />
        )}
      </View>
    </Screen>
  );
}
