import type { Email, Mailer } from '../src/mail/mailer.types';

/** A mailer that keeps every email it is asked to send, oldest first. */
export function createInMemoryMailer(): Mailer & { sent: Email[] } {
    const sent: Email[] = [];
    return {
        sent,
        send: async (email) => {
            sent.push(email);
        }
    };
}
