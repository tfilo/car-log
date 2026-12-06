# Dates and times are stored as local wall-clock time, with no time zone

Car Log is a personal and family app used in a single time zone, and the UI's `DateTimeInput` works only with the strings `YYYY-MM-DDTHH:mm:ss` and `YYYY-MM-DD`. Refuelings and Expenses therefore store exactly the date and time the user typed. The column is Postgres `timestamp(0) without time zone`, and the value travels as that string from the input, through the server, to the database and back. It is never converted to UTC and never becomes a JS `Date` for display. This is deliberate: it is not a missing time zone feature waiting to be added.

## Considered Options

- **Store `timestamptz` in UTC and convert to local time in the browser**: rejected. The browser, the server process and Postgres would each apply a time zone, and any difference between them shifts records by an hour or two. That shift can break the uniqueness of a Refueling by vehicle, fuel and date and time, and the odometer ordering of records.

## Consequences

- The odometer ordering check and the Refueling uniqueness rule compare plain wall-clock values.
- A family travelling to another time zone will record local times there, so a few records may look slightly out of order. This is accepted.
- Do not use `Date`, or helpers such as `toISOString`, that interpret the value as UTC or local time. Format and parse the stored string directly.
