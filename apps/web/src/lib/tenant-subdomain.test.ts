import { describe, expect, it } from "vitest";
import { resolveTenantSubdomain } from "./tenant-subdomain";
import { parseRootDomains } from "./tenant-subdomain-resolution";

describe("tenant resolution for branding and API headers", () => {
  it.each(["127.0.0.1", "192.168.1.10", "[::1]", "localhost", "schoolhub.gh"])(
    "treats %s as a central host", (host) => expect(resolveTenantSubdomain(host)).toBeNull(),
  );
  it.each(["www", "app", "api", "admin", "staging", "demo", "mail", "docs"])(
    "reserves %s in both URLs and overrides", (name) => {
      expect(resolveTenantSubdomain(`${name}.schoolhub.gh`)).toBeNull();
      expect(resolveTenantSubdomain("localhost", `?school=${name}`)).toBeNull();
    },
  );
  it("resolves school hosts and explicit local overrides", () => {
    expect(resolveTenantSubdomain("Wesley.localhost")).toBe("wesley");
    expect(resolveTenantSubdomain("wesley.schoolhub.gh")).toBe("wesley");
    expect(resolveTenantSubdomain("127.0.0.1", "?school=%20Wesley%20")).toBe("wesley");
    expect(resolveTenantSubdomain("localhost", "?subdomain=heavens-dew")).toBe("heavens-dew");
    expect(resolveTenantSubdomain("localhost", "?school=bad/name")).toBeNull();
  });
});

describe("shared free hosts", () => {
  it("does not read a school from a host that is not a configured root", () => {
    expect(resolveTenantSubdomain("mysite.netlify.app")).toBe("mysite");
    expect(resolveTenantSubdomain("mysite.netlify.app", "", { rootDomains: [] })).toBeNull();
    expect(resolveTenantSubdomain("mysite.netlify.app", "", { rootDomains: ["schoolhub.gh"] })).toBeNull();
  });
  it("still reads schools from configured roots, one label deep", () => {
    const rootDomains = ["schoolhub.gh"];
    expect(resolveTenantSubdomain("wesley.schoolhub.gh", "", { rootDomains })).toBe("wesley");
    expect(resolveTenantSubdomain("a.b.schoolhub.gh", "", { rootDomains })).toBeNull();
    expect(resolveTenantSubdomain("app.schoolhub.gh", "", { rootDomains })).toBeNull();
  });
  it("uses the school chosen earlier in the tab, but a link or host wins", () => {
    const options = { rootDomains: [], remembered: " Wesley " };
    expect(resolveTenantSubdomain("mysite.netlify.app", "", options)).toBe("wesley");
    expect(resolveTenantSubdomain("mysite.netlify.app", "?school=other", options)).toBe("other");
    expect(resolveTenantSubdomain("mysite.netlify.app", "", { rootDomains: [], remembered: "admin" })).toBeNull();
  });
  it("parses the build setting", () => {
    expect(parseRootDomains(undefined)).toBeNull();
    expect(parseRootDomains("")).toBeNull();
    expect(parseRootDomains("none")).toEqual([]);
    expect(parseRootDomains(" SchoolHub.gh , none ,schoolhub.app")).toEqual(["schoolhub.gh", "schoolhub.app"]);
  });
});
