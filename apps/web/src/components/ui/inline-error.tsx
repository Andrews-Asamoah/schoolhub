import { CircleAlert } from "lucide-react";
import { errorText } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * The one way a screen shows an error next to the thing that failed: a form that could not be
 * saved, or a list that could not be loaded. Pass the error itself, or a message you already have.
 * It renders nothing when there is no error, so it can sit permanently under a form.
 *
 * Failures of one-click actions (a toggle, a delete) belong in a toast instead, and a mutation that
 * renders one of these must set `meta: { silent: true }` so the same error is not toasted as well.
 */
export function InlineError({
  error,
  message,
  variant = "box",
  className,
  id,
}: {
  error?: unknown;
  message?: string | null;
  /** "box" for a notice under a form or in place of content; "text" for a short line under a field. */
  variant?: "box" | "text";
  className?: string;
  id?: string;
}) {
  const text = message ?? (error ? errorText(error) : null);
  if (!text) return null;
  return (
    <p
      id={id}
      role="alert"
      className={cn(
        variant === "box"
          ? "flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          : "text-xs text-destructive",
        className,
      )}
    >
      {variant === "box" && <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />}
      <span className="min-w-0 break-words">{text}</span>
    </p>
  );
}
