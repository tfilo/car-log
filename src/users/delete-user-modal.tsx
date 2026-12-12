import { Modal, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { FormError } from '../components/form-error';
import { runAction } from '../run-action';
import { usersErrorKey } from './users-error-key';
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
                value.username === user.username ? undefined : { fields: { username: t('users.deleteModal.mismatch') } }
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

    return (
        <Modal
            data-testid='users-delete-modal'
            openModal
            variant='danger'
            title={t('users.deleteModal.title')}
            confirmLabel={t('users.deleteModal.confirm')}
            closedby='closerequest'
            onClose={async (confirm) => {
                if (confirm) {
                    await form.handleSubmit();
                } else {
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
                    <p>{t('users.deleteModal.body', { username: user.username })}</p>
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
                    <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                        {(error) => (
                            <FormError
                                data-testid='users-delete-error'
                                message={error}
                            />
                        )}
                    </form.Subscribe>
                </form>
            }
        />
    );
}
