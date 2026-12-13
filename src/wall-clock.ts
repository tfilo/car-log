/**
 * The current local wall-clock date and time `YYYY-MM-DDTHH:mm:ss` of whoever runs it: the server, for the `now` that
 * server functions pass to services, or the browser, for a form's default such as a new Refueling's date and time.
 * Reading the clock is the only other place a `Date` appears (ADR-0001); it is turned into the string at once.
 */
export function wallClockNow(): string {
    const date = new Date();
    const pad = (part: number) => String(part).padStart(2, '0');
    return (
        `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
        `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    );
}
