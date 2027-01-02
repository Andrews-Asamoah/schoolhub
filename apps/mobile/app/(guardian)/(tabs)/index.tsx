import { usePullRefresh } from "@/lib/use-pull-refresh";
import { openPortalTool } from "@/lib/portal-tools";
import { router, type Href } from "expo-router";
import {
  CalendarCheck,
  CircleDollarSign,
  FileText,
  Megaphone,
  MessageSquare,
} from "lucide-react-native";
import { View } from "react-native";
import { HeroCard } from "@/components/HeroCard";
import { QuickActions } from "@/components/QuickActions";
import { ListRow } from "@/components/ListRow";
import { SectionHeader } from "@/components/ModulePrimitives";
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
  const pull = usePullRefresh(() =>
    Promise.all([refetch(), ...queries.map((q) => q.refetch())]),
  );

  const notice = (notices.data ?? [])
    .filter((n) => n.status === "PUBLISHED")
    .sort(
      (a, b) =>
        Number(b.isPinned) - Number(a.isPinned) ||
        b.createdAt.localeCompare(a.createdAt),
    )[0];

  const ageing = fees.data?.ageing;
  const overdue = ageing
    ? [
        ageing.days0To30,
        ageing.days31To60,
        ageing.days61To90,
        ageing.days90Plus,
      ].reduce((sum, value) => sum + (Number(value) || 0), 0)
    : 0;

  return (
    <Screen
      title="Family"
      subtitle="Your child's school day at a glance"
      right={<WardSwitcher />}
      {...pull}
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
                  label: "Fees",
                  hue: "emerald",
                  icon: <CircleDollarSign size={22} color={colors.primary} />,
                  onPress: go("/(guardian)/account-fees"),
                },
                {
                  label: "Attendance",
                  hue: "sky",
                  icon: <CalendarCheck size={22} color={colors.primary} />,
                  onPress: go("/(guardian)/attendance-history"),
                },
                {
                  label: "Reports",
                  hue: "violet",
                  icon: <FileText size={22} color={colors.primary} />,
                  onPress: go("/(guardian)/reports"),
                },
                {
                  label: "Messages",
                  hue: "amber",
                  icon: <MessageSquare size={22} color={colors.primary} />,
                  onPress: go("/(guardian)/guardian-messages"),
                },
              ]}
            />

            {overdue > 0 ? (
              <Card>
                <ListRow
                  title="Fees overdue"
                  subtitle="Open the statement for details"
                  leading={
                    <CircleDollarSign size={20} color={colors.primary} />
                  }
                  trailing={
                    <Text
                      style={[type.headline, { color: colors.destructive }]}
                    >
                      {money(String(overdue))}
                    </Text>
                  }
                  onPress={go("/(guardian)/account-fees")}
                />
              </Card>
            ) : null}
            {attendance.isError && !attendance.data ? (
              <ErrorState
                title="Attendance unavailable"
                message="Your child's attendance could not be loaded."
                actionLabel="Retry"
                onAction={() => void attendance.refetch()}
                hue="emerald"
              />
            ) : null}
            {fees.isError && !fees.data ? (
              <ErrorState
                title="Fee balance unavailable"
                message="The fee statement could not be loaded."
                actionLabel="Retry"
                onAction={() => void fees.refetch()}
                hue="emerald"
              />
            ) : null}

            <TodaySchedule
              entries={timetable.data?.entries}
              loading={timetable.isPending}
              failed={timetable.isError && !timetable.data}
              onRetry={() => void timetable.refetch()}
              onOpen={go("/(guardian)/timetable")}
            />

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
