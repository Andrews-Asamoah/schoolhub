import { GraduationCap } from "lucide-react";

export interface SchoolDocumentIdentity {
  name: string;
  code?: string | null;
  logo?: string | null;
  motto?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
}

/** Compact school letterhead reused by reports printed from the browser. */
export function SchoolDocumentHeader({ school, title, detail }: { school?: SchoolDocumentIdentity | null; title: string; detail?: string }) {
  const contacts = [school?.address, school?.phone, school?.email, school?.website].filter(Boolean).join(" · ");
  return (
    <header className="school-document-header flex items-center gap-3 border-b border-border pb-4">
      {school?.logo
        ? <img src={school.logo} alt={`${school.name} logo`} className="size-14 shrink-0 rounded-lg border border-border bg-background object-contain p-1" />
        : <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-primary"><GraduationCap className="size-7" /></span>}
      <div className="min-w-0 flex-1">
        {school?.code && <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary">{school.code}</p>}
        <p className="text-base font-bold text-foreground">{school?.name ?? "School"}</p>
        {contacts && <p className="mt-0.5 text-xs text-muted-foreground">{contacts}</p>}
        {school?.motto && <p className="mt-0.5 text-xs italic text-muted-foreground">{school.motto}</p>}
      </div>
      <div className="text-right">
        <p className="text-xs font-bold uppercase tracking-wide text-primary">{title}</p>
        {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
      </div>
    </header>
  );
}
