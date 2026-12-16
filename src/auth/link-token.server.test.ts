import { describe, expect, it } from 'vitest';
import { createInMemoryMailer } from '../../test/in-memory-mailer';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { EmailVerificationPurpose, Role, UserState } from '../generated/prisma/client';
import { checkEmailChangeToken } from '../profile/profile.server';
import { ProfileErrorCode } from '../profile/profile.errors';
import { AuthErrorCode } from './auth.errors';
import { deleteLongExpiredVerificationLinks } from './link-token.server';
import { checkRegistrationToken } from './registration.server';
import { hashToken } from './token.server';

const NOW = '2026-12-08T10:00:00';
// The links below expire at 2026-12-09T10:00:00, so they are deleted 7 days later.
const WEEK_AFTER_EXPIRY = '2026-12-16T10:00:00';
const SECOND_BEFORE = '2026-12-16T09:59:59';

type StoredLink = { expiresAt: string; usedAt?: string; userId?: string };

/** Stores a verification link for `token`, as sending its email would: a Registration link, or an email change link with `userId`. */
async function storeLink(token: string, { expiresAt, usedAt, userId }: StoredLink) {
    await db.emailVerificationToken.create({
        data: {
            tokenHash: hashToken(token),
            email: `${token}@example.com`,
            purpose: userId ? EmailVerificationPurpose.EMAIL_CHANGE : EmailVerificationPurpose.REGISTRATION,
            userId,
            expiresAt: toDbDateTime(expiresAt),
            usedAt: usedAt ? toDbDateTime(usedAt) : null,
            createdAt: toDbDateTime(NOW)
        }
    });
}

function checkRegistration(token: string, now: string) {
    return checkRegistrationToken(
        { mailer: createInMemoryMailer(), registrationEnabled: true, appUrl: 'http://localhost:3000' },
        token,
        now
    );
}

describe('deleteLongExpiredVerificationLinks', () => {
    it('keeps an expired link for 7 days, so opening it still says it expired, and deletes it from then on', async () => {
        await storeLink('expiring', { expiresAt: '2026-12-09T10:00:00' });
        await storeLink('later', { expiresAt: '2026-12-09T10:00:01' });

        expect(await deleteLongExpiredVerificationLinks(SECOND_BEFORE)).toBe(0);
        await expect(checkRegistration('expiring', SECOND_BEFORE)).rejects.toMatchObject({ code: AuthErrorCode.TOKEN_EXPIRED });

        expect(await deleteLongExpiredVerificationLinks(WEEK_AFTER_EXPIRY)).toBe(1);

        await expect(checkRegistration('expiring', WEEK_AFTER_EXPIRY)).rejects.toMatchObject({ code: AuthErrorCode.TOKEN_INVALID });
        await expect(checkRegistration('later', WEEK_AFTER_EXPIRY)).rejects.toMatchObject({ code: AuthErrorCode.TOKEN_EXPIRED });
    });

    it('keeps a used email change link until 7 days after it expires, so opening it again still says it was used', async () => {
        const user = await db.user.create({
            data: {
                username: 'jana',
                email: 'jana@example.com',
                passwordHash: 'not-used-here',
                role: Role.USER,
                state: UserState.ACTIVE,
                createdAt: toDbDateTime(NOW),
                updatedAt: toDbDateTime(NOW)
            }
        });
        await storeLink('used', { expiresAt: '2026-12-09T10:00:00', usedAt: '2026-12-08T10:05:00', userId: user.id });

        expect(await deleteLongExpiredVerificationLinks(SECOND_BEFORE)).toBe(0);
        await expect(checkEmailChangeToken('used', SECOND_BEFORE)).rejects.toMatchObject({ code: ProfileErrorCode.EMAIL_TOKEN_USED });

        expect(await deleteLongExpiredVerificationLinks(WEEK_AFTER_EXPIRY)).toBe(1);

        await expect(checkEmailChangeToken('used', WEEK_AFTER_EXPIRY)).rejects.toMatchObject({
            code: ProfileErrorCode.EMAIL_TOKEN_INVALID
        });
    });

    it('can run again, or at the same time, with nothing left to delete', async () => {
        await storeLink('expired', { expiresAt: '2026-12-09T10:00:00' });

        const counts = await Promise.all([
            deleteLongExpiredVerificationLinks(WEEK_AFTER_EXPIRY),
            deleteLongExpiredVerificationLinks(WEEK_AFTER_EXPIRY)
        ]);

        expect(counts[0] + counts[1]).toBe(1);
        expect(await deleteLongExpiredVerificationLinks(WEEK_AFTER_EXPIRY)).toBe(0);
    });
});
