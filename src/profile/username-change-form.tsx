import { useRouter } from '@tanstack/react-router';
import { Column, Flex, Grid, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { showToast } from '../components/toast';
import { runAction } from '../run-action';
import { profileErrorKey } from './profile-error-key';
import { ProfileErrorCode } from './profile.errors';
import { changeUsernameFn } from './profile.functions';
import { usernameChangeSchema } from './profile.schema';

/** Changes the User's username. */
export function UsernameChangeForm({ username }: Readonly<{ username: string }>) {
    const { t } = useTranslation();
    const router = useRouter();

    const form = useAppForm({
        defaultValues: { username },
        validators: {
            onChange: usernameChangeSchema
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction(() => changeUsernameFn({ data: value }));
            if (!result.ok) {
                const message = t(profileErrorKey(result.error));
                if (result.error === ProfileErrorCode.USERNAME_TAKEN) {
                    formApi.setFieldMeta('username', (prev) => ({ ...prev, errorMap: { ...prev.errorMap, onSubmit: message } }));
                } else {
                    showToast('error', message, { testId: 'profile-username-error' });
                }
                return;
            }
            showToast('success', t('profile.username.done', { username: value.username }), { testId: 'profile-username-done' });
            // Reloads the current User, so every page shows the new username.
            await router.invalidate();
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
            <Section
                title={t('profile.username.title')}
                hasBorder
            >
                <Grid maxRows={1}>
                    <Column>
                        <form.AppField name='username'>
                            {(field) => (
                                <field.Input
                                    data-testid='profile-username'
                                    label={t('profile.username.username')}
                                    autoComplete='username'
                                    required
                                />
                            )}
                        </form.AppField>
                        <p className='text-sm text-secondary'>{t('profile.username.usernameHint')}</p>
                    </Column>
                </Grid>
                <Flex>
                    <form.AppForm>
                        <form.SubscribeButton data-testid='profile-username-submit'>{t('profile.username.submit')}</form.SubscribeButton>
                    </form.AppForm>
                </Flex>
            </Section>
        </form>
    );
}
