# Coding standards

Rules applied when reviewing a change.

## Testing

- **Input boundaries are tested at their edges.** Every function that parses or validates external input (environment variables, form and request data, imported files, wall-clock date and time strings) has tests that feed it impossible values (such as February 30, hour 25 or month 13) and malformed values (wrong format, extra or missing parts), and assert that each one is rejected with a clear error.
