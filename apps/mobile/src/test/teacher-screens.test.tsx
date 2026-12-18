import { Alert } from "react-native";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import type { ReactNode } from "react";
import {
  TeacherHome,
  TeacherClasses,
  TeacherRoster,
  TeacherPupil,
  TeacherTimetable,
} from "@/features/teacher/overview";
import RegisterScreen from "@/features/teacher/RegisterScreen";
import {
  TeacherAssess,
  TeacherScoreEntry,
} from "@/features/teacher/Assessments";
import {
  TeacherAssignments,
  NewTeacherAssignment,
  TeacherAssignment,
} from "@/features/teacher/Assignments";
import { TeacherReports } from "@/features/teacher/Reports";
import TeacherClubs from "@/features/teacher/Clubs";
import { ApiError } from "@/lib/api-error";
import * as teacherApi from "@/api/teacher";
import * as mockRegisterQueue from "@/lib/register-queue";
import * as session from "@/lib/session";
const mockQuery = jest.fn();
const mockMutate = jest.fn();
let mockRunMutation = false;
const mockParams = {
  classId: "c",
  subjectId: "math",
  studentId: "p",
  id: "paper",
};
jest.mock("@/features/teacher/queries", () => ({
  useTeacherQuery: (parts: unknown[]) => mockQuery(parts),
}));
jest.mock("@/features/shared/mutations", () => ({
  useScopedMutation: (mutate: (payload: unknown) => unknown) => ({
    mutateAsync: (payload: unknown) => {
      const result = mockMutate(payload);
      return mockRunMutation ? mutate(payload) : result;
    },
    isPending: false,
    isError: false,
    isSuccess: false,
    reset: jest.fn(),
  }),
}));
jest.mock("@/features/teacher/RegisterSync", () => ({
  useRegisterSync: () => {
    const { useState } = jest.requireActual<typeof import("react")>("react");
    const [pending, setPending] = useState(0);
    return {
      pending,
      notice: null,
      sync: async () =>
        (
          await mockRegisterQueue.flushRegisterQueue({
            subdomain: "school",
            send: async () => {},
          })
        ).remaining,
      refreshCount: async () =>
        setPending(await mockRegisterQueue.pendingRegisterCount("school")),
    };
  },
}));
jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockParams,
  useFocusEffect: jest.fn(),
  router: { push: jest.fn(), back: jest.fn() },
}));
jest.mock("@/components/HeroCard", () => ({
  HeroCard: ({ greeting }: { greeting: string }) => {
    const React = jest.requireActual<typeof import("react")>("react");
    const { Text } =
      jest.requireActual<typeof import("react-native")>("react-native");
    return React.createElement(Text, null, greeting);
  },
}));
jest.mock("@shopify/flash-list", () => ({
  FlashList: ({
    data,
    renderItem,
    ListHeaderComponent,
    ListFooterComponent,
  }: {
    data: unknown[];
    renderItem: (v: { item: unknown }) => ReactNode;
    ListHeaderComponent: ReactNode;
    ListFooterComponent: ReactNode;
  }) => {
    const React = jest.requireActual<typeof import("react")>("react");
    const { View } =
      jest.requireActual<typeof import("react-native")>("react-native");
    return React.createElement(
      View,
      null,
      ListHeaderComponent,
      ...data.map((item, i) =>
        React.createElement(View, { key: i }, renderItem({ item })),
      ),
      ListFooterComponent,
    );
  },
}));
jest.mock("@/components/Dialogs", () => ({
  // Only the register's reset confirmation is exercised here.
  ConfirmDialog: ({
    visible,
    confirmLabel,
    onConfirm,
  }: {
    visible: boolean;
    confirmLabel?: string;
    onConfirm: () => void;
  }) => {
    if (!visible || confirmLabel !== "Reset all") return null;
    const React = jest.requireActual<typeof import("react")>("react");
    const { Pressable, Text } =
      jest.requireActual<typeof import("react-native")>("react-native");
    return React.createElement(
      Pressable,
      { accessibilityRole: "button", onPress: onConfirm },
      React.createElement(Text, null, confirmLabel),
    );
  },
  // Renders an open picker's options inline so tests can choose one.
  Dialog: ({ children }: { children: ReactNode }) => children,
}));
jest.mock("expo-crypto", () => ({
  randomUUID:
    jest.requireActual<typeof import("node:crypto")>("node:crypto").randomUUID,
}));
jest.mock("@/lib/register-queue", () => ({
  ...jest.requireActual("@/lib/register-queue"),
  enqueueRegister: jest.fn(async () => true),
  flushRegisterQueue: jest.fn(async () => ({
    synced: 0,
    rejected: [],
    remaining: 0,
  })),
  pendingRegisterCount: jest.fn(async () => 0),
}));
jest.mock("@/components/Screen", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Text, View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    Screen: ({ title, children }: { title: string; children: ReactNode }) =>
      React.createElement(
        View,
        null,
        React.createElement(Text, null, title),
        children,
      ),
  };
});
jest.mock("@/components/Surface", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    Surface: ({ children }: { children: ReactNode }) =>
      React.createElement(View, null, children),
    Card: ({ children }: { children: ReactNode }) =>
      React.createElement(View, null, children),
  };
});
jest.mock("@/components/States", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Pressable, Text, View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  const State = ({
    title,
    actionLabel,
    onAction,
  }: {
    title: string;
    actionLabel?: string;
    onAction?: () => void;
  }) =>
    React.createElement(
      View,
      null,
      React.createElement(Text, null, title),
      actionLabel
        ? React.createElement(
            Pressable,
            { onPress: onAction },
            React.createElement(Text, null, actionLabel),
          )
        : null,
    );
  return { EmptyState: State, ErrorState: State };
});
jest.mock("@/components/ListRow", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Text, View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    ListRow: ({ title, subtitle }: { title: string; subtitle?: string }) =>
      React.createElement(
        View,
        null,
        React.createElement(Text, null, title),
        subtitle ? React.createElement(Text, null, subtitle) : null,
      ),
  };
});
jest.mock("@/components/Skeleton", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Text } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return { SkeletonRow: () => React.createElement(Text, null, "Loading") };
});
jest.mock("@/components/Charts", () => ({
  BarChart: () => null,
  ProgressRing: ({ label }: { label: string }) => {
    const React = jest.requireActual<typeof import("react")>("react");
    const { Text } =
      jest.requireActual<typeof import("react-native")>("react-native");
    return React.createElement(Text, null, label);
  },
}));
jest.mock("@/components/Button", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Pressable, Text } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    Button: ({
      label,
      onPress,
      disabled,
    }: {
      label: string;
      onPress: () => void;
      disabled?: boolean;
    }) =>
      React.createElement(
        Pressable,
        {
          accessibilityRole: "button",
          accessibilityLabel: label,
          disabled,
          onPress,
        },
        React.createElement(Text, null, label),
      ),
  };
});
jest.mock("@/theme/theme", () => ({
  radius: { md: 14 },
  fonts: { regular: "Inter", medium: "Inter", semibold: "Inter" },
  spacing: { lg: 16, md: 12, sm: 8 },
  type: {
    body: {},
    bodyStrong: {},
    caption: {},
    headline: {},
  },
  useTheme: () => ({
    colors: {
      background: "#FFFFFF",
      border: "#CCD2E0",
      card: "#FFFFFF",
      foreground: "#0F1530",
      mutedForeground: "#4B5675",
      primary: "#4338CA",
    },
  }),
}));

