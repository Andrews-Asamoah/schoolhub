import { IDLE_HEARTBEAT_MS, IDLE_TIMEOUT_MS, IDLE_WARNING_MS } from "@schoolhub/shared";
import { LogOut, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { setLogoutNotice } from "@/hooks/use-logout";
import { ApiError, apiFetch } from "@/lib/api";
import { signOut } from "@/lib/auth-client";
import { localPreferences } from "@/lib/browser-storage";
import { idleState } from "@/lib/idle-session";
import { clearPrivateSessionPreferences, hasPendingPrivateDrafts } from "@/lib/private-session";

const KEY = "schoolhub-idle";
const RING = 2 * Math.PI * 52;
type Shared = { session: string; at: number; ended?: boolean };
type View = { kind: "active" } | { kind: "warning"; seconds: number } | { kind: "ending"; failed: boolean };

/** Shared by every tab: activity in one keeps all of them signed in. */
function read(session: string): Shared | null {
  try {
    const value = JSON.parse(localPreferences.getItem(KEY) ?? "null") as Shared | null;
    return value?.session === session && Number.isFinite(value.at) ? value : null;
  } catch {
    return null;
  }
}
const write = (value: Shared) => localPreferences.setItem(KEY, JSON.stringify(value));

export function IdleTimeout({ sessionId }: { sessionId: string }) {
  const [view, setView] = useState<View>({ kind: "active" });
  const ending = useRef(false);
  const lastPing = useRef(0);

  const end = useCallback(async (idle: boolean) => {
    ending.current = true;
    setView({ kind: "ending", failed: false });
    write({ session: sessionId, at: 0, ended: true });
    try {
      const result = await signOut();
      if (result.error) throw new Error(result.error.message);
    } catch {
      // Fail closed: the screen stays covered until sign-out succeeds.
      setView({ kind: "ending", failed: true });
      return;
    }
    clearPrivateSessionPreferences();
    setLogoutNotice(idle ? `You were signed out after ${IDLE_TIMEOUT_MS / 60_000} minutes of inactivity.` : "You have been logged out successfully.");
    // A full load drops everything still held in memory.
    const school = new URLSearchParams(window.location.search).get("school");
    window.location.replace(school ? `/login?school=${encodeURIComponent(school)}` : "/login");
  }, [sessionId]);

  const ping = useCallback((force = false) => {
    if (!force && Date.now() - lastPing.current < IDLE_HEARTBEAT_MS) return;
    lastPing.current = Date.now();
    void apiFetch("/session/activity", { method: "POST" }).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 401) void end(true);
      else lastPing.current = 0; // Offline or a passing fault: try again on the next activity.
    });
  }, [end]);

  const stay = useCallback(() => {
    write({ session: sessionId, at: Date.now() });
    setView({ kind: "active" });
    ping(true);
  }, [sessionId, ping]);

  useEffect(() => {
    const check = () => {
      if (ending.current) return;
      const shared = read(sessionId);
      if (!shared) return write({ session: sessionId, at: Date.now() });
      const { phase, secondsLeft } = idleState(shared.at, Date.now());
      if (shared.ended || phase === "expired") void end(true);
      else setView(phase === "warning" ? { kind: "warning", seconds: secondsLeft } : { kind: "active" });
    };
    const activity = () => {
      const shared = read(sessionId);
      // Check before recording, so waking a sleeping laptop cannot revive an expired session.
      // Once the warning shows, only its buttons count.
      if (ending.current || !shared || shared.ended || idleState(shared.at, Date.now()).phase !== "active") return check();
      if (Date.now() - shared.at < 5_000) return;
      write({ session: sessionId, at: Date.now() });
      ping();
    };

    check();
    const opened = read(sessionId);
    if (opened && !opened.ended && idleState(opened.at, Date.now()).phase === "active") ping(true);

    const events = ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "touchstart"] as const;
    const options = { capture: true, passive: true };
    events.forEach((name) => window.addEventListener(name, activity, options));
    window.addEventListener("storage", check);
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, 1_000);
    return () => {
      events.forEach((name) => window.removeEventListener(name, activity, options));
      window.removeEventListener("storage", check);
      document.removeEventListener("visibilitychange", check);
      window.clearInterval(timer);
    };
  }, [sessionId, ping, end]);

  if (view.kind === "active") return null;
  return <IdleDialog view={view} onStay={stay} onLogout={() => void end(false)} onRetry={() => void end(true)} />;
}

function IdleDialog({ view, onStay, onLogout, onRetry }: { view: Exclude<View, { kind: "active" }>; onStay: () => void; onLogout: () => void; onRetry: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // The native modal sits in the top layer, above any other open dialog, and keeps focus inside.
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const seconds = view.kind === "warning" ? view.seconds : 0;
  const urgent = seconds <= 10;
  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby="idle-title"
      aria-describedby="idle-description"
      onCancel={(event) => {
        event.preventDefault();
        if (view.kind === "warning") onStay();
      }}
      className="pointer-events-auto m-auto w-[min(92vw,24rem)] rounded-3xl border border-border bg-card p-0 text-center text-card-foreground shadow-2xl backdrop:bg-overlay backdrop:backdrop-blur-sm"
    >
      {view.kind === "warning" ? (
        <div className="p-6 sm:p-8">
          <div className={`relative mx-auto size-32 ${urgent ? "text-destructive" : "text-primary"}`} aria-hidden="true">
            <svg viewBox="0 0 120 120" className="size-full -rotate-90">
              <circle cx="60" cy="60" r="52" fill="none" stroke="currentColor" strokeWidth="8" className="opacity-15" />
              <circle cx="60" cy="60" r="52" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeDasharray={RING} strokeDashoffset={RING * (1 - seconds / (IDLE_WARNING_MS / 1000))} className="transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none" />
            </svg>
            <span className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-4xl font-bold tabular-nums">{seconds}</span>
              <span className="text-[11px] font-medium text-muted-foreground">seconds</span>
            </span>
          </div>
          <h2 id="idle-title" className="mt-5 text-lg font-bold">Are you still there?</h2>
          <p id="idle-description" className="mt-2 text-sm leading-6 text-muted-foreground">
            For your security, you will be signed out because there has been no activity for a while.
            {hasPendingPrivateDrafts() && " Unsaved marks will be lost."}
          </p>
          {/* Spoken at two moments only, so a screen reader is not interrupted every second. */}
          <p className="sr-only" aria-live="assertive">{urgent ? "10 seconds left before sign-out." : "You will be signed out in 30 seconds."}</p>
          <div className="mt-6 grid gap-2">
            <Button type="button" autoFocus onClick={onStay}>Stay signed in</Button>
            <Button type="button" variant="outline" onClick={onLogout}><LogOut className="size-4" /> Log out now</Button>
          </div>
        </div>
      ) : (
        <div className="p-8">
          <ShieldAlert className="mx-auto size-10 text-primary" aria-hidden="true" />
          <h2 id="idle-title" className="mt-4 text-lg font-bold">{view.failed ? "Could not sign you out" : "Signing you out…"}</h2>
          <p id="idle-description" role="status" className="mt-2 text-sm text-muted-foreground">{view.failed ? "Check your connection and try again." : "Keeping your account safe."}</p>
          {view.failed && <Button type="button" className="mt-6 w-full" onClick={onRetry}>Try again</Button>}
        </div>
      )}
    </dialog>
  );
}
