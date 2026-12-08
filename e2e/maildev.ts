import { expect } from '@playwright/test';

// Reads emails the app sent, through MailDev's REST API (https://github.com/maildev/maildev/blob/master/docs/rest.md).
const MAILDEV_URL = process.env.MAILDEV_URL ?? 'http://localhost:1080';

export type Email = {
    id: string;
    subject: string;
    html: string;
    text: string;
    to: { address: string; name: string }[];
    from: { address: string; name: string }[];
};

/** Lists every email MailDev has received, oldest first. */
export async function listEmails(): Promise<Email[]> {
    const response = await fetch(`${MAILDEV_URL}/email`);
    if (!response.ok) {
        throw new Error(`MailDev returned ${response.status} for GET /email`);
    }
    return (await response.json()) as Email[];
}

/** Deletes every email in MailDev, so a test only sees the emails it caused. */
export async function clearEmails(): Promise<void> {
    const response = await fetch(`${MAILDEV_URL}/email/all`, { method: 'DELETE' });
    if (!response.ok) {
        throw new Error(`MailDev returned ${response.status} for DELETE /email/all`);
    }
}

/** Waits until an email to `address` arrives and returns the newest one. */
export async function waitForEmail(address: string, { timeout = 10_000 } = {}): Promise<Email> {
    const sentTo = (email: Email) => email.to.some((recipient) => recipient.address.toLowerCase() === address.toLowerCase());
    let found: Email | undefined;
    await expect
        .poll(
            async () => {
                found = (await listEmails()).filter(sentTo).at(-1);
                return found !== undefined;
            },
            { timeout, message: `No email to ${address} arrived in MailDev` }
        )
        .toBe(true);
    return found!;
}

/** Decodes the character references a template engine writes into attributes, e.g. `&amp;` and Handlebars' `&#x3D;` for `=`. */
function decodeCharacterReferences(value: string): string {
    return value
        .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
        .replaceAll('&quot;', '"')
        .replaceAll('&amp;', '&');
}

/** Returns the first link in an email's HTML whose URL starts with `prefix`, e.g. the app's verification link. */
export function findLink(email: Email, prefix: string): string {
    // Double-quoted, single-quoted or unquoted href values.
    const link = [...email.html.matchAll(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)]
        .map((match) => decodeCharacterReferences(match[1] ?? match[2] ?? match[3]))
        .find((href) => href.startsWith(prefix));
    if (!link) {
        throw new Error(`Email "${email.subject}" has no link starting with ${prefix}`);
    }
    return link;
}