const refetch = jest.fn();
const baseQuery = {
  data: undefined,
  isError: false,
  isPending: false,
  isRefetching: false,
  dataUpdatedAt: 1,
  refetch,
};
const teaching = {
  teacher: { id: "t", name: "Teacher fixture" },
  term: { id: "term", name: "Term 1" },
  classes: [
    {
      id: "c",
      name: "JHS 1",
      level: "JHS",
      isClassTeacher: true,
      studentCount: 1,
      subjects: [{ id: "math", name: "Mathematics", code: "MATH" }],
    },
  ],
};
const calendar = {
  term: { id: "term", startDate: "2026-01-01", endDate: "2027-12-31" },
  isoWeekdays: [1, 2, 3, 4, 5, 6, 7],
  days: [],
};
const fixture: Record<string, unknown> = {
  overview: teaching,
  timetable: { entries: [] },
  "timetable-options": {
    academicYear: null,
    academicYears: [],
    classes: [],
    teachers: [],
    classrooms: [],
  },
  roster: [
    {
      id: "p",
      admissionNumber: "P1",
      profile: { firstName: "Pupil", lastName: "Fixture" },
    },
  ],
  calendar,
  "register-dates": [],
  gaps: { missingMarks: 1, incompleteDays: 1, days: [] },
  register: [
    {
      studentId: "p",
      name: "Pupil Fixture",
      admissionNumber: null,
      attendance: null,
    },
  ],
  templates: [{ id: "template", name: "Term scores" }],
  assessment: {
    class: { id: "c", name: "JHS 1" },
    subject: { id: "math", name: "Mathematics" },
    term: { id: "term", name: "Term 1" },
    templates: [{ id: "template", name: "Term scores" }],
    areaOptions: [],
    template: {
      id: "template",
      name: "Term scores",
      components: [{ id: "test", name: "Test", maxMarks: 10, slots: 1 }],
    },
    canEdit: true,
    readOnlyReason: null,
    students: [
      {
        studentId: "p",
        name: "Pupil Fixture",
        marks: [],
        percentage: null,
        grade: null,
      },
    ],
  },
  assignments: {
    term: { id: "term", name: "Term 1" },
    assignments: [
      {
        id: "paper",
        title: "Fractions",
        class: { id: "c", name: "JHS 1" },
        subject: { id: "math", name: "Math" },
        instructions: "Solve",
        status: "PUBLISHED",
        dueAt: null,
        maxScore: 10,
        submissions: [],
      },
    ],
  },
  mocks: [
    {
      id: "exam",
      name: "Mock 1",
      status: "OPEN",
      class: { id: "c", name: "JHS 1" },
      papers: [
        {
          id: "paper",
          subjectId: "math",
          nameSnapshot: "Math",
          finalizedAt: null,
        },
      ],
    },
  ],
  "report-queue": [
    {
      id: "report",
      stage: "GENERATED",
      teacherRemark: null,
      student: { profile: { firstName: "Pupil", lastName: "Fixture" } },
      set: { name: "Term report", term: { name: "Term 1" } },
      subjects: [],
    },
  ],
  clubs: [{ id: "club", name: "STEM club", isActive: true, description: null }],
  pupil: {
    id: "p",
    profile: {
      firstName: "Pupil",
      otherNames: "Sample",
      lastName: "Fixture",
      image: "https://school.example/pupil.webp",
    },
    class: { name: "JHS 1" },
    house: null,
    status: "ACTIVE",
    admissionNumber: null,
  },
  "pupil-subjects": { subjects: [] },
  "pupil-attendance": { recordedDays: 0, attendanceRate: null, summary: {} },
  "pupil-report": { scores: [] },
};
beforeEach(() => {
  mockQuery.mockReset();
  mockMutate.mockReset().mockResolvedValue({});
  refetch.mockReset();
  mockQuery.mockImplementation((parts: string[]) => ({
    ...baseQuery,
    data: fixture[parts[0]!],
  }));
});
test("teacher classes reuse the assigned classes from the home query", async () => {
  await render(<TeacherClasses />);
  expect(screen.getByText("JHS 1")).toBeVisible();
  expect(screen.getByText("Mark register")).toBeVisible();
  expect(screen.queryByText("View register")).toBeNull();
  expect(screen.queryByText(/marks$/)).toBeNull();
  expect(mockQuery).toHaveBeenCalledWith(["overview"]);
  expect(mockQuery.mock.calls.every(([parts]) => parts[0] === "overview")).toBe(
    true,
  );
});
test("student details display the full name and school photo", async () => {
  await render(<TeacherPupil />);
  expect(screen.getByText("Pupil Sample Fixture")).toBeVisible();
  expect(
    screen.getByRole("image", { name: "Pupil Sample Fixture photo" }),
  ).toBeVisible();
});
const screens = [
  TeacherHome,
  TeacherClasses,
  TeacherRoster,
  TeacherTimetable,
  TeacherPupil,
  TeacherAssess,
  TeacherScoreEntry,
  TeacherAssignments,
  NewTeacherAssignment,
  TeacherAssignment,
  TeacherReports,
  TeacherClubs,
];
test.each(screens.map((Component, i) => [i, Component] as const))(
  "teacher screen %s renders loading and retryable errors",
  async (_i, Component) => {
    mockQuery.mockReturnValue({ ...baseQuery, isPending: true });
    const r = await render(<Component />);
    expect(screen.getAllByText("Loading").length).toBeGreaterThan(0);
    await r.unmount();
    mockQuery.mockReturnValue({ ...baseQuery, isError: true });
    await render(<Component />);
    expect(
      screen.getAllByText("Unable to load teacher data").length,
    ).toBeGreaterThan(0);
    await fireEvent.press(screen.getAllByText("Retry")[0]!);
    expect(refetch).toHaveBeenCalled();
  },
);
test.each(screens.map((Component, i) => [i, Component] as const))(
  "teacher screen %s renders API-backed data",
  async (_i, Component) => {
    await render(<Component />);
    expect(screen.queryByText("Unable to load teacher data")).toBeNull();
    expect(screen.queryByText("Loading")).toBeNull();
  },
);
test("register edits are immediate but not sent until explicit save", async () => {
  await render(<RegisterScreen />);
  expect(mockMutate).not.toHaveBeenCalled();
  await fireEvent.press(
    screen.getByRole("button", { name: "Pupil Fixture: PRESENT" }),
  );
  expect(
    screen.getByRole("button", {
      name: "Pupil Fixture: PRESENT",
      selected: true,
    }),
  ).toBeVisible();
  await fireEvent.press(screen.getByRole("button", { name: "Save register" }));
  await waitFor(() =>
    expect(mockMutate).toHaveBeenCalledWith({
      date: expect.any(String),
      records: [{ studentId: "p", status: "PRESENT" }],
    }),
  );
});
test("subject-only teachers cannot mark or bulk-fill a register", async () => {
  mockQuery.mockImplementation((parts: string[]) => ({
    ...baseQuery,
    data:
      parts[0] === "overview"
        ? {
            ...teaching,
            classes: [{ ...teaching.classes[0], isClassTeacher: false }],
          }
        : fixture[parts[0]!],
  }));
  await render(<RegisterScreen />);
  expect(
    screen.getByRole("button", { name: "Mark remaining present" }),
  ).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Pupil Fixture: PRESENT" }),
  ).toBeDisabled();
});
test("a rejected register save keeps changes visibly unsaved", async () => {
  mockMutate.mockRejectedValue(new Error("fixture rejection"));
  await render(<RegisterScreen />);
  await fireEvent.press(
    screen.getByRole("button", { name: "Pupil Fixture: ABSENT" }),
  );
  await fireEvent.press(screen.getByRole("button", { name: "Save register" }));
  await waitFor(() => expect(mockMutate).toHaveBeenCalled());
  expect(
    screen.getByRole("button", {
      name: "Pupil Fixture: ABSENT",
      selected: true,
    }),
  ).toBeVisible();
  expect(screen.getByText(/1 unsaved marks/)).toBeVisible();
});
test("score entry rejects a value above the component maximum", async () => {
  await render(<TeacherScoreEntry />);
  await fireEvent.changeText(
    screen.getByLabelText("Pupil Fixture: Test / 10"),
    "11",
  );
  await fireEvent.press(screen.getByRole("button", { name: "Save marks" }));
  await waitFor(() =>
    // Shown on the row and above the list.
    expect(screen.getAllByText(/outside the allowed range/)).toHaveLength(2),
  );
  expect(mockMutate).not.toHaveBeenCalled();
});
test("report recommendations validate before transport", async () => {
  await render(<TeacherReports />);
  await fireEvent.press(
    screen.getByRole("button", { name: "Submit recommendation" }),
  );
  expect(mockMutate).not.toHaveBeenCalled();
  await fireEvent.changeText(
    screen.getByLabelText("Teacher recommendation"),
    "A constructive recommendation.",
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Submit recommendation" }),
  );
  await waitFor(() =>
    expect(mockMutate).toHaveBeenCalledWith({
      params: { id: "report" },
      request: { remark: "A constructive recommendation." },
    }),
  );
});

