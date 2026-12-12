/* eslint-disable react-refresh/only-export-components */
import { useState } from 'react';
import { Link, createFileRoute, redirect } from '@tanstack/react-router';
import { Button, Column, Flex, Grid, Page, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { checkPasswordResetTokenFn, resetPasswordFn } from '../auth/auth.functions';
import { AuthErrorCode } from '../auth/auth.errors';
import { passwordResetSchema } from '../auth/auth.schema';
import { usePasswordVisibility } from '../auth/use-password-visibility';
import { authErrorKey } from '../auth/auth-error-key';
import { runAction } from '../run-action';
import { FormError } from '../components/form-error';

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
    const check = Route.useLoaderData();
    const { token } = Route.useSearch();
    const password = usePasswordVisibility();
    const passwordConfirmation = usePasswordVisibility();
    const [done, setDone] = useState(false);

    const form = useAppForm({
        defaultValues: { token, password: '', passwordConfirmation: '' },
        validators: {
            onChange: passwordResetSchema
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction(() => resetPasswordFn({ data: value }));
            if (!result.ok) {
                formApi.setErrorMap({ onSubmit: { form: t(authErrorKey(result.error)), fields: {} } });
                return;
            }
            setDone(true);
        }
    });

    if (!check.ok) {
        return (
            <Page
                data-testid='reset-password'
                title={t('auth.resetPassword.title')}
            >
                <Section>
                    <FormError
                        message={t(authErrorKey(check.error))}
                        data-testid='reset-password-error'
                    />
                    <Flex justify='start'>
                        <Button
                            as={Link}
                            to='/forgot-password'
                            data-testid='reset-password-request-new'
                        >
                            {t('auth.resetPassword.requestNew')}
                        </Button>
                    </Flex>
                </Section>
            </Page>
        );
    }

    if (done) {
        return (
            <Page
                data-testid='reset-password'
                title={t('auth.resetPassword.title')}
            >
                <Section>
                    <p data-testid='reset-password-done'>{t('auth.resetPassword.done')}</p>
                    <Flex justify='start'>
                        <Button
                            as={Link}
                            to='/login'
                            data-testid='reset-password-login'
                        >
                            {t('auth.resetPassword.toLogin')}
                        </Button>
                    </Flex>
                </Section>
            </Page>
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
            {/* Lets the browser's password manager tie the new password to the right account. */}
            <input
                type='hidden'
                name='username'
                autoComplete='username'
                value={check.value.username}
            />
            <Page
                data-testid='reset-password'
                title={t('auth.resetPassword.title')}
            >
                <Section>
                    <p>{t('auth.resetPassword.intro', { username: check.value.username })}</p>
                    <p>{t('auth.resetPassword.passwordHint')}</p>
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
                        <Column>
                            <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                                {(error) => <FormError message={error} />}
                            </form.Subscribe>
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
