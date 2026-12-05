import { useState } from "react";
import { AssessmentEntryWorkspace } from "@/components/school/assessment-entry-workspace";
import { AssessmentSetupWorkspace } from "@/components/school/assessment-setup";
import { ReportPublicationWorkspace } from "@/components/school/report-publication-workspace";
import { cn } from "@/lib/utils";
import { nextTabIndex } from "@/lib/tabs";

const tabs = [
  { id: "marks", label: "Enter marks" },
  { id: "setup", label: "Assessment setup" },
  { id: "reports", label: "Reports & publication" },
] as const;

export function AssessmentsAdmin() {
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("marks");
  const [setupSubjectCode, setSetupSubjectCode] = useState<string>();
  const openSetup = (subjectCode?: string) => {
    setSetupSubjectCode(subjectCode);
    setTab("setup");
  };
  const select = (id: (typeof tabs)[number]["id"]) => {
    if (id !== "setup") setSetupSubjectCode(undefined);
    setTab(id);
  };
  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Assessments"
        className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-2xl border border-border/80 bg-card p-1.5"
        onKeyDown={(event) => {
          const next = nextTabIndex(event.key, tabs.findIndex((item) => item.id === tab), tabs.length);
          if (next === null) return;
          event.preventDefault();
          select(tabs[next]!.id);
          document.getElementById(`assessments-tab-${tabs[next]!.id}`)?.focus();
        }}
      >
        {tabs.map((item) => (
          <button key={item.id} id={`assessments-tab-${item.id}`} type="button" role="tab" aria-selected={tab === item.id} aria-controls="assessments-panel" tabIndex={tab === item.id ? 0 : -1} onClick={() => select(item.id)}
            className={cn("shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition", tab === item.id ? "bg-primary text-primary-foreground shadow-md" : "text-muted-foreground hover:bg-muted")}>
            {item.label}
          </button>
        ))}
      </div>
      <div id="assessments-panel" role="tabpanel" aria-labelledby={`assessments-tab-${tab}`} className="space-y-6">
        {tab === "marks" ? <AssessmentEntryWorkspace mode="manager" onOpenSetup={openSetup} /> : tab === "setup" ? <AssessmentSetupWorkspace initialSubjectCode={setupSubjectCode} /> : <ReportPublicationWorkspace onOpenSetup={() => openSetup()} />}
      </div>
    </div>
  );
}
