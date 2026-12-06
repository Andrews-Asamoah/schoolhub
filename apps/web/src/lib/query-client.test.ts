import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import { queryErrorToast } from "./query-client";

const query = (data: unknown, meta?: { silent?: boolean }) => ({ state: { data }, meta });

describe("queryErrorToast", () => {
  it("stays quiet when the first load failed, because the screen shows that itself", () => {
    expect(queryErrorToast(new Error("boom"), query(undefined), true)).toBeNull();
  });
  it("tells the person when a refresh fails while older data is still on screen", () => {
    expect(queryErrorToast(new Error("Server busy."), query([1]), true)).toBe("Could not refresh this page. Server busy.");
  });
  it("stays quiet for a query that opted out", () => {
    expect(queryErrorToast(new Error("x"), query([1], { silent: true }), true)).toBeNull();
  });
  it("stays quiet while offline, when every refresh would fail", () => {
    expect(queryErrorToast(new Error("x"), query([1]), false)).toBeNull();
  });
  it("leaves an expired session to the redirect", () => {
    expect(queryErrorToast(new ApiError(401, "Unauthorised", null), query([1]), true)).toBeNull();
  });
});
