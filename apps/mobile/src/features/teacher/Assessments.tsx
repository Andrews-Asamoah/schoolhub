import { MarksImport } from "./MarksImport";
import { draftKey } from "@/lib/drafts";
import { useDraft } from "@/lib/use-draft";
import { useSession } from "@/lib/session";
import { InlineAlert } from "@/components/InlineAlert";
import { useRef, useState } from "react";
import { Alert, Platform, StyleSheet, View } from "react-native";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { ChoiceChips } from "@/components/ChoiceChips";
import { StickyActionBar } from "@/components/StickyActionBar";
import { router, useLocalSearchParams, type Href } from "expo-router";
import {
  getTeaching,
  getTeacherAssessment,
  getTeacherTemplates,
  saveTeacherAssessment,
  submitTeacherAssessment,
  requestTeacherMarkCorrection,
  type AssessmentSheet,
} from "@/api/teacher";
import { useScopedMutation } from "@/features/shared/mutations";
import { useTeacherQuery } from "./queries";
import { TeacherPage, QueryState, Panel, Copy } from "./ui";
import {
  BookOpen,
  ChartNoAxesColumn,
  BookOpenCheck,
  ClipboardList,
  Files,
} from "lucide-react-native";
import { SearchBar } from "@/components/Fields";
import { ListRow } from "@/components/ListRow";
import { StatusPill } from "@/components/ModulePrimitives";
import { PortalMenu } from "@/components/PortalMenu";
import { Surface } from "@/components/Surface";
import { EmptyState } from "@/components/States";
import { spacing, useTheme } from "@/theme/theme";
import { Button } from "@/components/Button";
import { SelectField } from "@/components/SelectField";
import { TextField, type TextFieldHandle } from "@/components/TextField";
import { numericMark } from "./forms";
export function TeacherAssess() {
  const q = useTeacherQuery(["overview"], (signal) => getTeaching({ signal }));
  const templates = useTeacherQuery(["templates"], (signal) =>
    getTeacherTemplates({ signal }),
  );
  const { colors } = useTheme();
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const classes =
    q.data?.classes
      .map((c) => ({
        ...c,
        subjects: c.subjects.filter((subject) =>
          `${c.name} ${subject.name}`.toLowerCase().includes(term),
        ),
      }))
      .filter((c) => c.subjects.length) ?? [];
  return (
    <TeacherPage
      title="Assessments"
      subtitle={q.data?.term?.name}
      query={{
        isRefetching: q.isRefetching || templates.isRefetching,
        refetch: () => Promise.all([q.refetch(), templates.refetch()]),
      }}
    >
      <QueryState
        query={q}
        empty={!q.data?.classes.some((c) => c.subjects.length)}
      >
        <QueryState query={templates} empty={!templates.data?.length}>
          <Copy heading>Score entry</Copy>
          <SearchBar
            label="Search classes and subjects"
            value={search}
            onChange={setSearch}
          />
          {classes.length ? (
            classes.map((c) => (
              <Surface key={c.id} style={styles.group}>
                <Copy heading>{c.name}</Copy>
                {c.subjects.map((subject, index) => (
                  <ListRow
                    key={subject.id}
                    title={subject.name}
                    leading={<BookOpen size={18} color={colors.primary} />}
                    hue="orange"
                    chevron
                    divider={index < c.subjects.length - 1}
                    onPress={() =>
                      router.push({
                        pathname: "/(teacher)/teacher-score-entry",
                        params: { classId: c.id, subjectId: subject.id },
                      } as Href)
                    }
                  />
                ))}
              </Surface>
            ))
          ) : (
            <EmptyState
              title="No matches"
              message="Try another class or subject name."
              hue="orange"
            />
          )}
        </QueryState>
      </QueryState>
      <PortalMenu
        title="Reports and analysis"
        hue="violet"
        links={[
          {
            label: "Report recommendations",
            href: "/(teacher)/teacher-report-review",
            icon: ClipboardList,
          },
          {
            label: "Published report archive",
            href: "/(teacher)/teacher-report-archive",
            icon: Files,
          },
          {
            label: "External examinations",
            href: "/(teacher)/teacher-external-exams",
            icon: BookOpenCheck,
          },
          {
            label: "Internal mock analysis",
            href: "/(teacher)/teacher-mock-analysis",
            icon: ChartNoAxesColumn,
          },
        ]}
      />
    </TeacherPage>
  );
}
export function TeacherScoreEntry() {
  const { classId = "", subjectId = "" } = useLocalSearchParams<{
    classId: string;
    subjectId: string;
  }>();
  const [templateId, setTemplate] = useState("");
  const [areaId, setArea] = useState("");
  const q = useTeacherQuery(
    ["assessment", classId, subjectId, templateId, areaId],
    (signal) =>
      getTeacherAssessment({
        signal,
        query: {
          classId,
          subjectId,
          templateId: templateId || undefined,
          subjectStrandId: areaId || undefined,
        },
      }),
    !!classId && !!subjectId,
  );
  // A subject with teaching areas is entered one area at a time. Adjusting state while
  // rendering (rather than in an effect) avoids a flash of the wrong sheet: pick the
  // teacher's only area, and drop a choice the current template does not offer.
  const areaOptions = q.data?.areaOptions;
  if (areaOptions) {
    const only = areaOptions.length === 1 ? areaOptions[0]!.id : "";
    const stillOffered = areaOptions.some((area) => area.id === areaId);
    const next = !areaId
      ? only
      : areaOptions.length && !stillOffered
        ? ""
        : areaId;
    if (next !== areaId) setArea(next);
  }
  return (
    <TeacherPage title="Score entry" query={q} back scroll={false}>
      <QueryState query={q}>
        {q.data ? (
          <AssessmentEditor
            key={`${classId}:${subjectId}:${q.data.term.id}:${q.data.template?.id}:${q.data.area?.id}`}
            sheet={q.data}
            onTemplate={setTemplate}
            onArea={setArea}
          />
        ) : null}
      </QueryState>
    </TeacherPage>
  );
}
type Marks = Record<string, { text: string; expectedMarks: number | null }>;
type Work = {
  marks: Marks;
  excused: string[] | null;
  /** Set while the marks are a correction request; holds the reason. */
  reason?: string | null;
};
const noWork: Work = { marks: {}, excused: null };
const hasNoWork = (work: Work) =>
  work.excused === null &&
  work.reason == null &&
  !Object.keys(work.marks).length;
