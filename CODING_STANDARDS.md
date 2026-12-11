# Coding standards

Rules applied when reviewing a change.

## Platforms

- **The target platforms are Linux and macOS.** Development and CI run only on Linux and macOS. Code, scripts and tooling need to work there; Windows compatibility is not a goal, so a review does not report Windows-only problems.

## Testing

- **Input boundaries are tested at their edges.** Every function that parses or validates external input (environment variables, form and request data, imported files, wall-clock date and time strings) has tests that feed it impossible values (such as February 30, hour 25 or month 13) and malformed values (wrong format, extra or missing parts), and assert that each one is rejected with a clear error.

## Correctness

- **A write to a row that was read earlier, outside a transaction, still works when the row has been deleted in between.** Use `updateMany`/`deleteMany` and check the returned count, or catch Prisma's not-found error (`P2025`). For example, extending a **Session** that a logout in another tab has just deleted must log the request out, not fail.
- **Anything a visitor who is not logged in can call answers the same way, in content and in timing, whether or not a User with that email or username exists.** Do the same kind of work in both cases: **Registration**, for example, emails the address either way: a verification link, or a login link saying the address is already registered.
- **Every form that calls a server function shows a translated message when the call fails for a reason other than a domain refusal.** Forms and buttons call server functions through the `runAction` wrapper (`src/run-action.ts`), which turns unexpected failures into the `UNEXPECTED` message.

## Forms

- **Form validators are pure checks.** Code under `validators` (`onChange`, `onBlur`, `onSubmit` and their `…Async` forms) only reads input and returns errors. Every mutation (a server function that creates a session, registers a user, sends an email or writes data) runs in the form's `onSubmit` handler, which reports a failure with `formApi.setErrorMap` (form-level) or `formApi.setFieldMeta` (one field).
