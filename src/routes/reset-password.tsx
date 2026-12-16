/* eslint-disable react-refresh/only-export-components */
import { Link, createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { Button, Column, Flex, Grid, Notice, Page, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { checkPasswordResetTokenFn, resetPasswordFn } from '../auth/auth.functions';
import { AuthErrorCode } from '../auth/auth.errors';
import { passwordResetSchema } from '../auth/auth.schema';
import { usePasswordVisibility } from '../auth/use-password-visibility';
import { authErrorKey } from '../auth/auth-error-key';
import { runAction } from '../run-action';
import { showToast } from '../components/toast';
import { MessagePage } from '../components/message-page';

// Opened from the emailed reset link: the User chooses a new password.
export const Route = createFileRoute('/reset-password')({
    validateSearch: z.object({ token: z.string().catch('') }),
    beforeLoad: ({ context }) => {
        if (context.user) {
            throw redirect({ to: '/' });
        }
    },
    loaderDeps: ({ search }) => ({ token: search.token }),
    // Checks the link without using it up; it is used only when the new password is saved.
    loader: ({ deps }) =>
        deps.token
            ? checkPasswordResetTokenFn({ data: { token: deps.token } })
            : ({ ok: false, error: AuthErrorCode.RESET_TOKEN_INVALID } as const),
    component: ResetPasswordPage
});

function ResetPasswordPage() {
    const { t } = useTranslation();
    const tokenCheck = Route.useLoaderData();
    const { token } = Route.useSearch();
    const password = usePasswordVisibility();
    const passwordConfirmation = usePasswordVisibility();
    const router = useRouter();

    const form = useAppForm({
        defaultValues: { token, password: '', passwordConfirmation: '' },
        validators: {
            onChange: passwordResetSchema
        },
        onSubmit: async ({ value }) => {
            const result = await runAction(() => resetPasswordFn({ data: value }));
            if (!result.ok) {
                showToast('error', t(authErrorKey(result.error)), { testId: 'form-error' });
                return;
            }
            showToast('success', t('auth.resetPassword.done'), { testId: 'reset-password-done' });
            await router.navigate({ to: '/login' });
        }
    });

    if (!tokenCheck.ok) {
        return (
            <MessagePage
                data-testid='reset-password'
                title={t('auth.resetPassword.title')}
                action={
                    <Button
                        as={Link}
                        to='/forgot-password'
                        data-testid='reset-password-request-new'
                    >
                        {t('auth.resetPassword.requestNew')}
                    </Button>
                }
            >
                <Notice
                    variant='danger'
                    data-testid='reset-password-error'
                >
                    {t(authErrorKey(tokenCheck.error))}
                </Notice>
            </MessagePage>
        );
    }

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                void form.handleSubmit();
            }}
            noValidate
        >
            {/* Lets the browser's password manager tie the new password to the right User. */}
            <input
                type='hidden'
                name='username'
                autoComplete='username'
                value={tokenCheck.value.username}
            />
            <Page
                data-testid='reset-password'
                title={t('auth.resetPassword.title')}
            >
                <Section>
                    <Notice>{t('auth.resetPassword.intro', { username: tokenCheck.value.username })}</Notice>
                    <Grid maxRows={1}>
                        <Column>
                            <form.AppField name='password'>
                                {(field) => (
                                    <field.Input
                                        data-testid='reset-password-password'
                                        label={t('auth.resetPassword.password')}
                                        autoComplete='new-password'
                                        required
                                        {...password}
                                    />
                                )}
                            </form.AppField>
                            <p className='text-sm text-secondary'>{t('auth.resetPassword.passwordHint')}</p>
                        </Column>
                        <Column>
                            <form.AppField name='passwordConfirmation'>
                                {(field) => (
                                    <field.Input
                                        data-testid='reset-password-password-confirmation'
                                        label={t('auth.resetPassword.passwordConfirmation')}
                                        autoComplete='new-password'
                                        required
                                        {...passwordConfirmation}
                                    />
                                )}
                            </form.AppField>
                        </Column>
                    </Grid>
                    <Flex>
                        <form.AppForm>
                            <form.SubscribeButton data-testid='reset-password-submit'>
                                {t('auth.resetPassword.submit')}
                            </form.SubscribeButton>
                        </form.AppForm>
                    </Flex>
                </Section>
            </Page>
        </form>
    );
}
