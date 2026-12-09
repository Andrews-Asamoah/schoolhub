import { createFileRoute } from "@tanstack/react-router";
import { useSession } from "@/lib/auth-client";
import { signedInDestination } from "@/lib/sign-in-outcome";
import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";

/**
 * Index route — smart redirect based on session role (see signedInDestination).
 * superAdmin → /admin/dashboard
 * logged in  → /dashboard
 * no session → /login, which also explains an account it cannot place
 */
export const Route = createFileRoute("/")({
  component: IndexRedirect,
});

function IndexRedirect() {
  const { data: session, isPending } = useSession();
  const navigate = useNavigate();

  useEffect(() => {
    if (isPending) return;
    if (!session?.user) {
      void navigate({ to: "/login" });
      return;
    }
    const destination = signedInDestination(session.user);
    // An account that cannot be placed goes to the sign-in page, which says why.
    void navigate({ to: destination.kind === "route" ? destination.to : "/login" });
  }, [session, isPending, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span className="size-2 animate-pulse rounded-full bg-primary" />
        Redirecting…
      </div>
    </div>
  );
}