test.each([
  TeacherClasses,
  TeacherRoster,
  TeacherTimetable,
  TeacherAssignments,
  TeacherReports,
  TeacherClubs,
])(
  "empty teacher collections display an illustrated empty state",
  async (Component) => {
    mockQuery.mockImplementation((parts: string[]) => ({
      ...baseQuery,
      data:
        parts[0] === "overview"
          ? { teacher: null, term: null, classes: [] }
          : parts[0] === "assignments"
            ? { term: { id: "t", name: "Term" }, assignments: [] }
            : parts[0] === "timetable"
              ? { entries: [] }
              : [],
    }));
    await render(<Component />);
    expect(screen.getAllByText("Nothing here yet").length).toBeGreaterThan(0);
  },
);
test("closed school day disables marking", async () => {
  mockQuery.mockImplementation((parts: string[]) => ({
    ...baseQuery,
    data:
      parts[0] === "calendar"
        ? {
            ...calendar,
            days: [
              {
                date: new Date().toISOString().slice(0, 10),
                label: "School closure",
                isInstructional: false,
              },
            ],
          }
        : fixture[parts[0]!],
  }));
  await render(<RegisterScreen />);
  expect(screen.getByText("School closure")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Pupil Fixture: PRESENT" }),
  ).toBeDisabled();
});
describe("offline register saves", () => {
  beforeEach(() => {
    mockRunMutation = true;
    jest.spyOn(session, "useSession").mockReturnValue({
      subdomain: "school",
      status: "ready",
      activeRole: "teacher",
    } as never);
    jest
      .mocked(mockRegisterQueue.enqueueRegister)
      .mockClear()
      .mockResolvedValue(true);
    jest.mocked(mockRegisterQueue.pendingRegisterCount).mockResolvedValue(0);
  });
  afterEach(() => {
    mockRunMutation = false;
    jest.restoreAllMocks();
  });
  async function markAndSave() {
    await render(<RegisterScreen />);
    await fireEvent.press(
      screen.getByRole("button", { name: "Pupil Fixture: PRESENT" }),
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Save register" }),
    );
    await waitFor(() => expect(mockMutate).toHaveBeenCalled());
  }
  test("an unknown-outcome failure is queued with its idempotency key", async () => {
    jest
      .spyOn(teacherApi, "saveRegister")
      .mockRejectedValue(new TypeError("Network request failed"));
    jest.mocked(mockRegisterQueue.pendingRegisterCount).mockResolvedValue(1);
    await markAndSave();
    await waitFor(() =>
      expect(mockRegisterQueue.enqueueRegister).toHaveBeenCalledWith(
        {
          key: expect.stringMatching(/^[a-f0-9-]{36}$/),
          subdomain: "school",
          batch: {
            date: expect.any(String),
            records: [{ studentId: "p", status: "PRESENT" }],
          },
        },
        expect.any(Number),
        expect.any(Function),
      ),
    );
    expect(await screen.findByText(/saved on this device/)).toBeVisible();
    expect(screen.queryByText(/unsaved marks/)).toBeNull();
    expect(await screen.findByText(/1 register waiting to sync/)).toBeVisible();
  });
  test("a server rejection is never queued", async () => {
    jest
      .spyOn(teacherApi, "saveRegister")
      .mockRejectedValue(new ApiError(403, "School closed", {}));
    await markAndSave();
    expect(mockRegisterQueue.enqueueRegister).not.toHaveBeenCalled();
    expect(screen.getByText(/1 unsaved marks/)).toBeVisible();
  });
  test("a full queue keeps the marks on screen", async () => {
    jest
      .spyOn(teacherApi, "saveRegister")
      .mockRejectedValue(new ApiError(503, "Unavailable", {}));
    jest.mocked(mockRegisterQueue.enqueueRegister).mockResolvedValue(false);
    await markAndSave();
    await waitFor(() =>
      expect(mockRegisterQueue.enqueueRegister).toHaveBeenCalled(),
    );
    expect(screen.getByText(/1 unsaved marks/)).toBeVisible();
  });
  test("a later save waits behind a queued register whose outcome is still unknown", async () => {
    const saveRegister = jest.spyOn(teacherApi, "saveRegister");
    jest
      .mocked(mockRegisterQueue.flushRegisterQueue)
      .mockResolvedValueOnce({ synced: 0, rejected: [], remaining: 1 });
    await markAndSave();
    await waitFor(() =>
      expect(mockRegisterQueue.enqueueRegister).toHaveBeenCalled(),
    );
    expect(saveRegister).not.toHaveBeenCalled();
  });
});

