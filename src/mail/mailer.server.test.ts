import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { afterEach, describe, expect, it } from 'vitest';
import { smtpServerCertificate, startSmtpServer } from '../../test/smtp-server';
import { createSmtpMailer, renderEmail } from './mailer.server';
import type { Email } from './mailer.types';

/** The first href in the HTML, with character references decoded as a browser or mail client would. */
function firstHref(html: string): string | undefined {
    return /href="([^"]*)"/
        .exec(html)?.[1]
        .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
        .replaceAll('&amp;', '&');
}

describe('renderEmail', () => {
    it('renders the Slovak verification email, with a Slovak subject and the link as a clickable address', () => {
        const link = 'https://car-log.example.com/register/verify?token=abc_DEF-123';

        const rendered = renderEmail({
            to: 'jana@example.com',
            template: 'registration-verification',
            variables: { link, validHours: 24 }
        });

        expect(rendered.subject).toBe('Overenie e-mailovej adresy');
        expect(firstHref(rendered.html)).toBe(link);
        expect(rendered.html).toContain('Odkaz platí 24 hodín a dá sa použiť iba raz.');
        expect(rendered.html).toMatch(/^<!DOCTYPE html>/);
    });

    it('escapes variables, so they cannot inject markup', () => {
        const rendered = renderEmail({
            to: 'jana@example.com',
            template: 'registration-verification',
            variables: { link: 'https://x.example/"><script>alert(1)</script>', validHours: 24 }
        });

        expect(rendered.html).not.toContain('<script>');
        expect(rendered.html).toContain('&lt;script&gt;');
    });
});

describe('renderEmail for an address that already belongs to a User', () => {
    it('renders the Slovak notice with a login link', () => {
        const loginLink = 'https://car-log.example.com/login';

        const rendered = renderEmail({ to: 'jana@example.com', template: 'registration-user-exists', variables: { loginLink } });

        expect(rendered.subject).toBe('K vašej adrese už existuje účet');
        expect(firstHref(rendered.html)).toBe(loginLink);
        expect(rendered.html).toMatch(/^<!DOCTYPE html>/);
    });
});

describe('renderEmail for Approval', () => {
    it('renders the Slovak notice to Admins, naming the Pending User and linking to Používatelia', () => {
        const usersLink = 'https://car-log.example.com/users';

        const rendered = renderEmail({
            to: 'jana@example.com',
            template: 'user-pending',
            variables: { username: 'peter', email: 'peter@example.com', usersLink }
        });

        expect(rendered.subject).toBe('Nový účet čaká na schválenie');
        expect(firstHref(rendered.html)).toBe(usersLink);
        expect(rendered.html).toContain('peter@example.com');
        expect(rendered.html).toContain('<strong>peter</strong>');
    });

    it('renders the Slovak "User approved" email with a login link', () => {
        const loginLink = 'https://car-log.example.com/login';

        const rendered = renderEmail({
            to: 'peter@example.com',
            template: 'user-approved',
            variables: { username: 'peter', loginLink }
        });

        expect(rendered.subject).toBe('Váš účet bol schválený');
        expect(firstHref(rendered.html)).toBe(loginLink);
        expect(rendered.html).toContain('<strong>peter</strong>');
    });

    it('renders the Slovak "User rejected" email without any link', () => {
        const rendered = renderEmail({ to: 'peter@example.com', template: 'user-rejected', variables: { username: 'peter' } });

        expect(rendered.subject).toBe('Váš účet nebol schválený');
        expect(firstHref(rendered.html)).toBeUndefined();
        expect(rendered.html).toContain('<strong>peter</strong>');
    });
});

describe('renderEmail for password reset', () => {
    it('renders the Slovak reset email, naming the User and linking to the reset page', () => {
        const link = 'https://car-log.example.com/reset-password?token=abc_DEF-123';

        const rendered = renderEmail({
            to: 'jana@example.com',
            template: 'password-reset',
            variables: { username: 'jana', link, validHours: 1 }
        });

        expect(rendered.subject).toBe('Nastavenie nového hesla');
        expect(rendered.html).toContain('pre účet jana');
        expect(firstHref(rendered.html)).toBe(link);
        expect(rendered.html).toContain('Odkaz platí 1 hodinu a dá sa použiť iba raz.');
    });
});

describe('renderEmail for a User an Admin created', () => {
    it('renders the Slovak email, telling the person a User was created for them and linking to the page to set a password', () => {
        const link = 'https://car-log.example.com/reset-password?token=abc_DEF-123';

        const rendered = renderEmail({
            to: 'peter@example.com',
            template: 'user-created',
            variables: { username: 'peter', link, validHours: 72 }
        });

        expect(rendered.subject).toBe('Bol vám vytvorený účet');
        expect(rendered.html).toContain('vytvoril účet <strong>peter</strong>');
        expect(firstHref(rendered.html)).toBe(link);
        expect(rendered.html).toContain('Odkaz platí 72 hodín a dá sa použiť iba raz.');
        expect(rendered.html).not.toContain('nežiadali');
    });
});

