import { Camera, ImagePlus, LoaderCircle, Undo2, UserRound } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import { PROFILE_PHOTO_TYPES, checkProfilePhoto, prepareProfilePhoto } from "@/lib/profile-photo";

export async function uploadPersonPhoto(kind: "teacher" | "student", id: string, file: File) {
  const body = new FormData();
  body.append("avatar", file);
  return apiFetch(`/schools/current/photos/${kind}/${id}`, { method: "PUT", body });
}

interface PersonPhotoPickerProps {
  /** The newly chosen photo, ready to upload. */
  file: File | null;
  onChange: (file: File | null) => void;
  /** The photo already on file, shown until a new one is chosen. */
  currentImage?: string | null;
}

/**
 * Round photo with click-or-drop upload. Large photos are resized in the browser, so
 * a straight-from-the-phone picture works and uploads quickly.
 */
export function PersonPhotoPicker({ file, onChange, currentImage }: PersonPhotoPickerProps) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [currentFailed, setCurrentFailed] = useState(false);

  useEffect(() => {
    if (!file) { setPreview(undefined); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => setCurrentFailed(false), [currentImage]);

  async function choose(selected: File | undefined) {
    if (!selected) return;
    const problem = checkProfilePhoto(selected);
    if (problem) { setError(problem); return; }
    setError("");
    setBusy(true);
    try {
      onChange(await prepareProfilePhoto(selected));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That photo could not be used.");
    } finally {
      setBusy(false);
    }
  }

  const shown = preview ?? (currentImage && !currentFailed ? currentImage : undefined);
  const status = file ? "New photo · saved when you save" : shown ? "Current photo" : "No photo yet";

  return (
    <div
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        void choose(event.dataTransfer.files[0]);
      }}
      className={cn(
        "flex items-center gap-4 rounded-xl border border-dashed p-4 transition-colors",
        dragging ? "border-primary bg-primary/5" : "border-border bg-muted/30",
      )}
    >
      <button
        type="button"
        onClick={() => input.current?.click()}
        aria-label={shown ? "Change profile photo" : "Add profile photo"}
        className="group relative size-24 shrink-0 overflow-hidden rounded-full bg-muted ring-2 ring-border ring-offset-2 ring-offset-card transition hover:ring-primary focus-visible:outline-none focus-visible:ring-primary"
      >
        {shown ? (
          <img
            src={shown}
            alt={file ? "Selected profile photo" : "Current profile photo"}
            onError={() => { if (!preview) setCurrentFailed(true); }}
            className="size-full object-cover object-top"
          />
        ) : (
          <span className="flex size-full items-center justify-center text-muted-foreground">
            <UserRound className="size-10" aria-hidden="true" />
          </span>
        )}
        <span className={cn(
          "absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-overlay text-xs font-semibold text-primary-foreground transition-opacity",
          busy ? "opacity-100" : "opacity-0 [@media(hover:none)]:opacity-100 group-hover:opacity-100 group-focus-visible:opacity-100",
        )}>
          {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden="true" /> : <Camera className="size-5" aria-hidden="true" />}
          {busy ? "Preparing…" : shown ? "Change" : "Add"}
        </span>
      </button>

      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <label htmlFor={inputId} className="text-sm font-semibold text-foreground">Profile photo</label>
          <p className="text-xs text-muted-foreground">
            Drop a photo here or choose one. JPG, PNG or WebP. Large photos are resized for you.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            <ImagePlus className="size-3.5" aria-hidden="true" />
            {shown ? "Replace photo" : "Upload photo"}
          </Button>
          {file && (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setError(""); onChange(null); }}>
              <Undo2 className="size-3.5" aria-hidden="true" />
              Undo
            </Button>
          )}
          <span className={cn("text-xs", file ? "font-semibold text-primary" : "text-muted-foreground")}>{status}</span>
        </div>
        {error && <p role="alert" className="text-xs font-medium text-destructive">{error}</p>}
      </div>

      <input
        ref={input}
        id={inputId}
        type="file"
        accept={PROFILE_PHOTO_TYPES.join(",")}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const selected = event.target.files?.[0];
          event.target.value = "";
          void choose(selected);
        }}
      />
    </div>
  );
}
