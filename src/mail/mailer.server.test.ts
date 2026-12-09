import { describe, expect, it } from 'vitest';
import { renderEmail } from './mailer.server';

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

        const rendered = renderEmail({ to: 'jana@example.com', template: 'registration-verification', variables: { link } });

        expect(rendered.subject).toBe('Overenie e-mailovej adresy');
        expect(firstHref(rendered.html)).toBe(link);
        expect(rendered.html).toContain('24 hodín');
        expect(rendered.html).toMatch(/^<!DOCTYPE html>/);
    });

    it('escapes variables, so they cannot inject markup', () => {
        const rendered = renderEmail({
            to: 'jana@example.com',
            template: 'registration-verification',
            variables: { link: 'https://x.example/"><script>alert(1)</script>' }
        });

        expect(rendered.html).not.toContain('<script>');
        expect(rendered.html).toContain('&lt;script&gt;');
    });
});

describe('renderEmail for an address that already has an account', () => {
    it('renders the Slovak notice with a login link', () => {
        const loginLink = 'https://car-log.example.com/login';

        const rendered = renderEmail({ to: 'jana@example.com', template: 'registration-account-exists', variables: { loginLink } });

        expect(rendered.subject).toBe('K vašej adrese už existuje účet');
        expect(firstHref(rendered.html)).toBe(loginLink);
        expect(rendered.html).toMatch(/^<!DOCTYPE html>/);
    });
});

describe('renderEmail for Approval', () => {
    it('renders the Slovak notice to Admins, naming the Pending account and linking to Používatelia', () => {
        const usersLink = 'https://car-log.example.com/users';

        const rendered = renderEmail({
            to: 'jana@example.com',
            template: 'account-pending',
            variables: { username: 'peter', email: 'peter@example.com', usersLink }
        });

        expect(rendered.subject).toBe('Nový účet čaká na schválenie');
        expect(firstHref(rendered.html)).toBe(usersLink);
        expect(rendered.html).toContain('peter@example.com');
        expect(rendered.html).toContain('<strong>peter</strong>');
    });

    it('renders the Slovak "account approved" email with a login link', () => {
        const loginLink = 'https://car-log.example.com/login';

        const rendered = renderEmail({
            to: 'peter@example.com',
            template: 'account-approved',
            variables: { username: 'peter', loginLink }
        });

        expect(rendered.subject).toBe('Váš účet bol schválený');
        expect(firstHref(rendered.html)).toBe(loginLink);
        expect(rendered.html).toContain('<strong>peter</strong>');
    });

    it('renders the Slovak "account rejected" email without any link', () => {
        const rendered = renderEmail({ to: 'peter@example.com', template: 'account-rejected', variables: { username: 'peter' } });

        expect(rendered.subject).toBe('Váš účet nebol schválený');
        expect(firstHref(rendered.html)).toBeUndefined();
        expect(rendered.html).toContain('<strong>peter</strong>');
    });
});
