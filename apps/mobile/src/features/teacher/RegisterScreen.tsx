import { memo, useRef, useState } from "react";
import { InlineAlert } from "@/components/InlineAlert";
import { useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import type { AttendanceStatus, Register } from "@/api/teacher";
import {
  getTeaching,
  getRegister,
  getRegisterCalendar,
  getRegisterDates,
  getRegisterGaps,
  saveRegister,
} from "@/api/teacher";
import { useScopedMutation } from "@/features/shared/mutations";
import { sessionStore, useSession } from "@/lib/session";
import { SessionChangedError } from "@/lib/api-error";
import {
  enqueueRegister,
  isRetryableRegisterError,
  newIdempotencyKey,
} from "@/lib/register-queue";
import { useRegisterSync } from "./RegisterSync";
import { useTeacherQuery } from "./queries";
import {
  calendarBlock,
  registerDate,
  attendanceBatch,
  registerStatus,
  type RegisterDraft,
} from "./register";
import { addDays, formatDate, todayIso } from "@/lib/dates";
import { draftKey } from "@/lib/drafts";
import { useDraft } from "@/lib/use-draft";
import { TeacherPage, QueryState, Panel, Copy } from "./ui";
import { Button } from "@/components/Button";
import { SearchBar } from "@/components/Fields";
import { CalendarDateField } from "@/components/CalendarDateField";
import { Text } from "@/components/Typography";
import { modulePalette } from "@/theme/palette";
import { ActionSheet, ConfirmDialog, Dialog } from "@/components/Dialogs";
import { HeaderIconButton } from "@/components/HeaderButtons";
import { StickyActionBar } from "@/components/StickyActionBar";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { spacing, type, useTheme } from "@/theme/theme";
type Filter = "PRESENT" | "ABSENT" | "LATE" | "unmarked";
const noMarks: RegisterDraft = {};
const hasNoMarks = (draft: RegisterDraft) => !Object.keys(draft).length;

export default function TeacherRegister() {
  const params = useLocalSearchParams<{ classId: string }>();
  return <RegisterBody key={params.classId} />;
}
function RegisterBody() {
  const params = useLocalSearchParams<{ classId: string; date?: string }>();
  const [picked, setDate] = useState(params.date ?? todayIso());
  const subdomain = useSession().subdomain;
  const [resetAll, setResetAll] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter | null>(null);
  const [history, setHistory] = useState(false);
  const [discard, setDiscard] = useState<string | null>(null);
  const teaching = useTeacherQuery(["overview"], (signal) =>
    getTeaching({ signal }),
  );
  const klass = teaching.data?.classes.find((c) => c.id === params.classId);
  const calendar = useTeacherQuery(
    ["calendar", teaching.data?.term?.id],
    (signal) =>
      getRegisterCalendar({
        signal,
        params: { termId: teaching.data!.term!.id },
      }),
    !!teaching.data?.term?.id,
  );
  // The register is only requested for a day inside the term.
  const date = registerDate(picked, calendar.data?.term);
  const termKnown = !teaching.data?.term?.id || !calendar.isPending;
  const {
    value: draft,
    setValue: setDraft,
    discard: discardDraft,
    restored,
  } = useDraft(
    draftKey(subdomain ?? "", "register", params.classId, date),
    noMarks,
    hasNoMarks,
  );
  const query = useTeacherQuery(
    ["register", params.classId, date],
    (signal) =>
      getRegister({
        signal,
        params: { classId: params.classId },
        query: { date },
      }),
    !!klass && termKnown,
  );
  const dates = useTeacherQuery(
    ["register-dates", params.classId],
    (signal) =>
      getRegisterDates({ signal, params: { classId: params.classId } }),
    !!klass,
  );
  const gaps = useTeacherQuery(
    ["gaps", params.classId],
    (signal) =>
      getRegisterGaps({ signal, params: { classId: params.classId } }),
    !!klass,
  );
  const revision = sessionStore.getRevision();
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const isCurrent = () => sessionStore.getRevision() === revision;
  const { pending, notice, sync, refreshCount } = useRegisterSync();
  const [queuedNote, setQueuedNote] = useState(false);
  const mutation = useScopedMutation(
    async (batch: Parameters<typeof saveRegister>[0]["request"]) => {
      if (!subdomain) throw new SessionChangedError();
      const body = JSON.stringify(batch);
      const key =
        attempt.current?.body === body
          ? attempt.current.key
          : newIdempotencyKey();
      attempt.current = { body, key };

      const remaining = await sync();
      if (!isCurrent()) throw new SessionChangedError();
      if (remaining === null)
        throw new Error("Offline register storage is unavailable.");
      if (!remaining) {
        try {
          await saveRegister({ request: batch, idempotencyKey: key });
          return "saved";
        } catch (error) {
          if (!isRetryableRegisterError(error)) throw error;
        }
      }
      if (
        !(await enqueueRegister(
          { key, subdomain, batch },
          Date.now(),
          isCurrent,
        ))
      )
        throw new Error("Could not keep this register on the device.");
      return "queued";
    },
  );
  const rows = query.data ?? [];
  const { colors, scheme } = useTheme();
  const totals = { PRESENT: 0, ABSENT: 0, LATE: 0, unmarked: 0 };
  for (const row of rows) {
    const status = registerStatus(row, draft);
    if (status === "PRESENT" || status === "ABSENT" || status === "LATE")
      totals[status]++;
    if (!status) totals.unmarked++;
  }
  const dirty = Object.keys(draft).length > 0;
  const block = calendarBlock(calendar.data, date, todayIso());
  const editable =
    !!klass?.isClassTeacher &&
    !block &&
    !!query.data &&
    !query.isPending &&
    !mutation.isPending &&
    !calendar.isRefetching;
  function changeDate(next: string) {
    if (dirty) {
      setDiscard(next);
      return;
    }
    mutation.reset();
    setDate(next);
  }
  const refresh = () => {
    if (dirty || mutation.isPending) return;
    void Promise.all([
      query.refetch(),
      calendar.refetch(),
      gaps.refetch(),
      dates.refetch(),
    ]);
  };
  const visible = rows.filter(
    (r) =>
      r.name.toLowerCase().includes(search.toLowerCase()) &&
      (!filter || (registerStatus(r, draft) ?? "unmarked") === filter),
  );
  const today = todayIso();
  const openDate = (next: string) => {
    setHistory(false);
    changeDate(next);
  };
  async function save() {
    if (!editable || !dirty) return;
    const batch = attendanceBatch(date, rows, draft);
    setQueuedNote(false);
    try {
      const outcome = await mutation.mutateAsync(batch);
      attempt.current = null;
      discardDraft();
      if (outcome === "queued" && subdomain) {
        mutation.reset();
        setQueuedNote(true);
        await refreshCount();
      }
    } catch {
      // Leave the draft and its idempotency key available for retry.
    }
  }
  return (
    <TeacherPage title="Class register" back scroll={false}>
      <QueryState
        query={{ ...teaching, isError: teaching.isError && !teaching.data }}
        empty={!klass}
      >
        <QueryState
          query={{ ...query, isError: query.isError && !query.data }}
          empty={!rows.length}
        >
          <View style={styles.list}>
            <FlashList
              data={visible}
              keyExtractor={(r) => r.studentId}
              extraData={{ draft, editable }}
              refreshing={query.isRefetching}
              onRefresh={refresh}
              ListHeaderComponent={
                <View style={{ gap: spacing.md }}>
                  <View style={{ gap: spacing.md }}>
                    <Text style={[type.headline, { color: colors.foreground }]}>
                      {klass?.name ?? "Register"}
                    </Text>
                    <View style={styles.dateRow}>
                      <HeaderIconButton
                        label="Previous day"
                        onPress={() => changeDate(addDays(date, -1))}
                      >
                        <ChevronLeft size={20} color={colors.foreground} />
                      </HeaderIconButton>
                      <View style={styles.name}>
                        <CalendarDateField
                          label="Register date"
                          allowClear={false}
                          value={date}
                          onChange={changeDate}
                          disabled={mutation.isPending}
                        />
                      </View>
                      {date < today &&
                      date <
                        (calendar.data?.term.endDate.slice(0, 10) ?? today) ? (
                        <HeaderIconButton
                          label="Next day"
                          onPress={() => changeDate(addDays(date, 1))}
                        >
                          <ChevronRight size={20} color={colors.foreground} />
                        </HeaderIconButton>
                      ) : null}
                    </View>
                    {picked !== date ? (
                      <InlineAlert tone="warning">
                        {formatDate(picked)} is outside the current term, so{" "}
                        {formatDate(date)} is shown instead.
                      </InlineAlert>
                    ) : null}
                    {dirty ? (
                      <InlineAlert tone="warning">
                        {restored ? "Restored from earlier: " : ""}
                        {Object.keys(draft).length} unsaved marks. Save before
                        changing dates.
                      </InlineAlert>
                    ) : null}
                    {!klass?.isClassTeacher ? (
                      <InlineAlert tone="warning">
                        View only: the assigned class teacher marks this
                        register.
                      </InlineAlert>
                    ) : null}
                    <QueryState
                      query={{
                        ...calendar,
                        isError: calendar.isError && !calendar.data,
                      }}
                    >
                      {block ? (
                        <InlineAlert tone="warning">{block}</InlineAlert>
                      ) : null}
                    </QueryState>
                    {mutation.isError ? (
                      <InlineAlert tone="error">
                        Register not saved. The server may have rejected a
                        closure, approved exclusion or changed assignment.
                        Unsaved marks remain here; review or discard them and
                        refresh before retrying.
                      </InlineAlert>
                    ) : null}
                    {mutation.isSuccess ? (
                      <InlineAlert tone="success">
                        Register saved and confirmed by the server.
                      </InlineAlert>
                    ) : null}
                    {queuedNote && pending > 0 ? (
                      <InlineAlert tone="warning">
                        The register is saved on this device. It will sync when
                        your connection returns.
                      </InlineAlert>
                    ) : null}
                    {pending > 0 ? (
                      <>
                        <InlineAlert tone="warning">
                          {pending} register{pending === 1 ? "" : "s"} waiting
                          to sync. Server-confirmed marks may be out of date
                          until it finishes.
                        </InlineAlert>
                        <Button
                          label="Sync now"
                          variant="secondary"
                          disabled={mutation.isPending}
                          onPress={() => {
                            void sync();
                          }}
                        />
                      </>
                    ) : null}
                    {notice ? (
                      <InlineAlert tone="warning">{notice}</InlineAlert>
                    ) : null}
                    <View style={styles.summary}>
                      {[
                        {
                          label: "Present",
                          key: "PRESENT" as const,
                          value: totals.PRESENT,
                          hue: "emerald",
                        },
                        {
                          label: "Absent",
                          key: "ABSENT" as const,
                          value: totals.ABSENT,
                          hue: "rose",
                        },
                        {
                          label: "Late",
                          key: "LATE" as const,
                          value: totals.LATE,
                          hue: "amber",
                        },
                        {
                          label: "Unmarked",
                          key: "unmarked" as const,
                          value: totals.unmarked,
                          hue: "indigo",
                        },
                      ].map(({ label, key, value, hue }) => {
                        const palette = modulePalette(
                          hue as "emerald" | "rose" | "amber" | "indigo",
                          scheme,
                        );
                        return (
                          <Pressable
                            key={label}
                            accessibilityRole="button"
                            accessibilityLabel={`Show ${label.toLowerCase()}: ${value}`}
                            accessibilityState={{ selected: filter === key }}
                            onPress={() =>
                              setFilter(filter === key ? null : key)
                            }
                            style={[
                              styles.summaryCell,
                              {
                                backgroundColor: palette.tint,
                                borderColor:
                                  filter === key ? palette.ink : "transparent",
                              },
                            ]}
                          >
                            <Text
                              style={[type.headline, { color: palette.ink }]}
                            >
                              {value}
                            </Text>
                            <Text
                              style={[type.caption, { color: palette.ink }]}
                            >
                              {label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Button
                      label="Mark remaining present"
                      disabled={!editable || !totals.unmarked}
                      onPress={() => {
                        mutation.reset();
                        setDraft((previous) => ({
                          ...previous,
                          ...Object.fromEntries(
                            rows
                              .filter((r) => !registerStatus(r, previous))
                              .map((r) => [r.studentId, "PRESENT" as const]),
                          ),
                        }));
                      }}
                    />
                    <View style={styles.links}>
                      <Button
                        label="Reset all to present"
                        variant="ghost"
                        block={false}
                        disabled={!editable}
                        onPress={() => setResetAll(true)}
                      />
                      <Button
                        label="History"
                        variant="ghost"
                        block={false}
                        onPress={() => setHistory(true)}
                      />
                      {dirty ? (
                        <Button
                          label="Discard unsaved marks"
                          variant="ghost"
                          block={false}
                          disabled={mutation.isPending}
                          onPress={() => setDiscard(date)}
                        />
                      ) : null}
                    </View>
                  </View>
                  <SearchBar
                    label="Search register"
                    value={search}
                    onChange={setSearch}
                  />
                  <View
                    style={[
                      styles.tableRow,
                      {
                        backgroundColor: colors.muted,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        type.bodyStrong,
                        styles.name,
                        { color: colors.foreground },
                      ]}
                    >
                      Pupil
                    </Text>
                    <Text
                      style={[
                        type.bodyStrong,
                        styles.attendance,
                        { color: colors.foreground },
                      ]}
                    >
                      Attendance
                    </Text>
                  </View>
                </View>
              }
              renderItem={({ item }) => (
                <RegisterRow
                  row={item}
                  status={registerStatus(item, draft)}
                  disabled={!editable}
                  onMark={(status) => {
                    mutation.reset();
                    setDraft((prev) => ({ ...prev, [item.studentId]: status }));
                  }}
                />
              )}
              ListEmptyComponent={<Copy>No pupils match this search.</Copy>}
            />
            <StickyActionBar
              status={[
                totals.unmarked ? `${totals.unmarked} unmarked` : "All marked",
                pending > 0
                  ? "Waiting to sync"
                  : dirty
                    ? "Not saved yet"
                    : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <Button
                label="Save register"
                disabled={!editable || !dirty}
                loading={mutation.isPending}
                onPress={() => void save()}
              />
            </StickyActionBar>
          </View>
        </QueryState>
      </QueryState>
      {history ? (
        <Dialog visible title="History" onClose={() => setHistory(false)}>
          <Panel title="Register gaps">
            <QueryState query={gaps} empty={!gaps.data?.days.length}>
              {gaps.data?.days
                .slice(-15)
                .reverse()
                .map((d) => (
                  <Button
                    key={d.date}
                    label={`${formatDate(d.date)}: ${d.missing} unmarked${d.historical ? " (historical)" : ""}`}
                    variant="ghost"
                    disabled={mutation.isPending}
                    onPress={() => openDate(d.date)}
                  />
                ))}
            </QueryState>
          </Panel>
          <Panel title="Recorded dates">
            <QueryState query={dates} empty={!dates.data?.length}>
              {dates.data
                ?.slice(-15)
                .reverse()
                .map((d) => (
                  <Button
                    key={d}
                    label={formatDate(d)}
                    variant="ghost"
                    disabled={mutation.isPending}
                    onPress={() => openDate(d)}
                  />
                ))}
            </QueryState>
          </Panel>
        </Dialog>
      ) : null}
      <ConfirmDialog
        visible={discard !== null}
        title="Discard unsaved marks?"
        message="Only server-confirmed marks will remain."
        onClose={() => setDiscard(null)}
        onConfirm={() => {
          if (discard) {
            discardDraft();
            setDate(discard);
            setDiscard(null);
            mutation.reset();
            void Promise.all([query.refetch(), calendar.refetch()]);
          }
        }}
      />
      <ConfirmDialog
        visible={resetAll}
        title="Mark every pupil present?"
        message="This replaces all statuses for this date, including absent, late, sick, excused and permission."
        confirmLabel="Reset all"
        destructive
        onClose={() => setResetAll(false)}
        onConfirm={() => {
          mutation.reset();
          setDraft(
            Object.fromEntries(rows.map((r) => [r.studentId, "PRESENT"])),
          );
          setResetAll(false);
        }}
      />
    </TeacherPage>
  );
}
const RegisterRow = memo(function RegisterRow({
  row,
  status,
  disabled,
  onMark,
}: {
  row: Register[number];
  status: AttendanceStatus | null;
  disabled: boolean;
  onMark: (status: AttendanceStatus) => void;
}) {
  const { colors, scheme } = useTheme();
  const [showStatuses, setShowStatuses] = useState(false);
  const standard = [
    { value: "PRESENT", label: "P", hue: "emerald" },
    { value: "ABSENT", label: "A", hue: "rose" },
    { value: "LATE", label: "L", hue: "amber" },
  ] as const;
  const other = status && !standard.some((option) => option.value === status);
  return (
    <View
      style={[
        styles.tableRow,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      <View style={styles.name}>
        <Text style={[type.bodyStrong, { color: colors.foreground }]}>
          {row.name}
        </Text>
        {row.admissionNumber ? (
          <Text style={[type.caption, { color: colors.mutedForeground }]}>
            {row.admissionNumber}
          </Text>
        ) : null}
        {other || !status ? (
          <Text style={[type.caption, { color: colors.mutedForeground }]}>
            {status
              ? status.charAt(0) + status.slice(1).toLowerCase()
              : "Unmarked"}
          </Text>
        ) : null}
      </View>
      <View style={styles.attendance}>
        {standard.map(({ value, label, hue }) => {
          const palette = modulePalette(hue, scheme);
          const selected = status === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityLabel={`${row.name}: ${value}`}
              accessibilityState={{ selected, disabled }}
              disabled={disabled}
              onPress={() => onMark(value)}
              style={[
                styles.mark,
                {
                  backgroundColor: selected ? palette.tint : colors.card,
                  borderColor: selected ? palette.ink : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  type.bodyStrong,
                  { color: selected ? palette.ink : colors.mutedForeground },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Other status for ${row.name}`}
          accessibilityState={{ selected: !!other, disabled }}
          disabled={disabled}
          onPress={() => setShowStatuses(true)}
          style={[
            styles.mark,
            {
              backgroundColor: other ? colors.muted : colors.card,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[type.bodyStrong, { color: colors.foreground }]}>⋯</Text>
        </Pressable>
      </View>
      {showStatuses ? (
        <ActionSheet
          visible
          title={`Attendance for ${row.name}`}
          onClose={() => setShowStatuses(false)}
          actions={[
            { label: "Excused", onPress: () => onMark("EXCUSED") },
            { label: "Sick", onPress: () => onMark("SICK") },
            { label: "Permission", onPress: () => onMark("PERMISSION") },
          ]}
        />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  list: { flex: 1 },
  summary: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  summaryCell: {
    flexBasis: 68,
    flexGrow: 1,
    padding: spacing.sm,
    borderRadius: 10,
    borderWidth: 1.5,
    minHeight: 44,
  },
  dateRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  links: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    gap: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  name: { flex: 1, minWidth: 0 },
  attendance: {
    width: 176,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  mark: {
    width: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    borderWidth: 1,
  },
});