test("submits an assessment with its selected excused pupil after confirmation", async () => {
  const assessment = teacherApi.assessmentSheetSchema.parse(fixture.assessment);
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  try {
    mockQuery.mockImplementation((parts: string[]) => ({
      ...baseQuery,
      data:
        parts[0] === "assessment"
          ? {
              ...assessment,
              canSubmit: true,
              students: assessment.students.map((student) => ({
                ...student,
                marks: [],
                complete: false,
              })),
            }
          : fixture[parts[0]!],
    }));
    await render(<TeacherScoreEntry />);
    expect(screen.getByRole("button", { name: "Submit marks" })).toBeDisabled();
    await fireEvent.press(
      screen.getByRole("button", { name: "Mark absent / excused" }),
    );
    await fireEvent.press(screen.getByRole("button", { name: "Submit marks" }));
    const confirm = alert.mock.calls[0]?.[2]?.find(
      (button) => button.text === "Submit marks",
    );
    expect(confirm?.onPress).toBeDefined();
    await act(async () => {
      confirm?.onPress?.();
    });
    expect(mockMutate).toHaveBeenCalledWith({
      request: {
        classId: "c",
        subjectId: "math",
        templateId: assessment.template?.id,
        excusedStudentIds: [assessment.students[0]?.studentId],
      },
    });
  } finally {
    alert.mockRestore();
  }
});

