/**
 * How many hours each kind of emailed link works. This is the only place the durations are set: the stored link's
 * expiry, the email that carries the link and any page text that states the duration read it from here. Pages import
 * this module, so it must not import server-only code.
 */
export const LINK_VALID_HOURS = {
    /** Verifies an email address: for Registration, and for a User changing their email. */
    verification: 24,
    /** Sets a new password after "Zabudnuté heslo". Short, because the person is waiting for it. */
    'password-reset': 1,
    /** Sets the first password of a User an Admin created. Longer, because nobody expects it (ADR 0002). */
    'user-created': 72
} as const;
