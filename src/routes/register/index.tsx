/* eslint-disable react-refresh/only-export-components */
import { Link, createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { Button, Column, Flex, Grid, Page, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { getRegistrationEnabled, startRegistrationFn } from '../../auth/auth.functions';
import { registrationStartSchema } from '../../auth/auth.schema';
import { authErrorKey } from '../../auth/auth-error-key';
import { LINK_VALID_HOURS } from '../../auth/link-validity';
import { runAction } from '../../run-action';
import { showToast } from '../../components/toast';

// Step 1 of Registration: the visitor enters an email and gets a verification link.
export const Route = createFileRoute('/register/')({
    beforeLoad: async ({ context }) => {
        if (context.user) {
            throw redirect({ to: '/' });
        }
        // With Registration off the page does not exist; its server functions refuse requests as well.
        if (!(await getRegistrationEnabled())) {
            throw redirect({ to: '/login' });
        }
    },
    component: RegisterPage
});

function RegisterPage() {
    const { t } = useTranslation();
    const router = useRouter();

    const form = useAppForm({
        defaultValues: { email: '' },
        validators: {
            onChange: registrationStartSchema
        },
        onSubmit: async ({ value }) => {
            const result = await runAction(() => startRegistrationFn({ data: value }));
            if (!result.ok) {
                showToast('error', t(authErrorKey(result.error)), { testId: 'form-error' });
                return;
            }
            const { email } = registrationStartSchema.parse(value);
            showToast('success', t('auth.register.emailSent', { email, validHours: LINK_VALID_HOURS.verification }), {
                testId: 'register-email-sent'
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
            data-testid='register-login'
        >
            {t('auth.register.backToLogin')}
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
                data-testid='register'
                title={t('auth.register.title')}
            >
                <Section>
                    <Grid maxRows={1}>
                        <Column>
                            <form.AppField name='email'>
                                {(field) => (
                                    <field.Input
                                        data-testid='register-email'
                                        label={t('auth.register.email')}
                                        type='email'
                                        autoComplete='email'
                                        required
                                    />
                                )}
                            </form.AppField>
                        </Column>
                    </Grid>
                    <Flex justify='between'>
                        {backToLogin}
                        <form.AppForm>
                            <form.SubscribeButton data-testid='register-submit'>{t('auth.register.submit')}</form.SubscribeButton>
                        </form.AppForm>
                    </Flex>
                </Section>
            </Page>
        </form>
    );
}
