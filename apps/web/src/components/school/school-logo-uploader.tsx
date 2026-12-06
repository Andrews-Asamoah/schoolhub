import { toast } from "@/components/ui/toaster";
import { confirmAction } from "@/components/ui/confirm-host";
import { InlineError } from "@/components/ui/inline-error";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ImageUp, LoaderCircle, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useSchoolRole } from "@/components/school/school-role-switcher";

const MAX_BYTES = 2 * 1024 * 1024;

/** Upload / replace / remove the school logo (stored in Cloudflare R2 by the API). */
export function SchoolLogoUploader({ logo }: { logo?: string | null }) {
  const { activeRole } = useSchoolRole();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  // A choice that cannot be uploaded (wrong type, too large) is explained here, beside the button.
  const [problem, setProblem] = useState<string | null>(null);
  // A logo whose file cannot be loaded shows the placeholder instead of a broken image.
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [logo]);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["school"] }),
      queryClient.invalidateQueries({ queryKey: ["tenant"] }),
    ]);

  const upload = useMutation({
    meta: { silent: true },
    mutationFn: (file: File) => {
      const body = new FormData();
      body.append("logo", file);
      return apiFetch("/schools/current/logo", { method: "PUT", body });
    },
    onSuccess: async () => {
      toast.success("Logo updated.");
      await refresh();
    },
  });

  const remove = useMutation({
    meta: { silent: true },
    mutationFn: () => apiFetch("/schools/current/logo", { method: "DELETE" }),
    onSuccess: async () => {
      toast.success("Logo removed.");
      await refresh();
    },
  });

  if (activeRole !== "owner" && activeRole !== "admin") return null;

  function onPick(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    upload.reset();
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setProblem("Choose a JPEG, PNG or WebP image.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setProblem(`That image is ${(file.size / 1024 / 1024).toFixed(1)} MB. It must be 2 MB or smaller.`);
      return;
    }
    upload.mutate(file);
  }

  async function onRemove() {
    const ok = await confirmAction({
      title: "Remove the school logo?",
      description: "Report cards, receipts and exports will go without a logo until you upload another.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (ok) remove.mutate();
  }

  const busy = upload.isPending || remove.isPending;

  return (
    <div className="mb-5 flex flex-wrap items-center gap-4 border-b border-border/60 pb-5">
      <div className="flex size-16 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/50">
        {logo && !broken ? (
          <img src={logo} alt="School logo" className="size-full object-contain" onError={() => setBroken(true)} />
        ) : (
          <ImageUp className="size-6 text-muted-foreground/50" />
        )}
      </div>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-foreground">School logo</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">JPEG, PNG or WebP, up to 2 MB.</p>
        <div className="mt-2 flex items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(event) => {
              onPick(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
          >
            {upload.isPending ? <LoaderCircle className="size-3.5 animate-spin" /> : <ImageUp className="size-3.5" />}
            {logo ? "Replace" : "Upload"}
          </button>
          {logo && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onRemove()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-[11px] font-semibold text-muted-foreground hover:bg-muted/50 disabled:opacity-60"
            >
              <Trash2 className="size-3.5" /> Remove
            </button>
          )}
        </div>
        <InlineError variant="text" message={problem} className="mt-2" />
        <InlineError variant="text" error={upload.error ?? remove.error} className="mt-2" />
        {logo && broken && <p className="mt-2 text-[11px] text-muted-foreground">The saved logo could not be loaded. Upload it again if this keeps happening.</p>}
      </div>
    </div>
  );
}
