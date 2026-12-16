import { describe, expect, it } from 'vitest';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { EmailVerificationPurpose } from '../generated/prisma/client';
import { deleteUnusableVerificationLinks } from './link-token.server';

/** Stores a Registration verification link for `email`, as an emailed link would be stored. */
async function storeLink(email: string, { expiresAt, usedAt }: { expiresAt: string; usedAt?: string }) {
    await db.emailVerificationToken.create({
        data: {
            tokenHash: `hash-of-${email}`,
            email,
            purpose: EmailVerificationPurpose.REGISTRATION,
            expiresAt: toDbDateTime(expiresAt),
            usedAt: usedAt ? toDbDateTime(usedAt) : null,
            createdAt: toDbDateTime('2026-12-08T10:00:00')
        }
    });
}

async function remainingEmails() {
    const links = await db.emailVerificationToken.findMany({ orderBy: { email: 'asc' } });
    return links.map((link) => link.email);
}

describe('deleteUnusableVerificationLinks', () => {
    it('deletes an unused link from its expiresAt on, and keeps one that expires a second later', async () => {
        await storeLink('expiring@example.com', { expiresAt: '2026-12-09T10:00:00' });
        await storeLink('valid@example.com', { expiresAt: '2026-12-09T10:00:01' });

        expect(await deleteUnusableVerificationLinks('2026-12-09T09:59:59')).toBe(0);
        expect(await deleteUnusableVerificationLinks('2026-12-09T10:00:00')).toBe(1);

        expect(await remainingEmails()).toEqual(['valid@example.com']);
    });

    it('deletes a used link before it expires, and keeps an unused one, so a Registration in progress still works', async () => {
        await storeLink('used@example.com', { expiresAt: '2026-12-09T10:00:00', usedAt: '2026-12-08T10:05:00' });
        await storeLink('pending@example.com', { expiresAt: '2026-12-09T10:00:00' });

        expect(await deleteUnusableVerificationLinks('2026-12-08T10:05:00')).toBe(1);

        expect(await remainingEmails()).toEqual(['pending@example.com']);
    });

    it('can run again, or at the same time, with nothing left to delete', async () => {
        await storeLink('expired@example.com', { expiresAt: '2026-12-09T10:00:00' });

        const counts = await Promise.all([
            deleteUnusableVerificationLinks('2026-12-09T10:00:00'),
            deleteUnusableVerificationLinks('2026-12-09T10:00:00')
        ]);

        expect(counts[0] + counts[1]).toBe(1);
        expect(await deleteUnusableVerificationLinks('2026-12-09T10:00:00')).toBe(0);
    });
});
