# Coding standards

Rules applied when reviewing a change.

## Platforms

- **The target platforms are Linux and macOS.** Development and CI run only on Linux and macOS. Code, scripts and tooling need to work there; Windows compatibility is not a goal, so a review does not report Windows-only problems.

## Testing

- **Input boundaries are tested at their edges.** Every function that parses or validates external input (environment variables, form and request data, imported files, wall-clock date and time strings) has tests that feed it impossible values (such as February 30, hour 25 or month 13) and malformed values (wrong format, extra or missing parts), and assert that each one is rejected with a clear error.
