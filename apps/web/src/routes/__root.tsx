import { lazy, Suspense } from "react";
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

  return (
    <PrivateContextBoundary>
      {DesktopDeviceStatus && <Suspense fallback={null}><DesktopDeviceStatus /></Suspense>}
      <Outlet />
      {/* The desktop app works offline and has its own session rules. */}
      {import.meta.env.VITE_TARGET !== "desktop" && session && <IdleTimeout key={session.session.id} sessionId={session.session.id} />}
    </PrivateContextBoundary>
  );
}
