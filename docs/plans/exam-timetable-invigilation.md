# Exam timetable and invigilation

Status: **implemented (API, web, tests); not yet piloted in a school.**

Builds internal exam timetables, checks them for clashes, assigns invigilators, and publishes them
to teachers and pupils. It reuses the school's existing classes, subjects, rooms (`Classroom`) and
teachers; there is no second copy of any of them.

## Data

`exam_schedules` (a series such as "End of Term 1": term, kind, dates, candidates per invigilator,
`DRAFT`/`PUBLISHED`/`ARCHIVED`) · `exam_sessions` (a paper: date, 24-hour start/end, subject,
venue, optional paper name and candidate instructions) · `exam_session_classes` (classes sitting
it) · `exam_invigilators` (teacher and role `CHIEF`/`INVIGILATOR`/`RELIEF`).

Database guard rails: valid `HH:mm` times, a paper ends after it starts, a schedule ends on or
after its start, a sensible invigilation ratio. Names are unique per term.

## Rules

- **Saving a paper** checks that the date is inside the schedule, the subject is active, every
  class exists **and takes that subject**, and the venue exists. It is refused if it would
  double-book a class, a venue or an invigilator at overlapping times. These clash checks are
  **school-wide**: they look at every draft and published schedule on those days, so a mock and an
  end-of-term series cannot silently share a hall.
- **Publication** requires at least one paper and no *blocking* issues: clashes, a paper with no
  venue, or more candidates than a venue seats (candidates are counted from real term enrolments).
  *Warnings* do not block but are listed: unknown venue capacity, under-staffed papers (one
  invigilator per N candidates, rounded up), no chief invigilator, and papers nobody sits.
- **After publishing**, papers, times, venues and classes are frozen; only invigilator rosters can
  change (cover changes late). A published schedule can be unpublished until its first day, and
  archived once it has finished. Drafts can be edited and deleted.
- **Who sees what**: owner, admin and headteacher build and publish. A teacher sees their own
  upcoming duties and the published timetable. A pupil sees only their own class's papers and
  never any invigilator names. Unpublished schedules are visible to managers only.
- Changes are serialised per school with an advisory lock (so two people cannot both squeeze the
  same hall into the same slot) and audited under `EXAMS`.

## API

`/exam-timetable` — `GET|POST schedules`, `GET|PATCH|DELETE schedules/:id`,
`GET schedules/:id/validation`, `POST schedules/:id/{publish,unpublish,archive}`,
`POST schedules/:id/sessions`, `PATCH|DELETE sessions/:id`, `PUT sessions/:id/invigilators`,
`GET my-duties` (teacher), `GET published` (managers, teachers, pupils), `GET options`
(the builder's lookup lists: classes, subjects, rooms, active teachers and which subjects each
class takes: five small queries, about 24 KB for a 20-class school).

## Not included (follow-ups)

- Editing a paper in place in the web UI (today: remove and re-add; the API supports `PATCH`).
- Notifying teachers of new or changed duties, and guardians of the timetable.
- Per-pupil papers for optional subjects (a paper is per class, not per pupil), and exam-hall
  seating plans or candidate index numbers.
- Checking invigilators against the lesson timetable or against being the subject teacher.
- Invigilator check-in on the day, and a guardian-portal view.
