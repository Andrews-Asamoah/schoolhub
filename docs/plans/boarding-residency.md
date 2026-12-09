# Boarding and residency

Status: **implemented (API, web, tests); not yet piloted in a boarding school.**

Models where each pupil lives, controls leave from the dormitory, and records who is in bed at night.

## Data

| Table | Purpose |
| --- | --- |
| `dormitories` | Name, gender (`BOYS`/`GIRLS`/`MIXED`), bed capacity, optional warden (a teacher), active flag |
| `residency_placements` | Effective-dated placement: `BOARDER` in a dormitory (optional bed label) or `DAY`. History is kept |
| `boarding_exeats` | Leave requests and their sign-out/return trail |
| `boarding_roll_calls` / `_entries` | One roll call per dormitory, date and session, with a status for every resident |

Database guard rails (migration): a boarder always has a dormitory and a day pupil never does; a
placement cannot end before it starts; a pupil has at most one open placement (partial unique
index); an exeat must return after it departs; capacity is positive.

## Rules

- **Placement** (managers only): the dormitory must be active, have a free bed on the start date,
  suit the pupil's recorded gender (a single-gender dormitory needs a recorded gender), and a bed
  label cannot be shared. A new placement ends the open one the day before. Moving back to `DAY`
  frees the bed. A placement cannot be backdated before the current one began, and cannot end
  while the pupil is signed out on leave.
- **Exeat**: `REQUESTED → APPROVED → SIGNED_OUT → RETURNED`, with `REJECTED` and `CANCELLED`.
  Only a pupil who boards on the departure date may request one; a pupil's leave windows may not
  overlap; maximum 60 days. A second person decides (the owner or headteacher may decide their own
  request). Sign-out requires confirming a guardian agreed and is refused after the approved
  window ends. Every change is guarded by the current status, so a double click is harmless.
  A signed-out pupil past the expected return is reported as **overdue**.
- **Roll call**: must account for every resident on that date exactly once. Pupils signed out and
  not yet back are pre-filled `ON_EXEAT`; presence is never assumed. Saving again amends it
  (audited). Future dates are refused; wardens may record the last 7 days, managers any date.
  Sessions are judged at 06:00, 18:00 and 21:00 UTC (Ghana is on GMT year-round).
- **Access**: owner, admin and headteacher manage everything. A teacher reaches only the
  dormitories they are warden of (roll calls, residents, exeat decisions, sign-out, return).
  Everyone else is refused.
- All writes are audited (`BOARDING` entity) and serialised per school with an advisory lock.

## API

`/boarding` — `GET overview`; `GET|POST dormitories`, `PATCH dormitories/:id`; `GET residents`;
`GET students/:id/placements`; `POST placements`, `POST placements/:id/end`; `GET|POST exeats`,
`POST exeats/:id/{decide,sign-out,return,cancel}`; `GET roll-calls/sheet`, `POST roll-calls`.

## Not included (follow-ups)

- Guardian-initiated exeat requests and notifications to guardians on sign-out, return or an
  overdue pupil (staff record the request after speaking to the guardian).
- Automatic `SICKBAY` entries on the roll call from sickbay admissions.
- Boarding fees and billing, room-level (as opposed to bed-label) layouts, and dormitory points.
