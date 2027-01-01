import { describe, expect, it } from "vitest";
import { navigationHubs, toNavEntries } from "./navigation-hubs";
import { getSchoolNavGroupsForRole, schoolNavItems } from "./school-navigation";

const roles = ["owner", "admin", "headteacher", "teacher", "accountant", "staff", "student", "guardian"];

describe("navigation hubs", () => {
  it.each(roles)("keeps exactly the pages %s may open", (role) => {
    for (const group of getSchoolNavGroupsForRole(role)) {
      const ids = toNavEntries(group.items).flatMap((entry) => entry.pages.map((page) => page.id));
      expect(ids.sort()).toEqual(group.items.map((item) => item.id).sort());
    }
  });
  it("only names real pages, each in one hub and one sidebar group", () => {
    const ids = navigationHubs.flatMap((hub) => hub.pages);
    expect(new Set(ids).size).toBe(ids.length);
    for (const hub of navigationHubs) {
      const sections = hub.pages.map((id) => schoolNavItems.find((item) => item.id === id)?.section);
      expect(sections).not.toContain(undefined);
      expect(new Set(sections).size).toBe(1);
    }
  });
});
