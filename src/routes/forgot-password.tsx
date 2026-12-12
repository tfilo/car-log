/* eslint-disable react-refresh/only-export-components */
import { useState } from 'react';
import { Link, createFileRoute, redirect } from '@tanstack/react-router';
import { Button, Column, Flex, Grid, Page, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { requestPasswordResetFn } from '../auth/auth.functions';
import { passwordResetRequestSchema } from '../auth/auth.schema';
import { authErrorKey } from '../auth/auth-error-key';
import { runAction } from '../run-action';
import { FormError } from '../components/form-error';

// "Zabudnuté heslo": the User enters a username or email and gets a link to set a new password.
// Works whether or not Registration is enabled.
export const Route = createFileRoute('/forgot-password')({
    beforeLoad: ({ context }) => {
        if (context.user) {
            throw redirect({ to: '/' });
        }
    },
    component: ForgotPasswordPage
});

function ForgotPasswordPage() {
    const { t } = useTranslation();
    const [sent, setSent] = useState(false);

    const form = useAppForm({
        defaultValues: { identifier: '' },
        validators: {
            onChange: passwordResetRequestSchema
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction(() => requestPasswordResetFn({ data: value }));
            if (!result.ok) {
                formApi.setErrorMap({
                    onSubmit: {
                        form: t(authErrorKey(result.error)),
                        fields: {}
                    }
                });
                return;
            }
            setSent(true);
        }
    });

    const backToLogin = (
        <Button
            as={Link}
            to='/login'
            variant='transparent'
            textDecoration='underline'
            data-testid='forgot-password-login'
        >
            {t('auth.forgotPassword.backToLogin')}
        </Button>
    );

    if (sent) {
        return (
            <Page
                data-testid='forgot-password'
                title={t('auth.forgotPassword.title')}
            >
                <Section>
                    {/* The same message whether or not the User exists, so the page does not reveal who has an account. */}
                    <p data-testid='forgot-password-sent'>{t('auth.forgotPassword.sent')}</p>
                    <Flex justify='start'>{backToLogin}</Flex>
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
            <Page
                data-testid='forgot-password'
                title={t('auth.forgotPassword.title')}
            >
                <Section>
                    <p>{t('auth.forgotPassword.intro')}</p>
                    <Grid maxRows={1}>
                        <Column>
                            <form.AppField name='identifier'>
                                {(field) => (
                                    <field.Input
                                        data-testid='forgot-password-identifier'
                                        label={t('auth.forgotPassword.identifier')}
                                        autoComplete='username'
                                        required
                                    />
                                )}
                            </form.AppField>
                            <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                                {(error) => <FormError message={error} />}
                            </form.Subscribe>
                        </Column>
                    </Grid>
                    <Flex justify='between'>
                        {backToLogin}
                        <form.AppForm>
                            <form.SubscribeButton data-testid='forgot-password-submit'>
                                {t('auth.forgotPassword.submit')}
                            </form.SubscribeButton>
                        </form.AppForm>
                    </Flex>
                </Section>
            </Page>
        </form>
    );
}
