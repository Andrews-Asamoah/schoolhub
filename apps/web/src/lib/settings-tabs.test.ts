import { describe, expect, it } from "vitest";
import { canManageSchoolSettings, settingsTabFromHash, settingsTabsFor } from "./settings-tabs";
import { deliveryRefetchInterval, hasInFlightDelivery } from "./delivery-history";

describe("settingsTabsFor", () => {
  it("gives owners and admins every section", () => {
    for (const role of ["owner", "admin"]) expect(settingsTabsFor(role).map((tab) => tab.id)).toEqual(["profile", "notifications", "history", "devices"]);
  });
  it("gives everyone else only their own sections, never the devices list", () => {
    for (const role of ["headteacher", "teacher", null, undefined]) {
      expect(settingsTabsFor(role).map((tab) => tab.id)).toEqual(["profile", "notifications", "history"]);
    }
  });
  it("labels the personal sections as personal", () => {
    expect(settingsTabsFor("headteacher")[1]!.label).toBe("My notifications");
  });
  it("matches the API: only owners and admins manage school delivery", () => {
    expect(canManageSchoolSettings("headteacher")).toBe(false);
    expect(canManageSchoolSettings("admin")).toBe(true);
  });
});

describe("settingsTabFromHash", () => {
  const tabs = settingsTabsFor("admin");
  it("follows a link to a section", () => {
    expect(settingsTabFromHash("#notifications", tabs)).toBe("notifications");
    expect(settingsTabFromHash("devices", tabs)).toBe("devices");
  });
  it("falls back to the first section for an unknown or unavailable one", () => {
    expect(settingsTabFromHash("", tabs)).toBe("profile");
    expect(settingsTabFromHash("#nonsense", tabs)).toBe("profile");
    expect(settingsTabFromHash("#devices", settingsTabsFor("teacher"))).toBe("profile");
  });
});

describe("delivery polling", () => {
  it("polls only while something is still being sent", () => {
    expect(deliveryRefetchInterval([{ status: "DELIVERED" }, { status: "SENDING" }])).toBe(15_000);
    expect(deliveryRefetchInterval([{ status: "PENDING" }])).toBe(15_000);
  });
  it("stops once everything has settled or there is nothing yet", () => {
    expect(deliveryRefetchInterval([{ status: "DELIVERED" }, { status: "FAILED" }, { status: "DEAD" }])).toBe(false);
    expect(deliveryRefetchInterval([])).toBe(false);
    expect(deliveryRefetchInterval(undefined)).toBe(false);
    expect(hasInFlightDelivery(undefined)).toBe(false);
  });
});
