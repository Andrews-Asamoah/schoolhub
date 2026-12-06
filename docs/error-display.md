# Showing errors: inline or toast

Pick by where the person is looking when it fails. Never show the same error both ways.

| Failure | Show it | How |
|---|---|---|
| A form or dialog could not be saved | Inline, next to the actions | `<InlineError error={mutation.error} />` and `meta: { silent: true }` on the mutation |
| A list or page could not be loaded | Inline, in place of the content, with Retry | `<QueryError query={query} what="Clubs" />` |
| A one-click action failed (toggle, delete, reverse, set active) | Toast | Nothing to add: the global handler in `lib/query-client.ts` toasts it |
| A background refresh failed while older data is on screen | Toast | Automatic (`queryErrorToast`) |
| Something succeeded | Toast | `toast.success(...)` |

Why: a toast disappears after a few seconds and is easy to miss, so anything the person must read or fix
belongs next to the thing that failed. Toasts suit short, non-blocking news. Inline errors can be tied to
a field, stay until fixed, and are announced to screen readers (`role="alert"`).

## Rules the build enforces (`scripts/check-errors.mjs`)

1. A mutation whose `.error` or `.isError` the screen uses must set `meta: { silent: true }`, otherwise the
   same error is toasted as well.
2. A `silent` mutation must use its error somewhere, otherwise it is swallowed.
3. A query must use its error (or be passed whole to `<QueryError>`), or declare `meta: { silent: true }` with a
   short reason when a failed load is harmless (for example, only the school's name for a header).

If a screen passes a query or mutation to a child that shows the error, or only branches on `.error` while the
toast is the message, opt out with a trailing `// errors-allow: <reason>` on the call.
