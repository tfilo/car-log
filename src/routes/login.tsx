/* eslint-disable react-refresh/only-export-components */
import { Link, createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { Button, Column, Flex, Grid, Page, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { getRegistrationEnabled, loginFn } from '../auth/auth.functions';
import { loginSchema } from '../auth/auth.schema';
import { safeRedirect } from '../auth/safe-redirect';
import { usePasswordVisibility } from '../auth/use-password-visibility';
import { authErrorKey } from '../auth/auth-error-key';
import { runAction } from '../run-action';
import { FormError } from '../components/form-error';

export const Route = createFileRoute('/login')({
    // `redirect` is the page the User wanted before being sent here.
    validateSearch: z.object({ redirect: z.string().optional().catch(undefined) }),
    beforeLoad: ({ context }) => {
        if (context.user) {
            throw redirect({ to: '/' });
        }
    },
    loader: async () => ({ registrationEnabled: await getRegistrationEnabled() }),
    component: LoginPage
});

function LoginPage() {
    const { t } = useTranslation();
    const router = useRouter();
    const { registrationEnabled } = Route.useLoaderData();
    const search = Route.useSearch();
    const password = usePasswordVisibility();

    const form = useAppForm({
        defaultValues: { identifier: '', password: '' },
        validators: {
            onChange: loginSchema
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction(() => loginFn({ data: value }));
            if (!result.ok) {
                formApi.setErrorMap({
                    onSubmit: {
                        form: t(authErrorKey(result.error)),
                        fields: {}
                    }
                });
                return;
            }
            await router.navigate({ href: safeRedirect(search.redirect) });
        }
    });

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                void form.handleSubmit();
            }}
            noValidate
        >
            <Page
                data-testid='login'
                title={t('auth.login.title')}
            >
                <Section>
                    <Grid maxRows={1}>
                        <Column>
                            <form.AppField name='identifier'>
                                {(field) => (
                                    <field.Input
                                        data-testid='login-identifier'
                                        label={t('auth.login.identifier')}
                                        autoComplete='username'
                                        required
                                    />
                                )}
                            </form.AppField>
                        </Column>
                        <Column>
                            <form.AppField name='password'>
                                {(field) => (
                                    <field.Input
                                        data-testid='login-password'
                                        label={t('auth.login.password')}
                                        autoComplete='current-password'
                                        required
                                        {...password}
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
                    <Flex justify='between'>
                        <Flex
                            direction='column'
                            gap='none'
                        >
                            <Button
                                as={Link}
                                to='/forgot-password'
                                variant='transparent'
                                textDecoration='underline'
                                data-testid='login-forgot-password'
                            >
                                {t('auth.login.forgotPassword')}
                            </Button>
                            {registrationEnabled && (
                                <Button
                                    as={Link}
                                    to='/register'
                                    variant='transparent'
                                    textDecoration='underline'
                                    data-testid='login-register'
                                >
                                    {t('auth.login.register')}
                                </Button>
                            )}
                        </Flex>
                        <form.AppForm>
                            <form.SubscribeButton data-testid='login-submit'>{t('auth.login.submit')}</form.SubscribeButton>
                        </form.AppForm>
                    </Flex>
                </Section>
            </Page>
        </form>
    );
}