function AssessmentEditor({
  sheet,
  onTemplate,
  onArea,
}: {
  sheet: AssessmentSheet;
  onTemplate: (id: string) => void;
  onArea: (id: string) => void;
}) {
  const subdomain = useSession().subdomain;
  const {
    value: work,
    setValue: setWork,
    discard: discardWork,
    restored,
  } = useDraft(
    draftKey(
      subdomain ?? "",
      "scores",
      sheet.class.id,
      sheet.subject.id,
      sheet.term.id,
      sheet.template?.id ?? "",
      sheet.area?.id ?? "",
    ),
    noWork,
    hasNoWork,
  );
  const draft = work.marks;
  const serverExcused = sheet.students
    .filter((student) => student.excused)
    .map((student) => student.studentId);
  const excused = work.excused ?? serverExcused;
  const setDraft = (next: (previous: Marks) => Marks) =>
    setWork((previous) => ({ ...previous, marks: next(previous.marks) }));
  const clearMarks = () => {
    if (work.excused === null) discardWork();
    else setWork((previous) => ({ ...previous, marks: {}, reason: null }));
  };
  // Only a choice that differs from the server counts as unsaved work.
  const setExcused = (next: (previous: string[]) => string[]) =>
    setWork((previous) => {
      const ids = next(previous.excused ?? serverExcused);
      const unchanged =
        ids.length === serverExcused.length &&
        ids.every((id) => serverExcused.includes(id));
      return { ...previous, excused: unchanged ? null : ids };
    });
  const [pupilSearch, setPupilSearch] = useState("");
  // One column of marks for the whole class is the quickest way to enter a
  // test, so that is the default; "All" shows every column per pupil.
  const columns = (sheet.template?.components ?? []).flatMap((c) =>
    Array.from({ length: c.slots }, (_, index) => ({
      id: `${c.id}:${index}`,
      component: c,
      index,
      name: `${c.name}${c.slots > 1 ? ` ${index + 1}` : ""}`,
    })),
  );
  const [columnId, setColumn] = useState<string | null>(null);
  const activeColumn =
    columns.find((column) => column.id === columnId) ??
    (columnId === "all" ? null : (columns[0] ?? null));
  const shown = activeColumn ? [activeColumn] : columns;
  const inputs = useRef(new Map<string, TextFieldHandle>());
  const list = useRef<FlashListRef<AssessmentSheet["students"][number]>>(null);
  const pupils = sheet.students.filter((pupil) =>
    pupil.name.toLowerCase().includes(pupilSearch.trim().toLowerCase()),
  );
  const correcting = work.reason != null;
  const reason = work.reason ?? "";
  const setReason = (next: string | null) =>
    setWork((previous) => ({ ...previous, reason: next }));
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const saveMutation = useScopedMutation(saveTeacherAssessment);
  const submitMutation = useScopedMutation(submitTeacherAssessment);
  const correctionMutation = useScopedMutation(requestTeacherMarkCorrection);
  const pending =
    saveMutation.isPending ||
    submitMutation.isPending ||
    correctionMutation.isPending;
  const dirty = Object.keys(draft).length > 0;
  const absenceChanged = sheet.students.some(
    (student) => !!student.excused !== excused.includes(student.studentId),
  );
  const unfinished = sheet.students.filter((student) =>
    excused.includes(student.studentId)
      ? student.marks.length > 0
      : !student.complete,
  ).length;
  const ref = {
    classId: sheet.class.id,
    subjectId: sheet.subject.id,
    templateId: sheet.template?.id ?? "",
    ...(sheet.area ? { subjectStrandId: sheet.area.id } : {}),
  };
  function entries() {
    return Object.entries(draft).map(([key, { text, expectedMarks }]) => {
      const [studentId, componentId, occurrenceIndex] = JSON.parse(key) as [
        string,
        string,
        number,
      ];
      const component = sheet.template?.components.find(
        (item) => item.id === componentId,
      );
      if (
        !component ||
        (correcting ? !component.canCorrect : component.canEdit === false)
      )
        throw new Error("You cannot edit one of the selected marks.");
      return {
        studentId,
        componentId,
        occurrenceIndex,
        expectedMarks,
        marks: numericMark(text, component.maxMarks),
      };
    });
  }
  async function save() {
    setError("");
    setNotice("");
    try {
      if (correcting) {
        await correctionMutation.mutateAsync({
          request: { ...ref, reason, items: entries(), applyNow: false },
        });
        setNotice("Correction sent for approval.");
      } else {
        await saveMutation.mutateAsync({
          request: { ...ref, termId: sheet.term.id, entries: entries() },
        });
        setNotice("Marks saved.");
      }
      clearMarks();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Marks could not be saved.",
      );
    }
  }
  function markExcused(student: AssessmentSheet["students"][number]) {
    if (excused.includes(student.studentId)) {
      setExcused((ids) => ids.filter((id) => id !== student.studentId));
      return;
    }
    if (!student.marks.length) {
      setExcused((ids) => [...ids, student.studentId]);
      return;
    }
    Alert.alert(
      "Clear recorded marks?",
      `This clears ${student.name}’s existing marks. Submit the sheet to record the pupil as absent or excused.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear marks",
          style: "destructive",
          onPress: () => {
            setError("");
            setNotice("");
            void saveMutation
              .mutateAsync({
                request: {
                  ...ref,
                  termId: sheet.term.id,
                  entries: student.marks.map((mark) => ({
                    studentId: student.studentId,
                    componentId: mark.componentId,
                    occurrenceIndex: mark.occurrenceIndex,
                    expectedMarks: mark.marks,
                    marks: null,
                  })),
                },
              })
              .then(() => {
                setExcused((ids) =>
                  ids.includes(student.studentId)
                    ? ids
                    : [...ids, student.studentId],
                );
                setNotice(
                  "Recorded marks cleared. Submit the sheet to save the absence.",
                );
              })
              .catch(() =>
                setError("Marks could not be cleared. Refresh and try again."),
              );
          },
        },
      ],
    );
  }
  async function submit() {
    setError("");
    setNotice("");
    try {
      await submitMutation.mutateAsync({
        request: { ...ref, excusedStudentIds: excused },
      });
      discardWork();
      setNotice("Marks submitted.");
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Marks could not be submitted.",
      );
    }
  }
  const incomplete = sheet.students.filter((student) =>
    excused.includes(student.studentId)
      ? student.marks.length > 0
      : !student.complete,
  );
  /** Moves the keyboard to the same column for the next pupil. */
  function focusNextPupil(from: number, column: string) {
    const next = pupils[from + 1];
    if (!next) return;
    list.current?.scrollToIndex?.({ index: from + 1, animated: true });
    // Rows outside the render window mount after the scroll.
    requestAnimationFrame(() =>
      inputs.current.get(`${next.studentId}:${column}`)?.focus(),
    );
  }
  function problem(text: string, max: number) {
    try {
      numericMark(text, max);
      return null;
    } catch (failure) {
      return failure instanceof Error ? failure.message : "Check this mark.";
    }
  }
  const changes = Object.keys(draft).length;
  if (importing && sheet.template && sheet.canEdit) {
    return <MarksImport sheet={sheet} onClose={() => setImporting(false)} />;
  }
  return (
    <View style={styles.fill}>
      <FlashList
        ref={list}
        data={sheet.template ? pupils : []}
        keyExtractor={(pupil) => pupil.studentId}
        extraData={{ work, columnId, pending, correcting }}
        keyboardShouldPersistTaps="handled"
        ItemSeparatorComponent={Gap}
        ListHeaderComponent={
          <View style={styles.listHeader}>
            <Panel title={`${sheet.class.name} · ${sheet.subject.name}`}>
              <View style={styles.badges}>
                <StatusPill label={sheet.term.name} hue="violet" />
                <StatusPill
                  label={
                    sheet.submission
                      ? "Submitted"
                      : sheet.canEdit
                        ? "Open for entry"
                        : "Read only"
                  }
                  hue={sheet.canEdit ? "emerald" : "amber"}
                />
              </View>
              <SelectField
                label="Assessment template"
                value={sheet.template?.id ?? ""}
                options={sheet.templates.map((t) => ({
                  value: t.id,
                  label: t.name,
                }))}
                disabled={dirty || absenceChanged || correcting || pending}
                onChange={onTemplate}
              />
              {sheet.areaOptions.length > 0 ? (
                <SelectField
                  label="Teaching area"
                  value={sheet.area?.id ?? ""}
                  options={sheet.areaOptions.map((area) => ({
                    value: area.id,
                    label: `${area.code || area.name} · ${area.contributionPercent}%`,
                  }))}
                  disabled={dirty || absenceChanged || correcting || pending}
                  onChange={onArea}
                />
              ) : null}
              <Copy>
                {sheet.readOnlyReason ??
                  "Blank clears a mark; zero is a recorded score."}
              </Copy>
              {restored && (dirty || absenceChanged) ? (
                <InlineAlert tone="warning">
                  Restored unsaved work from earlier. Save, submit or discard
                  it.
                </InlineAlert>
              ) : null}
              {dirty ? (
                <InlineAlert tone="warning">
                  Unsaved marks: save or discard before changing template,
                  teaching area or refreshing.
                </InlineAlert>
              ) : null}
              {error ? <InlineAlert tone="error">{error}</InlineAlert> : null}
              {notice ? (
                <InlineAlert tone="success">{notice}</InlineAlert>
              ) : null}
              {sheet.submission ? (
                <Copy>
                  Submitted on{" "}
                  {new Date(sheet.submission.submittedAt).toLocaleDateString()}
                </Copy>
              ) : null}
              {sheet.pendingCorrection ? (
                <Copy>Correction awaiting approval.</Copy>
              ) : null}
              {correcting ? (
                <TextField
                  label="Reason for correction"
                  value={reason}
                  onChangeText={setReason}
                  editable={!pending}
                  multiline
                />
              ) : null}
              <Button
                label={correcting ? "Cancel correction" : "Discard marks"}
                variant="ghost"
                disabled={(!dirty && !absenceChanged && !correcting) || pending}
                onPress={() => {
                  discardWork();
                  setError("");
                }}
              />
              {sheet.canEdit && sheet.template && !correcting ? (
                <Button
                  label="Import marks spreadsheet"
                  variant="secondary"
                  disabled={dirty || pending}
                  onPress={() => setImporting(true)}
                />
              ) : null}
              {sheet.canRequestCorrection && !correcting ? (
                <Button
                  label="Request correction"
                  variant="secondary"
                  onPress={() => setReason("")}
                />
              ) : null}
              {sheet.canSubmit && sheet.students.length && !correcting ? (
                <>
                  {unfinished ? (
                    <Copy>
                      {unfinished} pupils still need complete marks or an
                      absence selection:{" "}
                      {incomplete
                        .slice(0, 5)
                        .map((student) => student.name)
                        .join(", ")}
                      {incomplete.length > 5 ? " and others" : ""}.
                    </Copy>
                  ) : null}
                  <Button
                    label="Submit marks"
                    disabled={dirty || unfinished > 0 || pending}
                    loading={submitMutation.isPending}
                    onPress={() =>
                      Alert.alert(
                        "Submit marks?",
                        sheet.area
                          ? `This submits your marks for ${sheet.area.name} and locks further entry for that teaching area.`
                          : "This sends the sheet for reporting and locks further mark entry.",
                        [
                          { text: "Cancel", style: "cancel" },
                          {
                            text: "Submit marks",
                            onPress: () => void submit(),
                          },
                        ],
                      )
                    }
                  />
                </>
              ) : null}
            </Panel>
            {!sheet.template || !sheet.students.length ? (
              <Copy>No applicable score sheet is available.</Copy>
            ) : (
              <>
                {columns.length > 1 ? (
                  <ChoiceChips
                    label="Mark column"
                    value={activeColumn?.id ?? "all"}
                    onChange={setColumn}
                    options={[
                      ...columns.map((c) => ({ value: c.id, label: c.name })),
                      { value: "all", label: "All" },
                    ]}
                  />
                ) : null}
                <SearchBar
                  label="Find a pupil"
                  value={pupilSearch}
                  onChange={setPupilSearch}
                />
                {!pupils.length ? (
                  <EmptyState
                    title="No pupils match"
                    message="Try another name."
                    hue="orange"
                  />
                ) : null}
              </>
            )}
          </View>
        }
        renderItem={({ item: s, index: position }) => (
          <Panel title={s.name}>
            <View style={styles.badges}>
              <StatusPill
                label={s.percentage == null ? "Incomplete" : `${s.percentage}%`}
                hue={s.percentage == null ? "amber" : "emerald"}
              />
              {s.grade ? <StatusPill label={s.grade} hue="violet" /> : null}
            </View>
            {sheet.template?.grades?.find((band) => band.grade === s.grade)
              ?.description ? (
              <Copy>
                {
                  sheet.template.grades.find((band) => band.grade === s.grade)
                    ?.description
                }
              </Copy>
            ) : null}
            {s.excused ? <Copy>Absent / excused</Copy> : null}
            {sheet.canSubmit && !correcting ? (
              <Button
                label={
                  excused.includes(s.studentId)
                    ? "Undo absent / excused"
                    : "Mark absent / excused"
                }
                variant="ghost"
                disabled={
                  pending ||
                  dirty ||
                  (!excused.includes(s.studentId) &&
                    s.marks.some(
                      (mark) =>
                        !sheet.template?.components.some(
                          (component) =>
                            component.id === mark.componentId &&
                            component.canEdit !== false,
                        ),
                    ))
                }
                onPress={() => markExcused(s)}
              />
            ) : null}
            <View style={styles.fields}>
              {shown.map(({ id, component: c, index: i, name }) => {
                const key = JSON.stringify([s.studentId, c.id, i]);
                const saved =
                  s.marks.find(
                    (mark) =>
                      mark.componentId === c.id && mark.occurrenceIndex === i,
                  )?.marks ?? null;
                const value = draft[key]?.text ?? String(saved ?? "");
                return (
                  <View key={key} style={styles.mark}>
                    <TextField
                      ref={(node) => {
                        if (node)
                          inputs.current.set(`${s.studentId}:${id}`, node);
                        else inputs.current.delete(`${s.studentId}:${id}`);
                      }}
                      label={`${name} / ${c.maxMarks}`}
                      accessibilityLabel={`${s.name}: ${name} / ${c.maxMarks}`}
                      value={value}
                      error={
                        draft[key] ? problem(value, c.maxMarks) : undefined
                      }
                      // iOS's decimal pad has no return key to move on with.
                      keyboardType={
                        Platform.OS === "ios"
                          ? "numbers-and-punctuation"
                          : "decimal-pad"
                      }
                      returnKeyType="next"
                      submitBehavior="submit"
                      onSubmitEditing={() => focusNextPupil(position, id)}
                      editable={
                        !pending &&
                        !excused.includes(s.studentId) &&
                        (correcting
                          ? c.canCorrect === true
                          : sheet.canEdit && c.canEdit !== false)
                      }
                      onChangeText={(text) =>
                        setDraft((prev) => ({
                          ...prev,
                          [key]: {
                            text,
                            expectedMarks: prev[key]
                              ? prev[key].expectedMarks
                              : saved,
                          },
                        }))
                      }
                    />
                  </View>
                );
              })}
            </View>
          </Panel>
        )}
      />
      <StickyActionBar
        status={
          changes
            ? `${changes} unsaved mark${changes === 1 ? "" : "s"}`
            : undefined
        }
      >
        <Button
          label={correcting ? "Send for approval" : "Save marks"}
          disabled={
            !dirty ||
            pending ||
            (correcting ? reason.trim().length < 10 : !sheet.canEdit)
          }
          loading={saveMutation.isPending || correctionMutation.isPending}
          onPress={() => {
            void save();
          }}
        />
      </StickyActionBar>
    </View>
  );
}
function Gap() {
  return <View style={{ height: spacing.md }} />;
}

const styles = StyleSheet.create({
  group: { gap: spacing.xs },
  fill: { flex: 1 },
  listHeader: { gap: spacing.md, paddingBottom: spacing.md },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  fields: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  mark: { flexGrow: 1, flexBasis: 120 },
});