describe('how long a link works, in the emails that carry one', () => {
    const forms: [number, string][] = [
        [1, '1 hodinu'],
        [3, '3 hodiny'],
        [5, '5 hodín'],
        [24, '24 hodín']
    ];
    const link = 'https://car-log.example.com/verify?token=abc_DEF-123';

    it.each(forms)('is stated in correct Slovak for %i hours', (validHours, text) => {
        const emails: Email[] = [
            { to: 'jana@example.com', template: 'registration-verification', variables: { link, validHours } },
            { to: 'jana@example.com', template: 'email-change-verification', variables: { username: 'jana', link, validHours } },
            { to: 'jana@example.com', template: 'password-reset', variables: { username: 'jana', link, validHours } },
            { to: 'jana@example.com', template: 'user-created', variables: { username: 'jana', link, validHours } }
        ];

        for (const email of emails) {
            expect(renderEmail(email).html, email.template).toContain(`Odkaz platí ${text} a dá sa použiť iba raz.`);
        }
    });
});

describe('renderEmail for an email change', () => {
    it('renders the Slovak verification email for the new address, naming the User and how long the link works', () => {
        const link = 'https://car-log.example.com/verify-email?token=abc_DEF-123';

        const rendered = renderEmail({
            to: 'jana.nova@example.com',
            template: 'email-change-verification',
            variables: { username: 'jana', link, validHours: 24 }
        });

        expect(rendered.subject).toBe('Overenie novej e-mailovej adresy');
        expect(rendered.html).toContain('používateľ jana');
        expect(firstHref(rendered.html)).toBe(link);
        expect(rendered.html).toContain('Odkaz platí 24 hodín a dá sa použiť iba raz.');
        expect(rendered.html).toMatch(/^<!DOCTYPE html>/);
    });

    it('renders the Slovak notice for the current address, naming the new address and how to stop the change', () => {
        const rendered = renderEmail({
            to: 'jana@example.com',
            template: 'email-change-requested',
            variables: { username: 'jana', newEmail: 'jana.nova@example.com' }
        });

        expect(rendered.subject).toBe('Žiadosť o zmenu e-mailovej adresy');
        expect(rendered.html).toContain('pre účet jana');
        expect(rendered.html).toContain('<strong>jana.nova@example.com</strong>');
        expect(rendered.html).toContain('zmeňte heslo');
        expect(firstHref(rendered.html)).toBeUndefined();
        expect(rendered.html).toMatch(/^<!DOCTYPE html>/);
    });
});

describe('createSmtpMailer', () => {
    const trustedByDefault = getCACertificates('default');
    let server: Awaited<ReturnType<typeof startSmtpServer>> | undefined;

    afterEach(async () => {
        await server?.stop();
        server = undefined;
        setDefaultCACertificates(trustedByDefault);
    });

    async function sendThrough(options: { offersStartTls: boolean; requireTls: boolean }) {
        server = await startSmtpServer(options);
        const mailer = createSmtpMailer({
            host: 'localhost',
            port: server.port,
            user: 'mailer',
            password: 'secret',
            requireTls: options.requireTls,
            from: 'noreply@localhost'
        });
        await mailer.send({ to: 'jana@example.com', template: 'user-rejected', variables: { username: 'jana' } });
    }

    it('refuses a server that does not offer STARTTLS, before the login or any of the email is sent', async () => {
        await expect(sendThrough({ offersStartTls: false, requireTls: true })).rejects.toMatchObject({ code: 'ETLS' });

        expect(server?.traffic.plain).toMatch(/^EHLO /);
        expect(server?.traffic.plain).not.toMatch(/AUTH|MAIL|RCPT|DATA|jana/);
    });

    it('upgrades with STARTTLS before the login and the email', async () => {
        setDefaultCACertificates([...trustedByDefault, smtpServerCertificate]);

        await sendThrough({ offersStartTls: true, requireTls: true });

        expect(server?.traffic.plain).toMatch(/^EHLO [^\r\n]*\r\nSTARTTLS\r\n$/);
        expect(server?.traffic.encrypted).toMatch(/AUTH PLAIN/);
        expect(server?.traffic.encrypted).toContain('To: jana@example.com');
    });

    it.each([true, false])('refuses a certificate it cannot verify, with TLS required: %s', async (requireTls) => {
        await expect(sendThrough({ offersStartTls: true, requireTls })).rejects.toThrow(/self-signed certificate/);

        expect(server?.traffic.plain).not.toMatch(/AUTH|MAIL|RCPT|DATA|jana/);
        expect(server?.traffic.encrypted).toBe('');
    });

    it('sends unencrypted to a server without STARTTLS when TLS is not required', async () => {
        await sendThrough({ offersStartTls: false, requireTls: false });

        expect(server?.traffic.plain).toContain('To: jana@example.com');
    });
});
