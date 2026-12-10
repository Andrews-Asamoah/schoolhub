# Configurable promotion rules

Status: **implemented (API, web, tests); not yet piloted in a school.**

Promotion rules replace "decide every pupil by hand with no help" with "the school writes its own
rules, tries them, and people approve the outcome". Nothing about a pass mark or progression
policy is built in: a school defines every threshold and adopts one version.

## What it does

1. **Rule sets** (`promotion_rule_sets`) are versioned: `DRAFT` → `ACTIVE` → `RETIRED`.
   A draft is editable. Activating freezes the configuration (its SHA-256 is stored) and retires
   the school's previous active rule set. A change is always a new version. A school has at most
   one active rule set (partial unique index).
2. **Dry run** evaluates the final-term cohort and stores a `promotion_rule_runs` row: one
   recommendation per pupil (`PROMOTE`, `GRADUATE`, `REPEAT` or `REVIEW`), the checks and reasons
   behind it, and a hash of the exact inputs (results, attendance, class set-up, destinations).
   Running a **draft** is allowed as a preview (`preview = true`); a preview can never back a
   rollover.
3. **Rollover** can cite a run (`policy.ruleRunId`). On preview, submit **and approval** the
   rollover recomputes the inputs inside its serializable transaction and rejects the plan if the
   hash differs ("results changed since the run"). A decision that differs from a firm
   recommendation needs an `overrideReason`; pupils the rules sent to `REVIEW` need only the
   ordinary reviewed reason. Maker/checker approval, capacity checks and apply are unchanged.

## Rules a school can set

| Rule | Meaning |
| --- | --- |
| Evidence | Final term only, or the mean of the year's terms that have results |
| Pass mark | A subject at or above it is passed |
| Core subjects | The class's compulsory subjects, or a chosen list; a maximum number may be failed |
| Total failures | Optional cap on subjects failed |
| Overall average | Optional minimum mean |
| Attendance | Optional minimum calendar-based rate (every evidence term must have a complete rate) |
| Borderline margin | A pupil failing only because of a miss within this many points goes to `REVIEW` |
| Missing results | Ask a person, or count the subject as failed |
| Failure outcome | A pupil who clearly fails repeats, or is sent for review |

## Safe defaults and invariants

- **Never guess.** Missing results, unknown attendance (when an attendance rule exists), an empty
  subject list, a result ambiguous between two templates, or a missing destination class all
  produce `REVIEW` with the reason stated.
- Only submitted/reviewed/final `TERMLY` results count; drafts and mock assessments never do.
- Graduating classes produce `GRADUATE`, never `PROMOTE`.
- The configuration shown in a run is a snapshot; activated configurations cannot change.
- All writes are audited (`PROMOTION_RULES` entity) and serialised per school with an advisory lock.

## API

`/academics/promotion-rules` (roles `owner`, `admin`, `headteacher`; activate/retire are
`owner`, `headteacher` only): `GET /`, `GET /options`, `POST /`, `GET|PATCH|DELETE /:id`,
`POST /:id/activate`, `POST /:id/retire`, `POST /:id/dry-run`, `GET /runs`, `GET /runs/:id`,
`GET /runs/:id/rollover-draft`.

`GET /runs/:id` returns the run's summary plus **one page** of per-pupil results
(`?outcome=PROMOTE|GRADUATE|REPEAT|REVIEW&offset=0&limit=100`, at most 500 per page). A 2,000-pupil
run is about 2 MB of explanations, so no screen downloads it whole; the dry-run response is a
summary and first page too. `GET /runs/:id/rollover-draft` carries a compact `recommendations`
list (id, name, outcome) so the rollover screen can tell an override from a deferred decision
without the full run.

## Not included (follow-ups)

- Per-class or per-level rule overrides (one rule set applies to the whole cohort).
- Conditional/weighted rules (e.g. "fail Maths *and* English") beyond the counts above.
- Notifying guardians of the outcome; reports remain the guardian-facing record.
- A pilot with a real school's rules, and tuning the borderline behaviour from that feedback.
