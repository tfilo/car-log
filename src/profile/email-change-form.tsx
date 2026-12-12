import { useState } from 'react';
import { Column, Flex, Grid, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { usePasswordVisibility } from '../auth/use-password-visibility';
import { FormError } from '../components/form-error';
import { runAction } from '../run-action';
import { profileErrorKey } from './profile-error-key';
import { ProfileErrorCode } from './profile.errors';
import { requestEmailChangeFn } from './profile.functions';
import { emailChangeSchema } from './profile.schema';

/** The refusals that are about one typed value, shown under its field rather than for the whole form. */
const fieldOfError: Partial<Record<string, 'email' | 'currentPassword'>> = {
    [ProfileErrorCode.EMAIL_TAKEN]: 'email',
    [ProfileErrorCode.EMAIL_UNCHANGED]: 'email',
    [ProfileErrorCode.WRONG_PASSWORD]: 'currentPassword'
};

const emptyValues = { email: '', currentPassword: '' };

/** Sends a verification link to a new email, after checking the current password. The email changes only when the link is used. */
export function EmailChangeForm({ username, email }: Readonly<{ username: string; email: string }>) {
    const { t } = useTranslation();
    const currentPassword = usePasswordVisibility();
    const [sentTo, setSentTo] = useState<string | null>(null);

    const form = useAppForm({
        defaultValues: emptyValues,
        validators: {
            onChange: emailChangeSchema
        },
        onSubmit: async ({ value, formApi }) => {
            setSentTo(null);
            const result = await runAction(() => requestEmailChangeFn({ data: value }));
            if (!result.ok) {
                const message = t(profileErrorKey(result.error));
                const field = fieldOfError[result.error];
                if (field) {
                    formApi.setFieldMeta(field, (prev) => ({ ...prev, errorMap: { ...prev.errorMap, onSubmit: message } }));
                } else {
                    formApi.setErrorMap({ onSubmit: { form: message, fields: {} } });
                }
                return;
            }
            formApi.reset(emptyValues);
            setSentTo(value.email.trim());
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
            {/* Lets the browser's password manager fill in the current password of the right User. */}
            <input
                type='hidden'
                name='username'
                autoComplete='username'
                value={username}
            />
            <Section
                title={t('profile.email.title')}
                hasBorder
            >
                <p data-testid='profile-email-current'>{t('profile.email.current', { email })}</p>
                <Grid maxRows={1}>
                    <Column>
                        <form.AppField name='email'>
                            {(field) => (
                                <field.Input
                                    data-testid='profile-email'
                                    label={t('profile.email.email')}
                                    type='email'
                                    autoComplete='email'
                                    required
                                />
                            )}
                        </form.AppField>
                    </Column>
                    <Column>
                        <form.AppField name='currentPassword'>
                            {(field) => (
                                <field.Input
                                    data-testid='profile-email-current-password'
                                    label={t('profile.email.currentPassword')}
                                    autoComplete='current-password'
                                    required
                                    {...currentPassword}
                                />
                            )}
                        </form.AppField>
                    </Column>
                    <Column>
                        <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                            {(error) => (
                                <FormError
                                    message={error}
                                    data-testid='profile-email-error'
                                />
                            )}
                        </form.Subscribe>
                        {sentTo && (
                            <p
                                role='status'
                                data-testid='profile-email-sent'
                            >
                                {t('profile.email.sent', { email: sentTo })}
                            </p>
                        )}
                    </Column>
                </Grid>
                <Flex>
                    <form.AppForm>
                        <form.SubscribeButton data-testid='profile-email-submit'>{t('profile.email.submit')}</form.SubscribeButton>
                    </form.AppForm>
                </Flex>
            </Section>
        </form>
    );
}
