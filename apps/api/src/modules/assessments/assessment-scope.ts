import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { appliesToArea, resolveAreas, type ResultArea } from "./assessment-entry.js";

/**
 * A mark sheet is signed off per teaching area. A subject without teaching areas has a single
 * whole-subject sheet, stored under this key (it mirrors the `scopeKey` column default).
 */
export const WHOLE_SUBJECT_SCOPE = "ALL";

/** The `scopeKey` stored for a sheet: the teaching area's id, or the whole-subject key. */
export const scopeKeyOf = (subjectStrandId?: string | null): string => subjectStrandId ?? WHOLE_SUBJECT_SCOPE;

/**
 * The components a sheet covers. For one teaching area that is every component that applies to it,
 * each bound to the area so access checks and results treat it as that area's own. A whole-subject
 * sheet covers all of them.
 */
export function scopedComponents<T extends { subjectStrandId?: string | null }>(components: T[], subjectStrandId?: string | null): T[] {
  if (!subjectStrandId) return components;
  return components
    .filter((component) => appliesToArea(component, subjectStrandId))
    .map((component) => (component.subjectStrandId ? component : { ...component, subjectStrandId }));
}

/** The template as one sheet sees it: only its own components and its own sign-off. */
export function scopeTemplate<T extends { components: { subjectStrandId?: string | null }[]; submissions: { scopeKey: string }[] }>(
  template: T,
  subjectStrandId?: string | null,
) {
  const scopeKey = scopeKeyOf(subjectStrandId);
  return {
    ...template,
    components: scopedComponents(template.components, subjectStrandId) as T["components"],
    submission: template.submissions.find((row) => row.scopeKey === scopeKey) ?? null,
    scopeKey,
  };
}

/**
 * A subject with teaching areas must be entered one area at a time, and only an area the caller
 * may see and that the assessment has at least one component for.
 */
export function assertAreaScope(
  template: { components: { subjectStrandId?: string | null }[] },
  areas: { id: string }[],
  subjectStrandId?: string | null,
) {
  if (areas.length && !subjectStrandId) {
    throw new BadRequestException("Choose a teaching area. Parent-subject marks cannot be entered for a subject with teaching areas.");
  }
  if (!subjectStrandId) return;
  if (!areas.some((area) => area.id === subjectStrandId) || scopedComponents(template.components, subjectStrandId).length === 0) {
    throw new ForbiddenException("You are not assigned to that teaching area for this assessment.");
  }
}

/**
 * Whether signing off `signedScopeKey` completes the whole subject: every teaching area on the
 * template is then signed off. A subject without teaching areas completes with its one sheet.
 */
export function subjectFullySigned(areaIds: string[], signedScopeKeys: Iterable<string>): boolean {
  if (!areaIds.length) return true;
  const signed = new Set(signedScopeKeys);
  return areaIds.every((areaId) => signed.has(areaId));
}

/**
 * The teaching areas an assessment is signed off over: each area of the subject that the
 * assessment has at least one component for. Empty for a subject marked as a whole.
 */
export function signOffAreaIds(template: { components: { subjectStrandId?: string | null; subjectStrandWeight?: number | null }[]; areas?: readonly ResultArea[] }): string[] {
  return resolveAreas(template.components, template.areas)
    .filter((area) => template.components.some((component) => appliesToArea(component, area.id)))
    .map((area) => area.id);
}
