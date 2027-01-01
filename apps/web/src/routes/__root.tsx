import { lazy, Suspense, useEffect } from "react";
import { createRootRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { IdleTimeout } from "@/components/auth/idle-timeout";
import { PrivateContextBoundary } from "@/components/auth/private-context-boundary";
import { usePasswordChangeGate } from "@/hooks/use-password-gate";
import { useSession } from "@/lib/auth-client";

const DesktopDeviceStatus = import.meta.env.VITE_TARGET === "desktop"
  ? lazy(() => import("@/lib/platform/desktop/device-status")) : null;

/** Root route outlet; feature routes own their page layouts. */
export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  const { data: session, isPending } = useSession();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // One place guards every screen: a temporary password must be replaced first.
  const onChangePasswordPage = ["/change-password", "/forgot-password", "/reset-password"].includes(pathname);
  usePasswordChangeGate(
    onChangePasswordPage ? null : session?.user,
    isPending,
  );

  // Distinct titles make tabs, history and screen-reader announcements usable.
  useEffect(() => {
    const words = (pathname.split("/").filter(Boolean).find((part, index) => index > 0 || part !== "admin") ?? "").replaceAll("-", " ");
    document.title = words ? `${words[0]!.toUpperCase()}${words.slice(1)} · SchuleHub` : "SchuleHub";
  }, [pathname]);

  return (
    <PrivateContextBoundary>
      <a href="#app-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground">Skip to content</a>
      {DesktopDeviceStatus && <Suspense fallback={null}><DesktopDeviceStatus /></Suspense>}
      <div id="app-content" tabIndex={-1} className="outline-none">
        <Outlet />
      </div>
      {/* The desktop app works offline and has its own session rules. */}
      {import.meta.env.VITE_TARGET !== "desktop" && session && <IdleTimeout key={session.session.id} sessionId={session.session.id} />}
    </PrivateContextBoundary>
  );
}
