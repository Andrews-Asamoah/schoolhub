# End-to-end flows (Maestro)

These drive a real build against a test school, so they catch what unit tests
cannot: navigation, gestures, the keyboard and offline behaviour.

Run one flow with a development build installed on a device or emulator:

```sh
maestro test .maestro/teacher-register.yaml \
  -e SCHOOL=<school code> -e TEACHER_USER=<login> -e TEACHER_PASSWORD=<password>
```

Use a dedicated test school whose data may be changed. The flows read
credentials from `-e` variables and never contain them.

| Flow                       | Covers                                                    |
| -------------------------- | --------------------------------------------------------- |
| `sign-in.yaml`             | School lookup and sign-in                                 |
| `teacher-register.yaml`    | Mark remaining present, exceptions, save, sync            |
| `teacher-score-entry.yaml` | Column entry, keyboard Next, inline error, pinned save    |
| `theme.yaml`               | Appearance switch persists across a restart               |
| `guardian-fees.yaml`       | Statement balance, activity, export sheet                 |

The selectors use visible text and accessibility labels, so they also check the
screen reader names. They were written against the screens as of this change and
have not been run in CI; run them once on a device before relying on them.
