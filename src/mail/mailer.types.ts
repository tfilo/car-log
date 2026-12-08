/** The variables each email template needs, by template name. */
export type EmailTemplates = {
    'registration-verification': { link: string };
    'registration-account-exists': { loginLink: string };
};

/** One email for one recipient, rendered from a template. */
export type Email = {
    [T in keyof EmailTemplates]: { to: string; template: T; variables: EmailTemplates[T] };
}[keyof EmailTemplates];

/** The only way services send email. Production sends over SMTP; tests keep the emails in memory. */
export interface Mailer {
    send(email: Email): Promise<void>;
}
