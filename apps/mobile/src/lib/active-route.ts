import type { Href } from "expo-router";

/** The URL path a route href resolves to, with `(group)` segments removed. */
export function hrefPath(href: Href): string {
  const raw =
    typeof href === "string"
      ? href
      : href.pathname.replace(/\[(\w+)\]/g, (_, key: string) =>
          String(href.params?.[key] ?? ""),
        );
  const path = raw.split(/[?#]/)[0]!.replace(/\/\([^/)]*\)/g, "");
  return path.replace(/\/$/, "") || "/";
}

/** True on the page itself and on pages nested under it. */
export function isActiveRoute(pathname: string, href: Href): boolean {
  const target = hrefPath(href);
  const current = pathname.replace(/\/$/, "") || "/";
  return current === target || current.startsWith(`${target}/`);
}
