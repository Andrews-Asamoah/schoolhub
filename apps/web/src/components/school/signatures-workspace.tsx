import { toast } from "@/components/ui/toaster";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ImagePlus, LoaderCircle, Trash2, UploadCloud, UserRoundPen } from "lucide-react";
import { apiBlob, apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import { confirmAction } from "@/components/ui/confirm-host";
import { QueryError } from "@/components/ui/query-error";

type Person = {
  id: string;
  teacherId?: string;
  staffNumber?: string | null;
  staffType?: string;
  firstName?: string | null;
  lastName?: string | null;
  profile?: {
    firstName?: string | null;
    lastName?: string | null;
    signatureUrl?: string | null;
    user?: { email?: string | null } | null;
  } | null;
};
type ListResponse = { data: Person[] };
type PersonKind = "teacher" | "staff";
const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024;
const SIGNATURE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50";
const personName = (person: Person) => [person.profile?.firstName ?? person.firstName, person.profile?.lastName ?? person.lastName].filter(Boolean).join(" ").trim() || person.teacherId || person.staffNumber || "Staff member";

/** The server returns at most 100 people at a time, so follow every page. */
async function fetchEveryone(kind: "teachers" | "staff"): Promise<ListResponse> {
  const first = await apiFetch<ListResponse>(`/people/${kind}?page=1&limit=100&active=true`);
  const all = [...first.data];
  for (let page = 2, last = first.data.length; last === 100; page++) {
    const next = await apiFetch<ListResponse>(`/people/${kind}?page=${page}&limit=100&active=true`);
    all.push(...next.data);
    last = next.data.length;
  }
  return { ...first, data: all };
}

export function SignaturesWorkspace() {
  const client = useQueryClient();
  const [kind, setKind] = useState<PersonKind>("teacher");

  // The card a file is currently being dragged over, so it can light up as a drop target.
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [uploadingKeys, setUploadingKeys] = useState<Set<string>>(() => new Set());
  const signatureKey = (personKind: PersonKind, personId: string) => personKind + ":" + personId;
  const teachersQuery = useQuery({
    queryKey: ["people", "teachers", "signatures"],
    queryFn: () => fetchEveryone("teachers"),
    retry: false,
  });
  const staffQuery = useQuery({
    queryKey: ["people", "staff", "signatures"],
    queryFn: () => fetchEveryone("staff"),
    retry: false,
  });
  const upload = useMutation({
    mutationFn: async ({ person, file, personKind }: { person: Person; file: File; personKind: PersonKind }) => {
      const form = new FormData();
      form.append("signature", file);
      return apiFetch<{ signatureUrl: string }>("/schools/current/signatures/" + personKind + "/" + person.id, { method: "PUT", body: form });
    },
    onMutate: ({ person, personKind }) => {
      const key = signatureKey(personKind, person.id);
      setUploadingKeys((current) => new Set(current).add(key));
    },
    onSuccess: async () => {
      toast.success("Signature uploaded to Cloudflare R2 and linked to the staff profile.");
      await Promise.all([
        client.invalidateQueries({ queryKey: ["people", "teachers"] }),
        client.invalidateQueries({ queryKey: ["people", "staff"] }),
        client.invalidateQueries({ queryKey: ["people", "teachers", "signatures"] }),
        client.invalidateQueries({ queryKey: ["people", "staff", "signatures"] }),
      ]);
    },
    onError: (error: Error) => toast.error(error.message),
    onSettled: (_data, _error, variables) => {
      const key = signatureKey(variables.personKind, variables.person.id);
      setUploadingKeys((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    },
  });
  const remove = useMutation({
    mutationFn: (person: Person) => apiFetch<{ signatureUrl: null }>("/schools/current/signatures/" + kind + "/" + person.id, { method: "DELETE" }),
    onSuccess: async () => {
      toast.success("Signature removed from the staff profile.");
      await Promise.all([
        client.invalidateQueries({ queryKey: ["people", "teachers"] }),
        client.invalidateQueries({ queryKey: ["people", "staff"] }),
        client.invalidateQueries({ queryKey: ["people", "teachers", "signatures"] }),
        client.invalidateQueries({ queryKey: ["people", "staff", "signatures"] }),
      ]);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  /** Shared by the file picker and drag and drop. A dropped file skips the picker's `accept` filter, so it is checked here. */
  function chooseFile(person: Person, file: File | undefined) {
    if (!file) return;
    if (!SIGNATURE_TYPES.includes(file.type)) { toast.error("Choose a PNG, JPEG or WebP image."); return; }
    if (file.size > MAX_SIGNATURE_BYTES) { toast.error("Choose an image no larger than 2 MB."); return; }

    upload.mutate({ person, file, personKind: kind });
  }

  const query = kind === "teacher" ? teachersQuery : staffQuery;
  const people = query.data?.data ?? [];

  return (
    <div className="mx-auto w-full min-w-0 max-w-screen-2xl space-y-6">
      <QueryError query={staffQuery} what="Staff" />
      <QueryError query={teachersQuery} what="Teachers" />
      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">School administration</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">Staff signatures</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Upload authorised signatures for teachers, accountants, the headteacher and other staff members. Images are validated on the server, stored in your school's Cloudflare R2 folder, and linked to each person's profile for reuse in supported forms and printouts.</p>
      </section>



      <section className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3"><div className="rounded-xl bg-primary/10 p-2 text-primary"><UserRoundPen className="size-5" /></div><div><h2 className="font-semibold">Choose a staff group</h2><p className="mt-1 text-sm text-muted-foreground">Only active school records are listed.</p></div></div>
          <div className="flex gap-2"><button type="button" className={cn("rounded-xl px-4 py-2 text-sm font-semibold", kind === "teacher" ? "bg-primary text-primary-foreground" : "border border-border bg-card")} onClick={() => { setKind("teacher");  }}>Teachers</button><button type="button" className={cn("rounded-xl px-4 py-2 text-sm font-semibold", kind === "staff" ? "bg-primary text-primary-foreground" : "border border-border bg-card")} onClick={() => { setKind("staff");  }}>Staff & administration</button></div>
        </div>
      </section>

      {query.isPending ? <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card p-12 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> Loading staff records…</div>
      : query.error ? <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{query.error.message}</div>
      : people.length === 0 ? <div className="rounded-2xl border border-dashed border-border p-10 text-center"><UserRoundPen className="mx-auto size-8 text-muted-foreground" /><h3 className="mt-3 font-semibold">No active records found</h3><p className="mt-1 text-sm text-muted-foreground">Add the person under People first, then return here to upload their signature.</p></div>
      : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{people.map((person) => {
        const signatureUrl = person.profile?.signatureUrl;
        const inputId = "signature-" + kind + "-" + person.id;
        const isUploading = uploadingKeys.has(signatureKey(kind, person.id));
        const dropKey = signatureKey(kind, person.id);
        const dragging = dragOverKey === dropKey && !isUploading;
        return <article key={person.id} className="flex min-w-0 flex-col rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-start gap-3"><div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><UserRoundPen className="size-5" /></div><div className="min-w-0 flex-1"><h3 className="truncate font-semibold">{personName(person)}</h3><p className="truncate text-xs text-muted-foreground">{person.profile?.user?.email || person.staffType || person.staffNumber || person.teacherId || (kind === "teacher" ? "Teacher" : "Staff member")}</p></div>{signatureUrl && <CheckCircle2 className="size-5 shrink-0 text-success" aria-label="Signature uploaded" />}</div>
          <div
            onDragOver={(event) => { if (isUploading || !event.dataTransfer.types.includes("Files")) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setDragOverKey(dropKey); }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOverKey((current) => (current === dropKey ? null : current)); }}
            onDrop={(event) => { event.preventDefault(); setDragOverKey(null); if (isUploading) return; const files = event.dataTransfer.files; if (files.length > 1) { toast.error("Drop one image at a time."); return; } chooseFile(person, files[0]); }}
            className={cn("relative mt-4 flex h-32 items-center justify-center overflow-hidden rounded-xl border border-dashed p-3 transition-colors", dragging ? "border-primary bg-primary/10" : "border-border bg-muted/30")}
          >{dragging && <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 bg-primary/10 text-sm font-semibold text-primary"><UploadCloud className="size-5" /> Drop to {signatureUrl ? "replace" : "upload"}</div>}{signatureUrl ? <PrivateSignature key={signatureUrl + person.id} path={"/schools/current/signatures/" + kind + "/" + person.id} name={personName(person)} version={kind === "teacher" ? teachersQuery.dataUpdatedAt : staffQuery.dataUpdatedAt} /> : <div className="text-center text-muted-foreground"><ImagePlus className="mx-auto size-6" /><p className="mt-2 text-xs">No signature uploaded</p><p className="text-xs">Drop an image here</p></div>}</div>
          <div className="mt-4 flex flex-wrap gap-2">
            <label htmlFor={inputId} className={cn(button, "cursor-pointer")}>{isUploading ? <LoaderCircle className="size-4 animate-spin" /> : <UploadCloud className="size-4" />}{isUploading ? "Uploading…" : signatureUrl ? "Replace signature" : "Upload signature"}</label>
            <input id={inputId} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={isUploading} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; chooseFile(person, file); }} />
            {signatureUrl && <button type="button" className={button} disabled={remove.isPending} onClick={() => { void confirmAction({ title: "Remove signature?", description: "Remove the stored signature for " + personName(person) + "?", confirmLabel: "Remove", danger: true }).then((ok) => { if (ok) remove.mutate(person); }); }}><Trash2 className="size-4" /> Remove</button>}
          </div>
          <p className="mt-3 text-xs leading-5 text-muted-foreground">PNG, JPEG or WebP · maximum 2 MB · drag an image onto the box above or use the button</p>
        </article>;
      })}</div>}
      <p className="text-xs leading-5 text-muted-foreground">Signatures are stored under this school's isolated Cloudflare R2 prefix. Uploading a signature makes it available on the person's profile; individual forms and printouts must explicitly render that profile signature when they support it.</p>
    </div>
  );
}

function PrivateSignature({ path, name, version }: { path: string; name: string; version: number }) {
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    setImage(null); setError("");
    void apiBlob(path).then(blob => {
      if (cancelled) return;
      url = URL.createObjectURL(blob); setImage(url);
    }).catch((error: Error) => { if (!cancelled) setError(error.message); });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [path, version]);
  return error ? <p role="alert" className="text-xs text-destructive">{error}</p> : image ? <img src={image} alt={"Signature of " + name} className="max-h-full max-w-full object-contain" /> : <LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-label="Loading signature" />;
}