describe("assessment teaching areas", () => {
  const areas = [
    { id: "area-a", name: "Algebra", code: "ALG", contributionPercent: 60 },
    { id: "area-b", name: "Geometry", code: "GEO", contributionPercent: 40 },
  ];
  const withAreas = (extra: object) => {
    const sheet = teacherApi.assessmentSheetSchema.parse(fixture.assessment);
    mockQuery.mockImplementation((parts: string[]) => ({
      ...baseQuery,
      data:
        parts[0] === "assessment"
          ? { ...sheet, areaOptions: areas, ...extra }
          : fixture[parts[0]!],
    }));
    return sheet;
  };

  test("older servers without teaching areas still parse and show no picker", async () => {
    const sheet = teacherApi.assessmentSheetSchema.parse(fixture.assessment);
    expect(sheet.areaOptions).toEqual([]);
    await render(<TeacherScoreEntry />);
    expect(screen.queryByRole("button", { name: "Teaching area" })).toBeNull();
  });

  test("asks which teaching area to enter and requests it by id", async () => {
    withAreas({
      area: null,
      template: null,
      readOnlyReason: "Choose your teaching area.",
    });
    await render(<TeacherScoreEntry />);
    expect(screen.getByRole("button", { name: "Teaching area" })).toBeTruthy();
    expect(screen.getByText("Choose your teaching area.")).toBeTruthy();
    await fireEvent.press(
      screen.getByRole("button", { name: "Teaching area" }),
    );
    await fireEvent.press(screen.getByText("GEO · 40%"));
    expect(mockQuery).toHaveBeenLastCalledWith([
      "assessment",
      "c",
      "math",
      "",
      "area-b",
    ]);
  });

  test("automatically selects a teacher's only teaching area", async () => {
    mockQuery.mockReset();
    withAreas({ areaOptions: [areas[0]], area: null, template: null });
    await render(<TeacherScoreEntry />);
    await waitFor(() =>
      expect(mockQuery).toHaveBeenLastCalledWith([
        "assessment",
        "c",
        "math",
        "",
        "area-a",
      ]),
    );
  });

  test("submits marks for the chosen teaching area only", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    try {
      const sheet = withAreas({
        area: areas[0],
        canSubmit: true,
        students: [
          {
            studentId: "p",
            name: "Pupil Fixture",
            marks: [],
            percentage: null,
            grade: null,
            complete: false,
          },
        ],
      });
      await render(<TeacherScoreEntry />);
      await fireEvent.press(
        screen.getByRole("button", { name: "Mark absent / excused" }),
      );
      await fireEvent.press(
        screen.getByRole("button", { name: "Submit marks" }),
      );
      const confirm = alert.mock.calls[0]?.[2]?.find(
        (button) => button.text === "Submit marks",
      );
      await act(async () => {
        confirm?.onPress?.();
      });
      expect(mockMutate).toHaveBeenCalledWith({
        request: {
          classId: "c",
          subjectId: "math",
          templateId: sheet.template?.id,
          subjectStrandId: "area-a",
          excusedStudentIds: ["p"],
        },
      });
    } finally {
      alert.mockRestore();
    }
  });
});

