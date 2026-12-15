/* eslint-disable react-refresh/only-export-components */
import { useState } from 'react';
import { Link, createFileRoute, redirect } from '@tanstack/react-router';
import { Button, Column, Flex, Grid, Notice, Page, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { getRegistrationEnabled, startRegistrationFn } from '../../auth/auth.functions';
import { registrationStartSchema } from '../../auth/auth.schema';
import { authErrorKey } from '../../auth/auth-error-key';
import { runAction } from '../../run-action';
import { FormError } from '../../components/form-error';
import { MessagePage } from '../../components/message-page';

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
    const [sentTo, setSentTo] = useState<string>();

    const form = useAppForm({
        defaultValues: { email: '' },
        validators: {
            onChange: registrationStartSchema
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction(() => startRegistrationFn({ data: value }));
            if (!result.ok) {
                formApi.setErrorMap({
                    onSubmit: {
                        form: t(authErrorKey(result.error)),
                        fields: {}
                    }
                });
                return;
            }
            setSentTo(registrationStartSchema.parse(value).email);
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

    if (sentTo) {
        return (
            <MessagePage
                data-testid='register'
                title={t('auth.register.title')}
                action={backToLogin}
            >
                <Notice
                    variant='success'
                    data-testid='register-email-sent'
                >
                    {t('auth.register.emailSent', { email: sentTo })}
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
                    <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                        {(error) => <FormError message={error} />}
                    </form.Subscribe>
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
