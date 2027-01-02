import { describe, expect, it } from "vitest";
import { canRoleAccessPage, getSchoolNavItem } from "@/lib/school-navigation";
import { quickActions } from "./quick-actions-config";

describe("dashboard quick actions", () => {
  it.each(Object.entries(quickActions))("only offers %s pages that role can open", (role, actions) => {
    for (const [page] of actions) {
      expect(getSchoolNavItem(page), page).toBeDefined();
      expect(canRoleAccessPage(role, page), page).toBe(true);
    }
  });
});
