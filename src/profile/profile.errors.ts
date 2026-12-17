import { DomainError } from '../domain-error';

/** Why a change on the Profile page was refused. Each code has a Slovak message under `profile.errors` in the translations. */
export const ProfileErrorCode = {
    /** The request has no session of an Active User, or the User changed meanwhile so the change no longer applies. */
    UNAUTHENTICATED: 'UNAUTHENTICATED',
    /** The current password typed to change the password is not the User's. */
    WRONG_PASSWORD: 'WRONG_PASSWORD',
    USERNAME_TAKEN: 'USERNAME_TAKEN',
    EMAIL_TAKEN: 'EMAIL_TAKEN',
    /** The new email is the one the User already has. */
    EMAIL_UNCHANGED: 'EMAIL_UNCHANGED',
    EMAIL_TOKEN_INVALID: 'EMAIL_TOKEN_INVALID',
    EMAIL_TOKEN_EXPIRED: 'EMAIL_TOKEN_EXPIRED',
    EMAIL_TOKEN_USED: 'EMAIL_TOKEN_USED'
} as const;

export type ProfileErrorCode = (typeof ProfileErrorCode)[keyof typeof ProfileErrorCode];

/** A typed domain error thrown by the Profile services. */
export class ProfileError extends DomainError<ProfileErrorCode> {}

export function isProfileError(error: unknown): error is ProfileError {
    return error instanceof ProfileError;
}
