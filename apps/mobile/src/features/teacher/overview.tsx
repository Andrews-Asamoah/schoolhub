import { formatDate, todayIso } from "@/lib/dates";
import {
  router,
  type Href,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import {
  CalendarDays,
  ClipboardCheck,
  PenLine,
  Table2,
  ListChecks,
  UsersRound,
} from "lucide-react-native";
import { View } from "react-native";
import { useCallback, useState } from "react";
import {
  getTeaching,
  getManagedAssignments,
  getTeacherTimetable,
  getRegisterGaps,
  getRoster,
  getTeacherStudent,
  getTeacherStudentRecords,
  getTeacherStudentAttendance,
  getTeacherStudentReport,
} from "@/api/teacher";
import { useTeacherQuery } from "./queries";
import { TeacherPage, QueryState, Panel, Copy, LinkButton } from "./ui";
import { ListRow } from "@/components/ListRow";
import { formatCalendarDate } from "@/components/CalendarDateField";
import { Button } from "@/components/Button";
import { SearchBar } from "@/components/Fields";
import { StudentProfileCard } from "@/features/shared/StudentProfileCard";
import { AttendanceRecordCard } from "@/features/shared/AttendanceRecordCard";
import { FlashList } from "@shopify/flash-list";
import { Avatar } from "@/components/Avatar";
import { Card } from "@/components/Surface";
import { StatusPill } from "@/components/ModulePrimitives";
import { formatDateTime } from "@/features/shared/format";
import { radius, spacing, useTheme } from "@/theme/theme";
import { HeroCard } from "@/components/HeroCard";
import { QuickActions } from "@/components/QuickActions";
export { default as TeacherTimetable } from "./TimetableBrowser";
const go = (path: string, params?: Record<string, string>) =>
  router.push({ pathname: path, params } as Href);
export function TeacherHome() {
  const teaching = useTeacherQuery(["overview"], (signal) =>
    getTeaching({ signal }),
  );
  const timetable = useTeacherQuery(["timetable"], (signal) =>
    getTeacherTimetable({ signal }),
  );
  const assignments = useTeacherQuery(["assignments"], (signal) =>
    getManagedAssignments({ signal }),
  );
  const { colors } = useTheme();
  const classes = teaching.data?.classes ?? [];
  const homeroom = classes.find((c) => c.isClassTeacher);
  const openAssignments = assignments.data?.assignments ?? [];
  const toGrade = openAssignments.reduce(
    (total, assignment) =>
      total +
      assignment.submissions.filter((item) => item.status === "SUBMITTED")
        .length,
    0,
  );
  const [now, setNow] = useState(() => Date.now());
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      const clock = setInterval(() => setNow(Date.now()), 60_000);
      return () => clearInterval(clock);
    }, []),
  );
  const nextDeadlines = openAssignments
    .filter((item) => item.dueAt && Date.parse(item.dueAt) >= now)
    .sort((a, b) => a.dueAt!.localeCompare(b.dueAt!))
    .slice(0, 3);
  const today = [
    "SUNDAY",
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
  ][new Date(now).getDay()];
  const lessons =
    timetable.data?.entries
      .filter((e) => e.dayOfWeek === today)
      .sort((a, b) => a.startTime.localeCompare(b.startTime)) ?? [];
  const clock = new Date(now).toTimeString().slice(0, 5);
  const upcoming = lessons.filter((lesson) => lesson.endTime > clock);
  return (
    <TeacherPage
      title="Today"
      query={{
        isRefetching:
          teaching.isRefetching ||
          timetable.isRefetching ||
          assignments.isRefetching,
        refetch: () =>
          Promise.all([
            teaching.refetch(),
            timetable.refetch(),
            assignments.refetch(),
          ]),
      }}
    >
      <QueryState
        query={teaching}
        empty={!!teaching.data && !teaching.data.classes.length}
      >
        <HeroCard
          greeting={teaching.data?.teacher?.name ?? "Your teaching day"}
          detail={teaching.data?.term?.name ?? "Current term"}
          stats={[
            { label: "Lessons today", value: String(lessons.length) },
            {
              label: "To grade",
              value: assignments.data ? String(toGrade) : "—",
            },
            { label: "Classes", value: String(classes.length) },
          ]}
        />
      </QueryState>
      <QuickActions
        actions={[
          {
            label: "Register",
            hue: "emerald",
            icon: <ClipboardCheck size={22} color={colors.primary} />,
            onPress: () =>
              homeroom
                ? go("/(teacher)/teacher-register", { classId: homeroom.id })
                : go("/(teacher)/(tabs)/teacher-classes"),
          },
          {
            label: "Marks",
            hue: "sky",
            icon: <PenLine size={22} color={colors.primary} />,
            onPress: () => go("/(teacher)/(tabs)/teacher-assess"),
          },
          {
            label: "Homework",
            hue: "amber",
            icon: <ListChecks size={22} color={colors.primary} />,
            onPress: () => go("/(teacher)/(tabs)/teacher-assignments"),
          },
          {
            label: "Timetable",
            hue: "violet",
            icon: <Table2 size={22} color={colors.primary} />,
            onPress: () => go("/(teacher)/teacher-timetable"),
          },
        ]}
      />
      {teaching.data?.classes
        .filter((c) => c.isClassTeacher)
        .map((c) => (
          <ClassGaps key={c.id} id={c.id} name={c.name} />
        ))}
      <Panel title="Today's timetable">
        <QueryState query={timetable} empty={!lessons.length}>
          {upcoming.length ? null : <Copy>No more lessons today.</Copy>}
          {upcoming.map((e, index) => (
            <ListRow
              key={e.id}
              title={e.subject?.name ?? e.label ?? e.type}
              leading={<CalendarDays size={18} color={colors.primary} />}
              hue="violet"
              subtitle={[
                `${e.startTime}–${e.endTime}`,
                e.class?.name,
                e.classroom?.name,
                index === 0 ? (e.startTime <= clock ? "Now" : "Next") : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          ))}
        </QueryState>
        <LinkButton
          label="Weekly timetable"
          href={"/(teacher)/teacher-timetable" as Href}
        />
      </Panel>
      <Panel title="Assignment activity">
        <QueryState query={assignments} empty={!openAssignments.length}>
          <View
            style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}
          >
            <StatusPill
              label={`${openAssignments.length} assignments`}
              hue="sky"
            />
            <StatusPill label={`${toGrade} awaiting grades`} hue="amber" />
          </View>
          {nextDeadlines.map((item) => (
            <ListRow
              key={item.id}
              title={item.title}
              subtitle={`${item.class.name} · ${formatDateTime(item.dueAt!)}`}
              hue="amber"
              leading={<ListChecks size={18} color={colors.primary} />}
              onPress={() =>
                go("/(teacher)/teacher-assignment", { id: item.id })
              }
            />
          ))}
        </QueryState>
        <LinkButton
          label="View assignments"
          href="/(teacher)/(tabs)/teacher-assignments"
        />
      </Panel>
    </TeacherPage>
  );
}
function ClassGaps({ id, name }: { id: string; name: string }) {
  const gaps = useTeacherQuery(["gaps", id], (signal) =>
    getRegisterGaps({ signal, params: { classId: id } }),
  );
  return (
    <Panel title={`${name} register`}>
      <QueryState query={gaps}>
        <Copy>
          {gaps.data?.days.some((d) => d.date === todayIso())
            ? "Today’s register is not finished."
            : "Today’s register is up to date."}
        </Copy>
        {gaps.data?.days.some((d) => d.date === todayIso()) ? (
          <Button
            label="Take today’s register"
            onPress={() =>
              go("/(teacher)/teacher-register", {
                classId: id,
                date: todayIso(),
              })
            }
          />
        ) : null}
        <Copy>
          {gaps.data?.missingMarks ?? 0} missing marks across{" "}
          {gaps.data?.incompleteDays ?? 0} days
        </Copy>
        {gaps.data?.days
          .slice(-3)
          .reverse()
          .map((d) => (
            <ListRow
              key={d.date}
              title={formatDate(d.date)}
              subtitle={`${d.missing} unmarked${d.historical ? " · historical diagnostic" : ""}`}
              onPress={() =>
                go("/(teacher)/teacher-register", { classId: id, date: d.date })
              }
            />
          ))}
        <LinkButton
          label={`Open ${name} register`}
          href={
            {
              pathname: "/(teacher)/teacher-register",
              params: { classId: id },
            } as Href
          }
        />
      </QueryState>
    </Panel>
  );
}
export function TeacherClasses() {
  const teaching = useTeacherQuery(["overview"], (signal) =>
    getTeaching({ signal }),
  );
  const { colors } = useTheme();
  // Homeroom first: it is the class that needs a register every day.
  const classes = [...(teaching.data?.classes ?? [])].sort(
    (x, y) => Number(y.isClassTeacher) - Number(x.isClassTeacher),
  );
  return (
    <TeacherPage title="Classes" query={teaching}>
      <QueryState query={teaching} empty={!classes.length}>
        {classes.map((c) => (
          <Card key={c.id}>
            <View style={{ gap: spacing.sm }}>
              <ListRow
                title={c.name}
                subtitle={`${c.studentCount} pupils${c.isClassTeacher ? " · Class teacher" : ""}`}
                leading={<UsersRound size={20} color={colors.primary} />}
                chevron
                onPress={() =>
                  go("/(teacher)/teacher-roster", { classId: c.id })
                }
              />
              {c.isClassTeacher ? (
                <Button
                  label="Mark register"
                  icon={
                    <ClipboardCheck
                      size={18}
                      color={colors.primaryForeground}
                    />
                  }
                  onPress={() =>
                    go("/(teacher)/teacher-register", { classId: c.id })
                  }
                />
              ) : null}
            </View>
          </Card>
        ))}
      </QueryState>
    </TeacherPage>
  );
}
export function TeacherRoster() {
  const { classId = "" } = useLocalSearchParams<{ classId: string }>();
  const teaching = useTeacherQuery(["overview"], (signal) =>
    getTeaching({ signal }),
  );
  const q = useTeacherQuery(
    ["roster", classId],
    (signal) => getRoster({ signal, params: { id: classId } }),
    !!classId,
  );
  const { colors } = useTheme();
  const klass = teaching.data?.classes.find((c) => c.id === classId);
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const rows = [...(q.data ?? [])]
    .map((s) => ({
      ...s,
      name: `${s.profile.firstName} ${s.profile.lastName}`,
    }))
    .sort((x, y) => x.name.localeCompare(y.name))
    .filter((s) =>
      `${s.name} ${s.admissionNumber ?? ""}`.toLowerCase().includes(term),
    );
  return (
    <TeacherPage
      title={klass?.name ?? "Class roster"}
      subtitle={q.data ? `${q.data.length} pupils` : undefined}
      query={q}
      back
      scroll={false}
    >
      <SearchBar
        label="Search by name or admission number"
        value={search}
        onChange={setSearch}
      />
      <QueryState query={q} empty={!q.data?.length}>
        <FlashList
          data={rows}
          keyExtractor={(s) => s.id}
          keyboardShouldPersistTaps="handled"
          refreshing={q.isRefetching}
          onRefresh={() => void q.refetch()}
          ListEmptyComponent={<Copy>No pupils match this search.</Copy>}
          renderItem={({ item, index }) => (
            <View
              style={{
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderWidth: 1,
                borderTopWidth: index === 0 ? 1 : 0,
                borderTopLeftRadius: index === 0 ? radius.md : 0,
                borderTopRightRadius: index === 0 ? radius.md : 0,
                borderBottomLeftRadius:
                  index === rows.length - 1 ? radius.md : 0,
                borderBottomRightRadius:
                  index === rows.length - 1 ? radius.md : 0,
                paddingHorizontal: spacing.lg,
              }}
            >
              <ListRow
                title={item.name}
                subtitle={item.admissionNumber ?? undefined}
                leading={<Avatar name={item.name} size={40} />}
                chevron
                onPress={() =>
                  go("/(teacher)/teacher-pupil", { studentId: item.id })
                }
              />
            </View>
          )}
        />
      </QueryState>
    </TeacherPage>
  );
}
export function TeacherPupil() {
  const { studentId = "" } = useLocalSearchParams<{ studentId: string }>();
  const teaching = useTeacherQuery(["overview"], (signal) =>
    getTeaching({ signal }),
  );
  const termId = teaching.data?.term?.id;
  const [showDetails, setShowDetails] = useState(false);
  const p = useTeacherQuery(
    ["pupil", studentId],
    (signal) => getTeacherStudent({ signal, params: { id: studentId } }),
    !!studentId,
  );
  const a = useTeacherQuery(
    ["pupil-attendance", studentId],
    (signal) => getTeacherStudentAttendance({ signal, params: { studentId } }),
    !!studentId,
  );
  const report = useTeacherQuery(
    ["pupil-report", studentId, termId],
    (signal) =>
      getTeacherStudentReport({
        signal,
        params: { studentId },
        query: { termId },
      }),
    !!studentId && !!termId,
  );
  return (
    <TeacherPage
      title="Student profile"
      query={{
        isRefetching: p.isRefetching || a.isRefetching || report.isRefetching,
        refetch: () =>
          Promise.all([
            p.refetch(),
            a.refetch(),
            ...(termId ? [report.refetch()] : []),
          ]),
      }}
      back
    >
      <QueryState query={p}>
        {p.data ? (
          <>
            <StudentProfileCard student={p.data} />
            <Button
              label={showDetails ? "Hide pupil records" : "Show pupil records"}
              variant="secondary"
              onPress={() => setShowDetails((open) => !open)}
            />
            {showDetails ? (
              <PupilRecords key={p.data.id} studentId={p.data.id} />
            ) : null}
          </>
        ) : null}
      </QueryState>
      <QueryState query={a}>
        {a.data ? <AttendanceRecordCard {...a.data} /> : null}
      </QueryState>
      <Panel title="Current assessment results">
        <QueryState query={teaching} empty={!termId}>
          {termId ? (
            <QueryState query={report} empty={!report.data?.scores.length}>
              {report.data?.scores.map((s) => (
                <ListRow
                  key={s.id}
                  title={s.subject.name}
                  subtitle={
                    s.percentage == null ? "Incomplete" : `${s.percentage}%`
                  }
                />
              ))}
            </QueryState>
          ) : null}
        </QueryState>
      </Panel>
    </TeacherPage>
  );
}

