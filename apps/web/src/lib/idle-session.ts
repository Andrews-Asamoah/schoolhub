import { IDLE_TIMEOUT_MS, IDLE_WARNING_MS } from "@schoolhub/shared";

export type IdlePhase = "active" | "warning" | "expired";

/** Worked out from wall-clock time, so it stays right after sleep or a throttled background tab. */
export function idleState(lastActivity: number, now: number): { phase: IdlePhase; secondsLeft: number } {
  const left = IDLE_TIMEOUT_MS - (now - lastActivity);
  return {
    phase: left <= 0 ? "expired" : left <= IDLE_WARNING_MS ? "warning" : "active",
    secondsLeft: Math.max(0, Math.ceil(left / 1000)),
  };
}
