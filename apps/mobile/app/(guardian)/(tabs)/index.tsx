import { openPortalTool } from "@/lib/portal-tools";
import { router, type Href } from "expo-router";
import {
  CalendarDays,
  CircleDollarSign,
  FileText,
  Megaphone,
  UserCheck,
} from "lucide-react-native";
import { View } from "react-native";
import { ProgressRing } from "@/components/Charts";
import { HeroCard } from "@/components/HeroCard";
import { ListRow } from "@/components/ListRow";
import { SectionHeader } from "@/components/ModulePrimitives";
import { QuickActions } from "@/components/QuickActions";
import { Screen } from "@/components/Screen";
import { SkeletonHero, SkeletonRow } from "@/components/Skeleton";
import { EmptyState, ErrorState } from "@/components/States";
import { Card } from "@/components/Surface";
import { entriesForToday, TodaySchedule } from "@/components/TodaySchedule";
import { Text } from "@/components/Typography";
import { useAnnouncementsQuery } from "@/features/announcements/queries";
import { useGuardian } from "@/features/guardian/context";
import {
  useWardAttendanceQuery,
  useWardFeesQuery,
  useWardTimetableQuery,
} from "@/features/guardian/queries";
import { WardSwitcher } from "@/features/guardian/WardSwitcher";
import { formatDateTime } from "@/features/shared/format";
import { spacing, type, useTheme } from "@/theme/theme";

const go = (href: string) => () => router.push(href as Href);
const money = (value: string | undefined) => {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: "GHS",
      }).format(amount)
    : "—";
};
const childName = (
  ward: NonNullable<ReturnType<typeof useGuardian>["activeWard"]>,
) =>
  [ward.profile.firstName, ward.profile.otherNames, ward.profile.lastName]
    .filter(Boolean)
    .join(" ");

export default function GuardianHomeScreen() {
  const {
    activeWard,
    isPending: wardsPending,
    isError: wardsError,
    refetch,
  } = useGuardian();
  const attendance = useWardAttendanceQuery(activeWard?.id ?? "");
  const fees = useWardFeesQuery(activeWard?.id ?? "");
  const timetable = useWardTimetableQuery(activeWard?.id ?? "");
  const notices = useAnnouncementsQuery();
  const { colors } = useTheme();
  const queries = [attendance, fees, timetable, notices];
  const refresh = () =>
    void Promise.all([refetch(), ...queries.map((q) => q.refetch())]);

  const notice = (notices.data ?? [])
    .filter((n) => n.status === "PUBLISHED")
    .sort(
      (a, b) =>
        Number(b.isPinned) - Number(a.isPinned) ||
        b.createdAt.localeCompare(a.createdAt),
    )[0];

  return (
    <Screen
      title="Family"
      subtitle="Your child's school day at a glance"
      right={<WardSwitcher />}
      refreshing={queries.some((q) => q.isRefetching)}
      onRefresh={refresh}
    >
      <View style={{ gap: spacing.xl }}>
        {wardsPending ? (
          <SkeletonHero />
        ) : wardsError ? (
          <ErrorState
            title="Unable to load your children"
            message="Check your connection and try again."
            actionLabel="Retry"
            onAction={refetch}
          />
        ) : !activeWard ? (
          <EmptyState
            title="No linked children"
            message="Children linked to your guardian account will appear here."
            hue="violet"
          />
        ) : (
          <>
            <HeroCard
              greeting={childName(activeWard)}
              detail={activeWard.class?.name ?? "Class not assigned"}
              stats={[
                {
                  label: "Attendance",
                  value: attendance.data
                    ? `${Math.round(attendance.data.attendanceRate)}%`
                    : "—",
                },
                {
                  label: "Balance",
                  value: fees.data ? money(fees.data.closingBalance) : "—",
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
                  onPress: go("/(guardian)/timetable"),
                },
                {
                  label: "Attendance",
                  hue: "emerald",
                  icon: <UserCheck size={22} color={colors.primary} />,
                  onPress: go("/(guardian)/attendance-history"),
                },
                {
                  label: "Fees",
                  hue: "amber",
                  icon: <CircleDollarSign size={22} color={colors.primary} />,
                  onPress: go("/(guardian)/account-fees"),
                },
                {
                  label: "Reports",
                  hue: "sky",
                  icon: <FileText size={22} color={colors.primary} />,
                  onPress: go("/(guardian)/reports"),
                },
              ]}
            />

            <TodaySchedule
              entries={timetable.data?.entries}
              loading={timetable.isPending}
              failed={timetable.isError && !timetable.data}
              onRetry={() => void timetable.refetch()}
              onOpen={go("/(guardian)/timetable")}
            />

            <View style={{ gap: spacing.sm }}>
              <SectionHeader
                title="This term"
                actionLabel="History"
                onPress={go("/(guardian)/attendance-history")}
              />
              <Card>
                {attendance.isPending ? (
                  <SkeletonRow />
                ) : attendance.isError ? (
                  <ErrorState
                    title="Attendance unavailable"
                    message="Your child's attendance could not be loaded."
                    actionLabel="Retry"
                    onAction={() => void attendance.refetch()}
                    hue="emerald"
                  />
                ) : (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: spacing.xl,
                    }}
                  >
                    <ProgressRing
                      label="Attendance"
                      value={attendance.data.attendanceRate}
                      hue="emerald"
                    />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[type.title, { color: colors.foreground }]}>
                        {attendance.data.totalDays}
                      </Text>
                      <Text
                        style={[
                          type.caption,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        recorded{" "}
                        {attendance.data.totalDays === 1 ? "day" : "days"}
                      </Text>
                    </View>
                  </View>
                )}
              </Card>
            </View>

            <View style={{ gap: spacing.sm }}>
              <SectionHeader
                title="Fees"
                actionLabel="Statement"
                onPress={go("/(guardian)/account-fees")}
              />
              <Card>
                {fees.isPending ? (
                  <SkeletonRow />
                ) : fees.isError ? (
                  <ErrorState
                    title="Fee balance unavailable"
                    message="The fee statement could not be loaded."
                    actionLabel="Retry"
                    onAction={() => void fees.refetch()}
                    hue="emerald"
                  />
                ) : (
                  <ListRow
                    title="Fee balance"
                    subtitle="View-only statement"
                    leading={
                      <CircleDollarSign size={20} color={colors.primary} />
                    }
                    hue="amber"
                    trailing={
                      <Text
                        style={[type.headline, { color: colors.foreground }]}
                      >
                        {money(fees.data.closingBalance)}
                      </Text>
                    }
                    onPress={go("/(guardian)/account-fees")}
                  />
                )}
              </Card>
            </View>

            <View style={{ gap: spacing.sm }}>
              <SectionHeader
                title="Latest notice"
                onPress={go("/(guardian)/notices")}
              />
              <Card>
                {notices.isPending ? (
                  <SkeletonRow />
                ) : notices.isError && !notices.data ? (
                  <ErrorState
                    title="Notices unavailable"
                    message="School announcements could not be loaded."
                    actionLabel="Retry"
                    onAction={() => void notices.refetch()}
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
        )}
      </View>
    </Screen>
  );
}