function PupilRecords({ studentId }: { studentId: string }) {
  const records = useTeacherQuery(["pupil-records", studentId], (signal) =>
    getTeacherStudentRecords({ signal, params: { id: studentId } }),
  );
  return (
    <QueryState query={records}>
      {records.data ? <PupilRecordSections student={records.data} /> : null}
    </QueryState>
  );
}

function PupilRecordSections({
  student,
}: {
  student: Awaited<ReturnType<typeof getTeacherStudentRecords>>;
}) {
  const { profile, health, guardians } = student;
  const date = (value?: string | null) =>
    value ? formatCalendarDate(value.slice(0, 10)) : undefined;
  const rows = [
    ["Date of birth", date(profile.dateOfBirth)],
    ["Gender", profile.gender],
    ["Nationality", profile.nationality],
    [
      "Address",
      [profile.residentialAddress, profile.city, profile.region]
        .filter(Boolean)
        .join(", "),
    ],
    ["Previous school", student.previousSchool],
    ["Admitted", date(student.admissionDate)],
    [
      "Emergency contact",
      [
        profile.emergencyContactName,
        profile.emergencyRelationship,
        profile.emergencyContactPhone,
      ]
        .filter(Boolean)
        .join(" · "),
    ],
  ];
  return (
    <>
      <Panel title="Personal details">
        {rows.map(([label, value]) => (
          <ListRow
            key={label}
            title={label!}
            subtitle={value || "Not recorded"}
          />
        ))}
      </Panel>
      <Panel title="Sign-in details">
        <ListRow
          title="Username"
          subtitle={
            student.username ?? student.admissionNumber ?? "Not generated"
          }
        />
        <ListRow
          title="Login email"
          subtitle={student.loginEmail ?? profile.email ?? "Not generated"}
        />
      </Panel>
      {health ? (
        <Panel title="Health">
          <ListRow
            title="Blood group"
            subtitle={health.bloodGroup ?? "Not recorded"}
          />
          <ListRow
            title="Allergies"
            subtitle={health.allergies ?? "Not recorded"}
          />
          <ListRow
            title="Medical conditions"
            subtitle={health.medicalConditions ?? "Not recorded"}
          />
        </Panel>
      ) : null}
      {guardians ? (
        <Panel title="Parents and guardians">
          {guardians.length ? (
            guardians.map((guardian) => (
              <ListRow
                key={guardian.id}
                title={guardian.name}
                subtitle={[
                  guardian.relationshipType,
                  guardian.isPrimary ? "Primary" : "",
                  guardian.phone,
                  guardian.email,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            ))
          ) : (
            <Copy>No guardian linked yet.</Copy>
          )}
        </Panel>
      ) : null}
    </>
  );
}
