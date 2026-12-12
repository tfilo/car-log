import { useState } from 'react';
import { Column, Flex, Grid, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { usePasswordVisibility } from '../auth/use-password-visibility';
import { FormError } from '../components/form-error';
import { runAction } from '../run-action';
import { profileErrorKey } from './profile-error-key';
import { ProfileErrorCode } from './profile.errors';
import { changePasswordFn } from './profile.functions';
import { passwordChangeSchema } from './profile.schema';

const emptyValues = { currentPassword: '', password: '', passwordConfirmation: '' };

/** Changes the User's password after they type their current one. Every other session of theirs ends. */
export function PasswordChangeForm({ username }: Readonly<{ username: string }>) {
    const { t } = useTranslation();
    const currentPassword = usePasswordVisibility();
    const password = usePasswordVisibility();
    const passwordConfirmation = usePasswordVisibility();
    const [done, setDone] = useState(false);

    const form = useAppForm({
        defaultValues: emptyValues,
        validators: {
            onChange: passwordChangeSchema
        },
        onSubmit: async ({ value, formApi }) => {
            setDone(false);
            const result = await runAction(() => changePasswordFn({ data: value }));
            if (!result.ok) {
                const message = t(profileErrorKey(result.error));
                if (result.error === ProfileErrorCode.WRONG_PASSWORD) {
                    formApi.setFieldMeta('currentPassword', (prev) => ({ ...prev, errorMap: { ...prev.errorMap, onSubmit: message } }));
                } else {
                    formApi.setErrorMap({ onSubmit: { form: message, fields: {} } });
                }
                return;
            }
            formApi.reset(emptyValues);
            setDone(true);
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
            {/* Lets the browser's password manager tie the new password to the right User. */}
            <input
                type='hidden'
                name='username'
                autoComplete='username'
                value={username}
            />
            <Section
                title={t('profile.password.title')}
                hasBorder
            >
                <p>{t('profile.password.passwordHint')}</p>
                <Grid maxRows={1}>
                    <Column>
                        <form.AppField name='currentPassword'>
                            {(field) => (
                                <field.Input
                                    data-testid='profile-current-password'
                                    label={t('profile.password.currentPassword')}
                                    autoComplete='current-password'
                                    required
                                    {...currentPassword}
                                />
                            )}
                        </form.AppField>
                    </Column>
                    <Column>
                        <form.AppField name='password'>
                            {(field) => (
                                <field.Input
                                    data-testid='profile-password'
                                    label={t('profile.password.password')}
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
                                    data-testid='profile-password-confirmation'
                                    label={t('profile.password.passwordConfirmation')}
                                    autoComplete='new-password'
                                    required
                                    {...passwordConfirmation}
                                />
                            )}
                        </form.AppField>
                    </Column>
                    <Column>
                        <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                            {(error) => (
                                <FormError
                                    message={error}
                                    data-testid='profile-password-error'
                                />
                            )}
                        </form.Subscribe>
                        {done && (
                            <p
                                role='status'
                                data-testid='profile-password-done'
                            >
                                {t('profile.password.done')}
                            </p>
                        )}
                    </Column>
                </Grid>
                <Flex>
                    <form.AppForm>
                        <form.SubscribeButton data-testid='profile-password-submit'>{t('profile.password.submit')}</form.SubscribeButton>
                    </form.AppForm>
                </Flex>
            </Section>
        </form>
    );
}
