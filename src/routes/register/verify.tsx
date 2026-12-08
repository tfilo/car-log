/* eslint-disable react-refresh/only-export-components */
import { useRef, useState } from 'react';
import { Link, createFileRoute, redirect } from '@tanstack/react-router';
import { Button, Flex, Page, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { checkRegistrationTokenFn, completeRegistrationFn } from '../../auth/auth.functions';
import { AuthErrorCode } from '../../auth/auth.errors';
import { registrationCompleteSchema } from '../../auth/auth.schema';
import { usePasswordVisibility } from '../../auth/use-password-visibility';
import { authErrorKey, runAuthAction } from '../../auth/run-auth-action';
import { FormError } from '../../components/form-error';
import { UserState } from '../../generated/prisma/enums';

// Step 2 of Registration, opened from the emailed link: the visitor picks a username and password.
export const Route = createFileRoute('/register/verify')({
    validateSearch: z.object({ token: z.string().catch('') }),
    beforeLoad: ({ context }) => {
        if (context.user) {
            throw redirect({ to: '/' });
        }
    },
    loaderDeps: ({ search }) => ({ token: search.token }),
    // Checks the link without using it up; it is used only when the account is created.
    loader: ({ deps }) =>
        deps.token
            ? checkRegistrationTokenFn({ data: { token: deps.token } })
            : ({ ok: false, error: AuthErrorCode.TOKEN_INVALID } as const),
    component: VerifyPage
});

function LoginButton({ label }: Readonly<{ label: string }>) {
    return (
        <Button
            as={Link}
            to='/login'
            data-testid='verify-login'
        >
            {label}
        </Button>
    );
}

function VerifyPage() {
    const { t } = useTranslation();
    const check = Route.useLoaderData();
    const { token } = Route.useSearch();
    const password = usePasswordVisibility();
    const passwordConfirmation = usePasswordVisibility();
    const created = useRef<UserState>(undefined);
    const [createdState, setCreatedState] = useState<UserState>();

    const form = useAppForm({
        defaultValues: { token, username: '', password: '', passwordConfirmation: '' },
        validators: {
            onChange: registrationCompleteSchema,
            onSubmitAsync: async ({ value }) => {
                const result = await runAuthAction(() => completeRegistrationFn({ data: value }));
                if (result.ok) {
                    created.current = result.value.state;
                    return undefined;
                }
                const message = t(authErrorKey(result.error));
                return result.error === AuthErrorCode.USERNAME_TAKEN ? { fields: { username: message } } : message;
            }
        },
        onSubmit: () => setCreatedState(created.current)
    });

    if (!check.ok) {
        return (
            <Page
                data-testid='verify'
                title={t('auth.verify.title')}
            >
                <FormError
                    message={t(authErrorKey(check.error))}
                    data-testid='verify-error'
                />
                <Flex justify='start'>
                    <LoginButton label={t('auth.register.backToLogin')} />
                </Flex>
            </Page>
        );
    }

    if (createdState) {
        return (
            <Page
                data-testid='verify'
                title={t('auth.verify.title')}
            >
                <p data-testid='verify-created'>
                    {createdState === UserState.ACTIVE ? t('auth.verify.created') : t('auth.verify.createdPending')}
                </p>
                <Flex justify='start'>
                    <LoginButton label={t('auth.verify.toLogin')} />
                </Flex>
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
            <Page
                data-testid='verify'
                title={t('auth.verify.title')}
            >
                <p>{t('auth.verify.intro', { email: check.value.email })}</p>
                <Flex direction='column'>
                    <form.AppField name='username'>
                        {(field) => (
                            <field.Input
                                data-testid='verify-username'
                                label={t('auth.verify.username')}
                                placeholder={t('auth.verify.usernameHint')}
                                autoComplete='username'
                                required
                            />
                        )}
                    </form.AppField>
                    <p>{t('auth.verify.passwordHint')}</p>
                    <form.AppField name='password'>
                        {(field) => (
                            <field.Input
                                data-testid='verify-password'
                                label={t('auth.verify.password')}
                                autoComplete='new-password'
                                required
                                {...password}
                            />
                        )}
                    </form.AppField>
                    <form.AppField name='passwordConfirmation'>
                        {(field) => (
                            <field.Input
                                data-testid='verify-password-confirmation'
                                label={t('auth.verify.passwordConfirmation')}
                                autoComplete='new-password'
                                required
                                {...passwordConfirmation}
                            />
                        )}
                    </form.AppField>
                    <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                        {(error) => <FormError message={error} />}
                    </form.Subscribe>
                </Flex>
                <Flex>
                    <form.AppForm>
                        <form.SubscribeButton data-testid='verify-submit'>{t('auth.verify.submit')}</form.SubscribeButton>
                    </form.AppForm>
                </Flex>
            </Page>
        </form>
    );
}