test("marking a pupil absent clears saved marks only after confirmation", async () => {
  const sheet = teacherApi.assessmentSheetSchema.parse(fixture.assessment);
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  try {
    mockQuery.mockImplementation((parts: string[]) => ({
      ...baseQuery,
      data:
        parts[0] === "assessment"
          ? {
              ...sheet,
              canSubmit: true,
              students: sheet.students.map((student) => ({
                ...student,
                marks: [{ componentId: "test", occurrenceIndex: 0, marks: 7 }],
              })),
            }
          : fixture[parts[0]!],
    }));
    await render(<TeacherScoreEntry />);
    await fireEvent.press(
      screen.getByRole("button", { name: "Mark absent / excused" }),
    );
    expect(mockMutate).not.toHaveBeenCalled();
    const confirmation = alert.mock.calls[0]?.[2]?.find(
      (action) => action.text === "Clear marks",
    );
    expect(confirmation?.onPress).toBeDefined();
    await act(async () => confirmation?.onPress?.());
    expect(mockMutate).toHaveBeenCalledWith({
      request: {
        classId: "c",
        subjectId: "math",
        templateId: "template",
        termId: "term",
        entries: [
          {
            studentId: "p",
            componentId: "test",
            occurrenceIndex: 0,
            expectedMarks: 7,
            marks: null,
          },
        ],
      },
    });
    expect(
      screen.getByRole("button", { name: "Undo absent / excused" }),
    ).toBeVisible();
  } finally {
    alert.mockRestore();
  }
});

