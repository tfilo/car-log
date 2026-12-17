import { Column, Flex, Grid, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { usePasswordVisibility } from '../auth/use-password-visibility';
import { showToast } from '../components/toast';
import { placeRefusal } from '../form-refusal';
import { runAction } from '../run-action';
import { profileErrorKey } from './profile-error-key';
import { ProfileErrorCode } from './profile.errors';
import { changePasswordFn } from './profile.functions';
import { passwordChangeSchema } from './profile.schema';

/** The field a refusal is about, shown under that field; any other refusal is shown in a toast. */
const fieldOfError = {
    [ProfileErrorCode.WRONG_PASSWORD]: 'currentPassword'
} as const;

const emptyValues = { currentPassword: '', password: '', passwordConfirmation: '' };

/** Changes the User's password after they type their current one. Every other session of theirs ends. */
export function PasswordChangeForm({ username }: Readonly<{ username: string }>) {
    const { t } = useTranslation();
    const currentPassword = usePasswordVisibility();
    const password = usePasswordVisibility();
    const passwordConfirmation = usePasswordVisibility();

    const form = useAppForm({
        defaultValues: emptyValues,
        validators: {
            onChange: passwordChangeSchema
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction(() => changePasswordFn({ data: value }));
            if (!result.ok) {
                placeRefusal(
                    formApi,
                    fieldOfError,
                    { error: result.error, message: t(profileErrorKey(result.error)) },
                    { testId: 'profile-password-error' }
                );
                return;
            }
            formApi.reset(emptyValues);
            showToast('success', t('profile.password.done'), { testId: 'profile-password-done' });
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
                        <p className='text-sm text-secondary'>{t('profile.password.passwordHint')}</p>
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
