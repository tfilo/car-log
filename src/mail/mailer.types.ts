/** The variables each email template needs, by template name. */
export type EmailTemplates = {
    'registration-verification': { link: string };
    'registration-user-exists': { loginLink: string };
    /** To each Active Admin: a new User is Pending and waits for Approval. */
    'user-pending': { username: string; email: string; usersLink: string };
    /** To the person: an Admin approved them. */
    'user-approved': { username: string; loginLink: string };
    /** To the person: an Admin rejected them, and the User is deleted. */
    'user-rejected': { username: string };
    /** To a User: a link to set a new password, valid for 1 hour. */
    'password-reset': { username: string; link: string };
    /** To the person: an Admin created a User for them, with a link to set their first password, valid for 72 hours. */
    'user-created': { username: string; link: string };
};

/** One email for one recipient, rendered from a template. */
export type Email = {
    [T in keyof EmailTemplates]: { to: string; template: T; variables: EmailTemplates[T] };
}[keyof EmailTemplates];

/** The only way services send email. Production sends over SMTP; tests keep the emails in memory. */
export interface Mailer {
    send(email: Email): Promise<void>;
}
