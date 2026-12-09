import type { ExamIssue } from "@schoolhub/shared";

/** Pure exam timetable rules: clashes, capacity and staffing. No database, so they are tested directly. */
export interface SessionFacts {
  id: string;
  /** Shown in messages, for example "Mathematics, 2026-01-12 09:00". */
  label: string;
  date: string;
  startTime: string;
  endTime: string;
  classIds: string[];
  venueId: string | null;
  venueCapacity: number | null;
  /** Pupils enrolled in the session's classes. */
  candidates: number;
  invigilators: { teacherId: string; role: "CHIEF" | "INVIGILATOR" | "RELIEF" }[];
}

export interface Names {
  classes: Map<string, string>;
  teachers: Map<string, string>;
  venues: Map<string, string>;
}

/** Two papers overlap when they are on the same day and their times intersect (touching is fine). */
export const overlaps = (a: Pick<SessionFacts, "date" | "startTime" | "endTime">, b: Pick<SessionFacts, "date" | "startTime" | "endTime">) =>
  a.date === b.date && a.startTime < b.endTime && b.startTime < a.endTime;

/** Invigilators a paper needs: one per N candidates, rounded up. A paper nobody sits needs none. */
export const requiredInvigilators = (candidates: number, perInvigilator: number) => (candidates <= 0 ? 0 : Math.ceil(candidates / perInvigilator));

const list = (ids: string[], names: Map<string, string>) => ids.map((id) => names.get(id) ?? id).join(", ");

/** Clashes that make a timetable wrong whenever they exist, checked as papers are saved. */
export function findClashes(sessions: SessionFacts[], names: Names): ExamIssue[] {
  const issues: ExamIssue[] = [];
  for (let i = 0; i < sessions.length; i++) {
    for (let j = i + 1; j < sessions.length; j++) {
      const a = sessions[i]!;
      const b = sessions[j]!;
      if (!overlaps(a, b)) continue;
      const sharedClasses = a.classIds.filter((id) => b.classIds.includes(id));
      if (sharedClasses.length) {
        issues.push({ kind: "CLASS_CLASH", severity: "BLOCKING", sessionIds: [a.id, b.id], detail: `${list(sharedClasses, names.classes)} would sit ${a.label} and ${b.label} at the same time.` });
      }
      if (a.venueId && a.venueId === b.venueId) {
        issues.push({ kind: "VENUE_CLASH", severity: "BLOCKING", sessionIds: [a.id, b.id], detail: `${names.venues.get(a.venueId) ?? "The venue"} is used for ${a.label} and ${b.label} at the same time.` });
      }
      const sharedTeachers = a.invigilators.map((row) => row.teacherId).filter((id) => b.invigilators.some((row) => row.teacherId === id));
      if (sharedTeachers.length) {
        issues.push({ kind: "TEACHER_CLASH", severity: "BLOCKING", sessionIds: [a.id, b.id], detail: `${list(sharedTeachers, names.teachers)} cannot invigilate ${a.label} and ${b.label} at the same time.` });
      }
    }
  }
  return issues;
}

/** Every problem with a timetable, blocking ones first. Publication requires none of the blocking kind. */
export function findIssues(sessions: SessionFacts[], candidatesPerInvigilator: number, names: Names): ExamIssue[] {
  const issues = findClashes(sessions, names);
  for (const session of sessions) {
    if (!session.venueId) {
      issues.push({ kind: "NO_VENUE", severity: "BLOCKING", sessionIds: [session.id], detail: `${session.label} has no venue.` });
    } else if (session.venueCapacity === null) {
      if (session.candidates > 0) {
        issues.push({ kind: "VENUE_CAPACITY_UNKNOWN", severity: "WARNING", sessionIds: [session.id], detail: `${names.venues.get(session.venueId) ?? "The venue"} has no recorded capacity, so ${session.candidates} candidates cannot be checked.` });
      }
    } else if (session.candidates > session.venueCapacity) {
      issues.push({ kind: "VENUE_OVER_CAPACITY", severity: "BLOCKING", sessionIds: [session.id], detail: `${session.label} has ${session.candidates} candidates but ${names.venues.get(session.venueId) ?? "the venue"} seats ${session.venueCapacity}.` });
    }
    if (session.candidates === 0) {
      issues.push({ kind: "NO_CANDIDATES", severity: "WARNING", sessionIds: [session.id], detail: `${session.label} has no enrolled pupils in its classes.` });
    }
    const required = requiredInvigilators(session.candidates, candidatesPerInvigilator);
    if (session.invigilators.length < required) {
      issues.push({ kind: "UNDER_STAFFED", severity: "WARNING", sessionIds: [session.id], detail: `${session.label} needs ${required} invigilator(s) for ${session.candidates} candidates; ${session.invigilators.length} assigned.` });
    }
    if (session.invigilators.length > 0 && !session.invigilators.some((row) => row.role === "CHIEF")) {
      issues.push({ kind: "NO_CHIEF", severity: "WARNING", sessionIds: [session.id], detail: `${session.label} has no chief invigilator.` });
    }
  }
  return issues.sort((x, y) => (x.severity === y.severity ? 0 : x.severity === "BLOCKING" ? -1 : 1));
}
