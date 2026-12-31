/* eslint-disable react-refresh/only-export-components */
import { Link, createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { Button, Column, Flex, Grid, Notice, Page, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { requestPasswordResetFn } from '../auth/auth.functions';
import { passwordResetRequestSchema } from '../auth/auth.schema';
import { authErrorKey } from '../auth/auth-error-key';
import { LINK_VALID_HOURS } from '../auth/link-validity';
import { runAction } from '../run-action';
import { showToast } from '../components/toast';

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
    const router = useRouter();

    const form = useAppForm({
        defaultValues: { identifier: '' },
        validators: {
            onChange: passwordResetRequestSchema
        },
        onSubmit: async ({ value }) => {
            const result = await runAction(() => requestPasswordResetFn({ data: value }));
            if (!result.ok) {
                showToast('error', t(authErrorKey(result.error)), { testId: 'form-error' });
                return;
            }
            // The same message whether or not the User exists, so the page does not reveal who is a User.
            showToast('info', t('auth.forgotPassword.sent', { validHours: LINK_VALID_HOURS['password-reset'] }), {
                testId: 'forgot-password-sent'
            });
            await router.navigate({ to: '/login' });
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
                    <Notice>{t('auth.forgotPassword.intro')}</Notice>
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
