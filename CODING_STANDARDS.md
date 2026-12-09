# Coding standards

Rules applied when reviewing a change.

## Platforms

- **The target platforms are Linux and macOS.** Development and CI run only on Linux and macOS. Code, scripts and tooling need to work there; Windows compatibility is not a goal, so a review does not report Windows-only problems.

## Testing

- **Input boundaries are tested at their edges.** Every function that parses or validates external input (environment variables, form and request data, imported files, wall-clock date and time strings) has tests that feed it impossible values (such as February 30, hour 25 or month 13) and malformed values (wrong format, extra or missing parts), and assert that each one is rejected with a clear error.

## Correctness

- **A write to a row that was read earlier, outside a transaction, still works when the row has been deleted in between.** Use `updateMany`/`deleteMany` and check the returned count, or catch Prisma's not-found error (`P2025`). For example, extending a **Session** that a logout in another tab has just deleted must log the request out, not fail.
- **Anything a visitor who is not logged in can call answers the same way, in content and in timing, whether or not an account exists.** Do the same kind of work in both cases: **Registration**, for example, sends an email either way, a verification link or a "you already have an account" notice to the owner.
- **Every form that calls a server function shows a translated message when the call fails for a reason other than a domain refusal.** The auth forms call through the `runAuthAction` wrapper, which turns unexpected failures into the `UNEXPECTED` message; other forms use the same wrapper, or a shared generalisation of it once one exists.

## Forms

- **Form validators are pure checks.** Code under `validators` (`onChange`, `onBlur`, `onSubmit` and their `…Async` forms) only reads input and returns errors. Every mutation (a server function that creates a session, registers a user, sends an email or writes data) runs in the form's `onSubmit` handler, which reports a failure with `formApi.setErrorMap` (form-level) or `formApi.setFieldMeta` (one field).
