/** The variables each email template needs, by template name. */
export type EmailTemplates = {
    'registration-verification': { link: string };
    'registration-account-exists': { loginLink: string };
    /** To each Active Admin: a new account is Pending and waits for Approval. */
    'account-pending': { username: string; email: string; usersLink: string };
    /** To the person: an Admin approved the account. */
    'account-approved': { username: string; loginLink: string };
    /** To the person: an Admin rejected the account, which is deleted. */
    'account-rejected': { username: string };
};

/** One email for one recipient, rendered from a template. */
export type Email = {
    [T in keyof EmailTemplates]: { to: string; template: T; variables: EmailTemplates[T] };
}[keyof EmailTemplates];

/** The only way services send email. Production sends over SMTP; tests keep the emails in memory. */
export interface Mailer {
    send(email: Email): Promise<void>;
}
