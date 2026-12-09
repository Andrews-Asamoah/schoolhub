# Health and sickbay records

Status: **implemented (API, web, tests); not yet reviewed against Ghana's data-protection
obligations or piloted with a school nurse.** Treat the privacy design below as the starting point
for that review, not a substitute for it.

Health information is among the most sensitive data the platform holds, so access is narrow by
design.

## Who can do what

| Role | Access |
| --- | --- |
| School nurse (a `staff` user whose staff type is `NURSE`) | Read and write everything |
| Owner, headteacher | Read-only (safeguarding and accountability) |
| Teacher | **Only** the alerts the nurse flags for teachers, for classes they teach: condition, severity and what to do. No notes, visits, consent or other conditions |
| Admin, accountant, other staff, students, guardians | Refused |

The page is hidden from roles that are refused, and the API refuses them regardless of the menu.

## Data

`student_health_profiles` (blood group, doctor, guardian consent for first aid and referral, private
notes) · `student_health_conditions` (allergies, conditions, regular medication, dietary needs, with
severity, an action plan and a "show to teachers" flag; ended conditions stay as history) ·
`sickbay_visits` (complaint, vitals, assessment, treatment, guardian notified, outcome, follow-up) ·
`sickbay_medications` (each dose, who gave it, and any override reason).

## Safety rules

- **Allergy check.** A dose whose name contains a recorded active allergen (whole-word match, either
  direction) is refused unless the nurse gives a reason of at least 10 characters. The override is
  stored on the dose and audited.
- **Consent check.** A dose for a pupil with no recorded first-aid consent is refused the same way.
- **Sending home or referring** requires the guardian to have been told (method recorded); a
  referral also needs recorded referral consent. An **emergency** is never blocked.
- **Closed visits are permanent.** An open visit can be edited; closing sets the outcome and time
  and makes the record immutable (including medication). The database also enforces that an open
  visit has no outcome and a closed one always has one.
- Vitals outside plausible ranges (temperature 30–45 °C, pulse 20–250, weight 1–300 kg) and unknown
  blood groups are rejected by the API and by database CHECK constraints.

## Audit and data minimisation

- Every opening of a pupil's full record writes a `HEALTH_RECORD_VIEWED` audit row (who, which pupil,
  when).
- Audit rows record **what happened, never clinical content**: no complaint, condition name, drug
  or note ever appears in the audit log (asserted by an integration test).
- Writes are audited with identifiers and categories only.

## API

`/pupil-health` (separate from the operational `/health` probes) — `GET overview`; `GET alerts`;
`GET students/:id` (audited); `PUT students/:id/profile`; `POST students/:id/conditions`;
`PATCH conditions/:id` (edit or `end`); `GET|POST visits`; `PATCH visits/:id`;
`POST visits/:id/{medications,notify-guardian,close}`.

## Not included (follow-ups)

- Guardian access to their child's visits and automatic SMS/email to the guardian (the nurse records
  that the guardian was told, and how).
- Addenda to closed visits (today a correction is a new visit that references the earlier one).
- Immunisation schedules, medication stock and expiry, and sickbay admissions with bed tracking.
- Automatic "in sickbay" status on boarding roll calls.
- A legal/privacy review: retention periods, subject-access requests and consent wording.
