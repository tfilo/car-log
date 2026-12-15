import { useSelector } from '@tanstack/react-form';
import { Notice, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { FormModal } from '../components/form-modal';
import { runAction } from '../run-action';
import { usersErrorKey } from './users-error-key';
import { UsersErrorCode } from './users.errors';
import { deleteUserFn } from './users.functions';
import type { UserListItem } from './users.server';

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

    const form = useAppForm({
        defaultValues: { username: '' },
        validators: {
            onChange: ({ value }) =>
                value.username === user.username ? undefined : { fields: { username: t(usersErrorKey(UsersErrorCode.USERNAME_MISMATCH)) } }
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction(() => deleteUserFn({ data: { userId: user.id, username: value.username } }));
            if (!result.ok) {
                formApi.setErrorMap({ onSubmit: { form: t(usersErrorKey(result.error)), fields: {} } });
                return;
            }
            await onDeleted(user);
        }
    });

    const submitError = useSelector(form.store, (state) => state.errorMap.onSubmit);

    return (
        <FormModal
            data-testid='users-delete-modal'
            open
            variant='danger'
            title={t('users.deleteModal.title')}
            confirmLabel={t('users.deleteModal.confirm')}
            onSubmit={() => form.handleSubmit()}
            onCancel={onCancel}
            error={submitError}
            errorTestId='users-delete-error'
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
