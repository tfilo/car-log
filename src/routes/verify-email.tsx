/* eslint-disable react-refresh/only-export-components */
import { useState } from 'react';
import { Link, createFileRoute, useRouter } from '@tanstack/react-router';
import { Button, Notice } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { FormError } from '../components/form-error';
import { MessagePage } from '../components/message-page';
import { profileErrorKey } from '../profile/profile-error-key';
import { ProfileErrorCode } from '../profile/profile.errors';
import { checkEmailChangeTokenFn, confirmEmailChangeFn } from '../profile/profile.functions';
import { runAction, type UNEXPECTED } from '../run-action';

// Opened from the link emailed to a new address: the User confirms changing their email to it. Works whether or not
// this browser is logged in. The change waits for the button, so a mail client that opens links to scan them does not
// make it.
export const Route = createFileRoute('/verify-email')({
    validateSearch: z.object({ token: z.string().catch('') }),
    loaderDeps: ({ search }) => ({ token: search.token }),
    // Checks the link without using it up.
    loader: ({ deps }) =>
        deps.token
            ? checkEmailChangeTokenFn({ data: { token: deps.token } })
            : ({ ok: false, error: ProfileErrorCode.EMAIL_TOKEN_INVALID } as const),
    component: VerifyEmailPage
});

function ContinueButton() {
    const { t } = useTranslation();
    return (
        <Button
            as={Link}
            to='/'
            variant='secondary'
            data-testid='verify-email-continue'
        >
            {t('profile.verifyEmail.toApp')}
        </Button>
    );
}

function VerifyEmailPage() {
    const { t } = useTranslation();
    const router = useRouter();
    const tokenCheck = Route.useLoaderData();
    const { token } = Route.useSearch();
    const [busy, setBusy] = useState(false);
    const [confirmedEmail, setConfirmedEmail] = useState<string | null>(null);
    const [error, setError] = useState<ProfileErrorCode | typeof UNEXPECTED | null>(null);

    // Checked before the link: once used, the reloaded check reports it as used.
    if (confirmedEmail) {
        return (
            <MessagePage
                data-testid='verify-email'
                title={t('profile.verifyEmail.title')}
                action={<ContinueButton />}
            >
                <Notice
                    variant='success'
                    data-testid='verify-email-done'
                >
                    {t('profile.verifyEmail.done', { email: confirmedEmail })}
                </Notice>
            </MessagePage>
        );
    }

    if (!tokenCheck.ok) {
        return (
            <MessagePage
                data-testid='verify-email'
                title={t('profile.verifyEmail.title')}
                action={<ContinueButton />}
            >
                <FormError
                    message={t(profileErrorKey(tokenCheck.error))}
                    data-testid='verify-email-error'
                />
            </MessagePage>
        );
    }

    const confirm = async () => {
        setBusy(true);
        setError(null);
        const result = await runAction(() => confirmEmailChangeFn({ data: { token } }));
        setBusy(false);
        if (!result.ok) {
            setError(result.error);
            return;
        }
        setConfirmedEmail(tokenCheck.value.email);
        // Reloads the current User, so a logged-in browser shows the new email.
        await router.invalidate();
    };

    return (
        <MessagePage
            data-testid='verify-email'
            title={t('profile.verifyEmail.title')}
            action={
                <Button
                    data-testid='verify-email-submit'
                    disabled={busy}
                    onClick={confirm}
                >
                    {t('profile.verifyEmail.submit')}
                </Button>
            }
        >
            <Notice>{t('profile.verifyEmail.intro', { email: tokenCheck.value.email })}</Notice>
            {error && (
                <FormError
                    message={t(profileErrorKey(error))}
                    data-testid='verify-email-error'
                />
            )}
        </MessagePage>
    );
}
