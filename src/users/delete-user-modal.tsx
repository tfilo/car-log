import { Notice, useAppForm } from '@tfilo/tope-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { FormModal } from '../components/form-modal';
import { placeRefusal } from '../form-refusal';
import { runAction } from '../run-action';
import { usersErrorKey } from './users-error-key';
import { UsersErrorCode } from './users.errors';
import { deleteUserFn } from './users.functions';
import { confirmsUsername } from './users.schema';
import type { UserListItem } from './users.server';

/** The field a refusal is about, shown under that field; any other refusal is shown in a toast. */
const fieldOfError = {
    [UsersErrorCode.USERNAME_MISMATCH]: 'username'
} as const;

/**
 * Permanent delete of a Disabled User. The Admin confirms by typing the User's username; the server checks it again.
 * Rendered only while a User is chosen, so each User starts with an empty field.
 */
export function DeleteUserModal({
    user,
    onCancel,
    onDeleted
}: Readonly<{ user: UserListItem; onCancel: () => void; onDeleted: (user: UserListItem) => Promise<void> }>) {
    const { t } = useTranslation();
    const toastContainerId = useId();

    const form = useAppForm({
        defaultValues: { username: '' },
        validators: {
            onChange: ({ value }) =>
                confirmsUsername(value.username, user.username)
                    ? undefined
                    : { fields: { username: t(usersErrorKey(UsersErrorCode.USERNAME_MISMATCH)) } }
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction(() => deleteUserFn({ data: { userId: user.id, username: value.username } }));
            if (!result.ok) {
                placeRefusal(
                    formApi,
                    fieldOfError,
                    { error: result.error, message: t(usersErrorKey(result.error)) },
                    { testId: 'users-delete-error', containerId: toastContainerId }
                );
                return;
            }
            await onDeleted(user);
        }
    });

    return (
        <FormModal
            data-testid='users-delete-modal'
            open
            variant='danger'
            title={t('users.deleteModal.title')}
            confirmLabel={t('users.deleteModal.confirm')}
            onSubmit={() => form.handleSubmit()}
            onCancel={onCancel}
            toastContainerId={toastContainerId}
        >
            <Notice variant='warning'>{t('users.deleteModal.body', { username: user.username })}</Notice>
            <form.AppField name='username'>
                {(field) => (
                    <field.Input
                        data-testid='users-delete-username'
                        label={t('users.deleteModal.label', { username: user.username })}
                        autoComplete='off'
                        required
                    />
                )}
            </form.AppField>
        </FormModal>
    );
}
