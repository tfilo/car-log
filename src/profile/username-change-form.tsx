import { useState } from 'react';
import { useRouter } from '@tanstack/react-router';
import { Column, Flex, Grid, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { FormError } from '../components/form-error';
import { runAction } from '../run-action';
import { profileErrorKey } from './profile-error-key';
import { ProfileErrorCode } from './profile.errors';
import { changeUsernameFn } from './profile.functions';
import { usernameChangeSchema } from './profile.schema';

/** Changes the User's username. */
export function UsernameChangeForm({ username }: Readonly<{ username: string }>) {
    const { t } = useTranslation();
    const router = useRouter();
    const [changedTo, setChangedTo] = useState<string | null>(null);

    const form = useAppForm({
        defaultValues: { username },
        validators: {
            onChange: usernameChangeSchema
        },
        onSubmit: async ({ value, formApi }) => {
            setChangedTo(null);
            const result = await runAction(() => changeUsernameFn({ data: value }));
            if (!result.ok) {
                const message = t(profileErrorKey(result.error));
                if (result.error === ProfileErrorCode.USERNAME_TAKEN) {
                    formApi.setFieldMeta('username', (prev) => ({ ...prev, errorMap: { ...prev.errorMap, onSubmit: message } }));
                } else {
                    formApi.setErrorMap({ onSubmit: { form: message, fields: {} } });
                }
                return;
            }
            setChangedTo(value.username);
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
                                    placeholder={t('profile.username.usernameHint')}
                                    autoComplete='username'
                                    required
                                />
                            )}
                        </form.AppField>
                    </Column>
                    <Column>
                        <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                            {(error) => (
                                <FormError
                                    message={error}
                                    data-testid='profile-username-error'
                                />
                            )}
                        </form.Subscribe>
                        {changedTo && (
                            <p
                                role='status'
                                data-testid='profile-username-done'
                            >
                                {t('profile.username.done', { username: changedTo })}
                            </p>
                        )}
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
