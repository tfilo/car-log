import { Column, Flex, Grid, Notice, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { LINK_VALID_HOURS } from '../auth/link-validity';
import { usePasswordVisibility } from '../auth/use-password-visibility';
import { showToast } from '../components/toast';
import { placeRefusal } from '../form-refusal';
import { runAction } from '../run-action';
import { profileErrorKey } from './profile-error-key';
import { ProfileErrorCode } from './profile.errors';
import { requestEmailChangeFn } from './profile.functions';
import { emailChangeSchema } from './profile.schema';

/** The field a refusal is about, shown under that field; any other refusal is shown in a toast. */
const fieldOfError = {
    [ProfileErrorCode.EMAIL_TAKEN]: 'email',
    [ProfileErrorCode.EMAIL_UNCHANGED]: 'email',
    [ProfileErrorCode.WRONG_PASSWORD]: 'currentPassword'
} as const;

const emptyValues = { email: '', currentPassword: '' };

/** Sends a verification link to a new email, after checking the current password. The email changes only when the link is used. */
export function EmailChangeForm({ username, email }: Readonly<{ username: string; email: string }>) {
    const { t } = useTranslation();
    const currentPassword = usePasswordVisibility();

    const form = useAppForm({
        defaultValues: emptyValues,
        validators: {
            onChange: emailChangeSchema
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction(() => requestEmailChangeFn({ data: value }));
            if (!result.ok) {
                placeRefusal(
                    formApi,
                    fieldOfError,
                    { error: result.error, message: t(profileErrorKey(result.error)) },
                    { testId: 'profile-email-error' }
                );
                return;
            }
            formApi.reset(emptyValues);
            showToast('success', t('profile.email.sent', { email: value.email.trim(), validHours: LINK_VALID_HOURS.verification }), {
                testId: 'profile-email-sent'
            });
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
                <Notice data-testid='profile-email-current'>{t('profile.email.current', { email })}</Notice>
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
