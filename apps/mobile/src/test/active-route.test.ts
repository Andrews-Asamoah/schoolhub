import { hrefPath, isActiveRoute } from "@/lib/active-route";

test("group segments and params are resolved to the URL path", () => {
  expect(hrefPath("/(teacher)/teacher-students")).toBe("/teacher-students");
  expect(
    hrefPath({
      pathname: "/(teacher)/teacher-tools/[tool]",
      params: { tool: "announcements" },
    }),
  ).toBe("/teacher-tools/announcements");
});

test("a link is active on its own page and on pages nested under it", () => {
  const students = "/(teacher)/teacher-students" as const;
  expect(isActiveRoute("/teacher-students", students)).toBe(true);
  expect(isActiveRoute("/teacher-students/abc", students)).toBe(true);
  expect(isActiveRoute("/teacher-students-archive", students)).toBe(false);
  expect(isActiveRoute("/teacher-subjects", students)).toBe(false);
});

test("tool links only match their own tool", () => {
  const security = {
    pathname: "/(student)/student-tools/[tool]",
    params: { tool: "security" },
  } as const;
  expect(isActiveRoute("/student-tools/security", security)).toBe(true);
  expect(isActiveRoute("/student-tools/profile", security)).toBe(false);
});
