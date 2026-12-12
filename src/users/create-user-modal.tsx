import { Column, Grid, Modal, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { FormError } from '../components/form-error';
import { Role } from '../generated/prisma/enums';
import { runAction } from '../run-action';
import { usersErrorKey } from './users-error-key';
import { UsersErrorCode } from './users.errors';
import { createUserFn } from './users.functions';
import { createUserSchema } from './users.schema';
import type { DecisionOutcome } from './users.server';

const fieldOfError = {
    [UsersErrorCode.USERNAME_TAKEN]: 'username',
    [UsersErrorCode.EMAIL_TAKEN]: 'email'
} as const;

/**
 * The Admin creates a User from an email, a username and a Role. The modal stays open until the User is created or the
 * Admin cancels; `onCreated` is told whether the new User was emailed their link.
 */
export function CreateUserModal({
    open,
    onCancel,
    onCreated
}: Readonly<{ open: boolean; onCancel: () => void; onCreated: (outcome: DecisionOutcome) => Promise<void> }>) {
    const { t } = useTranslation();

    const form = useAppForm({
        defaultValues: { email: '', username: '', role: Role.USER as string },
        validators: {
            onChange: createUserSchema
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction(() => createUserFn({ data: createUserSchema.parse(value) }));
            if (!result.ok) {
                const message = t(usersErrorKey(result.error));
                if (result.error === UsersErrorCode.USERNAME_TAKEN || result.error === UsersErrorCode.EMAIL_TAKEN) {
                    formApi.setFieldMeta(fieldOfError[result.error], (prev) => ({
                        ...prev,
                        errorMap: { ...prev.errorMap, onSubmit: message }
                    }));
                } else {
                    formApi.setErrorMap({ onSubmit: { form: message, fields: {} } });
                }
                return;
            }
            formApi.reset();
            await onCreated(result.value);
        }
    });

    return (
        <Modal
            data-testid='users-create-modal'
            openModal={open}
            size='large'
            title={t('users.createModal.title')}
            confirmLabel={t('users.createModal.confirm')}
            closedby='closerequest'
            onClose={async (confirm) => {
                if (confirm) {
                    await form.handleSubmit();
                } else {
                    form.reset();
                    onCancel();
                }
            }}
            body={
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        void form.handleSubmit();
                    }}
                    noValidate
                >
                    <p>{t('users.createModal.intro')}</p>
                    <Grid maxRows={1}>
                        <Column>
                            <form.AppField name='email'>
                                {(field) => (
                                    <field.Input
                                        data-testid='users-create-email'
                                        label={t('users.columns.email')}
                                        type='email'
                                        autoComplete='off'
                                        required
                                    />
                                )}
                            </form.AppField>
                        </Column>
                        <Column>
                            <form.AppField name='username'>
                                {(field) => (
                                    <field.Input
                                        data-testid='users-create-username'
                                        label={t('users.columns.username')}
                                        autoComplete='off'
                                        required
                                    />
                                )}
                            </form.AppField>
                        </Column>
                        <Column>
                            <form.AppField name='role'>
                                {(field) => (
                                    <field.Select
                                        data-testid='users-create-role'
                                        label={t('users.columns.role')}
                                        compact
                                        required
                                        options={Object.values(Role).map((role) => ({ value: role, label: t(`users.role.${role}`) }))}
                                    />
                                )}
                            </form.AppField>
                        </Column>
                    </Grid>
                    <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                        {(error) => (
                            <FormError
                                data-testid='users-create-error'
                                message={error}
                            />
                        )}
                    </form.Subscribe>
                </form>
            }
        />
    );
}
