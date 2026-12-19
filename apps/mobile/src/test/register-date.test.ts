import { registerDate } from "@/features/teacher/register";

const term = { startDate: "2026-09-08T00:00:00.000Z", endDate: "2026-12-11" };

test("a date inside the term is left alone", () => {
  expect(registerDate("2026-10-01", term)).toBe("2026-10-01");
  expect(registerDate("2026-09-08", term)).toBe("2026-09-08");
  expect(registerDate("2026-12-11", term)).toBe("2026-12-11");
});

test("a holiday after the term shows its last day, so the server accepts it", () => {
  expect(registerDate("2026-12-18", term)).toBe("2026-12-11");
});

test("a date before the term shows its first day", () => {
  expect(registerDate("2026-08-30", term)).toBe("2026-09-08");
});

test("without a loaded term the date is unchanged", () => {
  expect(registerDate("2026-12-18", undefined)).toBe("2026-12-18");
  expect(registerDate("2026-12-18", null)).toBe("2026-12-18");
});