test("bulk marking leaves recorded exceptions alone unless reset is confirmed", async () => {
  const student = (studentId: string, status: string | null) => ({
    studentId,
    name: `Pupil ${studentId}`,
    admissionNo: studentId,
    attendance: status ? { status } : null,
  });
  const rows = [student("a", "ABSENT"), student("b", null)];
  const previous = mockQuery.getMockImplementation()!;
  mockQuery.mockImplementation((parts: string[]) =>
    parts[0] === "register" ? { ...baseQuery, data: rows } : previous(parts),
  );
  await render(<RegisterScreen />);
  await fireEvent.press(
    screen.getByRole("button", { name: "Mark remaining present" }),
  );
  await fireEvent.press(screen.getByRole("button", { name: "Save register" }));
  await waitFor(() =>
    expect(mockMutate).toHaveBeenLastCalledWith({
      date: expect.any(String),
      records: [{ studentId: "b", status: "PRESENT" }],
    }),
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Reset all to present" }),
  );
  await fireEvent.press(screen.getByRole("button", { name: "Reset all" }));
  await fireEvent.press(screen.getByRole("button", { name: "Save register" }));
  await waitFor(() =>
    expect(mockMutate).toHaveBeenLastCalledWith({
      date: expect.any(String),
      records: [
        { studentId: "a", status: "PRESENT" },
        { studentId: "b", status: "PRESENT" },
      ],
    }),
  );
});
