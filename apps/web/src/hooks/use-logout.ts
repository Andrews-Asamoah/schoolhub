import { sessionPreferences } from "@/lib/browser-storage";
import { clearPrivateSessionPreferences, hasPendingPrivateDrafts } from "@/lib/private-session";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { signOut } from "@/lib/auth-client";

const LOGOUT_NOTICE_KEY = "schoolhub-logout-notice";

export function useLogout() {
  const queryClient=useQueryClient();
  const navigate = useNavigate();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function logout() {
    if (isSigningOut) return;

    setIsSigningOut(true);
    setError(null);

    try {
      if (import.meta.env.VITE_TARGET === "desktop") {
        const { hasUnsavedMarks } = await import("./use-mark-draft");
        if (hasUnsavedMarks() || hasPendingPrivateDrafts()) {
          setError("Save or discard your pending marks in Assessments before signing out.");
          setIsSigningOut(false);
          return;
        }
      }
      const result = await signOut();
      if (result.error) {
        setError(result.error.message ?? "Could not sign out. Please try again.");
        setIsSigningOut(false);
        return;
      }

      // Cancel in-flight reads before removing private data from the shared cache.
      await queryClient.cancelQueries();
      queryClient.clear();
      clearPrivateSessionPreferences();
      window.dispatchEvent(new Event("schoolhub-role-change"));
      sessionPreferences.setItem(
        LOGOUT_NOTICE_KEY,
        "You have been logged out successfully.",
      );
      await navigate({ to: "/login", replace: true });
    } catch {
      setError("Could not sign out. Please try again.");
      setIsSigningOut(false);
    }
  }

  return { error, isSigningOut, logout };
}

/** Shown once on the sign-in page. */
export function setLogoutNotice(message: string) {
  sessionPreferences.setItem(LOGOUT_NOTICE_KEY, message);
}

export function consumeLogoutNotice() {
  const message = sessionPreferences.getItem(LOGOUT_NOTICE_KEY);
  if (message) {
    sessionPreferences.removeItem(LOGOUT_NOTICE_KEY);
  }
  return message;
}
