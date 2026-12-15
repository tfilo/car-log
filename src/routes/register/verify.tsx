/* eslint-disable react-refresh/only-export-components */
import { useRef, useState } from 'react';
import { Link, createFileRoute, redirect } from '@tanstack/react-router';
import { Button, Column, Flex, Grid, Notice, Page, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { checkRegistrationTokenFn, completeRegistrationFn } from '../../auth/auth.functions';
import { AuthErrorCode } from '../../auth/auth.errors';
import { registrationCompleteSchema } from '../../auth/auth.schema';
import { usePasswordVisibility } from '../../auth/use-password-visibility';
import { authErrorKey } from '../../auth/auth-error-key';
import { runAction } from '../../run-action';
import { FormError } from '../../components/form-error';
import { MessagePage } from '../../components/message-page';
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
    // Checks the link without using it up; it is used only when the User is created.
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
    const tokenCheck = Route.useLoaderData();
    const { token } = Route.useSearch();
    const password = usePasswordVisibility();
    const passwordConfirmation = usePasswordVisibility();
    const created = useRef<UserState>(undefined);
    const [createdState, setCreatedState] = useState<UserState>();

    const form = useAppForm({
        defaultValues: { token, username: '', password: '', passwordConfirmation: '' },
        validators: {
            onChange: registrationCompleteSchema
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction(() => completeRegistrationFn({ data: value }));
            if (!result.ok) {
                const message = t(authErrorKey(result.error));
                if (result.error === AuthErrorCode.USERNAME_TAKEN) {
                    formApi.setFieldMeta('username', (prev) => ({
                        ...prev,
                        errorMap: { ...prev.errorMap, onSubmit: message }
                    }));
                } else {
                    formApi.setErrorMap({ onSubmit: { form: message, fields: {} } });
                }
                return;
            }
            created.current = result.value.state;
            setCreatedState(created.current);
        }
    });

    if (!tokenCheck.ok) {
        return (
            <MessagePage
                data-testid='verify'
                title={t('auth.verify.title')}
                action={<LoginButton label={t('auth.register.backToLogin')} />}
            >
                <FormError
                    message={t(authErrorKey(tokenCheck.error))}
                    data-testid='verify-error'
                />
            </MessagePage>
        );
    }

    if (createdState) {
        return (
            <MessagePage
                data-testid='verify'
                title={t('auth.verify.title')}
                action={<LoginButton label={t('auth.verify.toLogin')} />}
            >
                <Notice
                    variant={createdState === UserState.ACTIVE ? 'success' : 'info'}
                    data-testid='verify-created'
                >
                    {createdState === UserState.ACTIVE ? t('auth.verify.created') : t('auth.verify.createdPending')}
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
            <Page
                data-testid='verify'
                title={t('auth.verify.title')}
            >
                <Section>
                    <Notice>{t('auth.verify.intro', { email: tokenCheck.value.email })}</Notice>
                    <Grid maxRows={1}>
                        <Column>
                            <form.AppField name='username'>
                                {(field) => (
                                    <field.Input
                                        data-testid='verify-username'
                                        label={t('auth.verify.username')}
                                        autoComplete='username'
                                        required
                                    />
                                )}
                            </form.AppField>
                            <p className='text-sm text-secondary'>{t('auth.verify.usernameHint')}</p>
                        </Column>
                        <Column>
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
                            <p className='text-sm text-secondary'>{t('auth.verify.passwordHint')}</p>
                        </Column>
                        <Column>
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
                        </Column>
                    </Grid>
                    <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                        {(error) => <FormError message={error} />}
                    </form.Subscribe>

                    <Flex>
                        <form.AppForm>
                            <form.SubscribeButton data-testid='verify-submit'>{t('auth.verify.submit')}</form.SubscribeButton>
                        </form.AppForm>
                    </Flex>
                </Section>
            </Page>
        </form>
    );
}
