/* eslint-disable react-refresh/only-export-components */
import { CheckIcon, XMarkIcon } from '@heroicons/react/16/solid';
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { Button, Flex, Modal, Page, Table, Tag, createColumns } from '@tfilo/tope-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usersErrorKey } from '../../users/users-error-key';
import { approveUserFn, listUsersFn, rejectUserFn } from '../../users/users.functions';
import type { UserListItem } from '../../users/users.server';
import { FormError } from '../../components/form-error';
import { Role, UserState } from '../../generated/prisma/enums';
import { runAction } from '../../run-action';

// Používatelia: the Admin's list of every User, with Approval of Pending ones.
export const Route = createFileRoute('/_authenticated/users')({
    // Guards the page only; the server functions check that the User is an Admin themselves.
    beforeLoad: ({ context }) => {
        if (context.user.role !== Role.ADMIN) {
            throw redirect({ to: '/' });
        }
    },
    loader: () => runAction(() => listUsersFn()),
    component: UsersPage
});

const stateTagVariant = {
    [UserState.PENDING]: 'secondary',
    [UserState.ACTIVE]: 'primary',
    [UserState.DISABLED]: 'danger'
} as const;

/**
 * What each Approval decision calls, the message that confirms it, and the warning when the decision was saved but the
 * person could not be emailed.
 */
const decisions = {
    approve: { serverFn: approveUserFn, successKey: 'users.approved', notNotifiedKey: 'users.approvedNotNotified' },
    reject: { serverFn: rejectUserFn, successKey: 'users.rejected', notNotifiedKey: 'users.rejectedNotNotified' }
} as const;

type Decision = keyof typeof decisions;

/** What the page tells the Admin after an action: a confirmation, a warning that the person was not emailed, or why it failed. */
type Notice = { kind: 'success' | 'warning' | 'error'; message: string };

function UsersPage() {
    const { t } = useTranslation();
    const router = useRouter();
    const result = Route.useLoaderData();
    const [notice, setNotice] = useState<Notice | null>(null);
    const [busyUserId, setBusyUserId] = useState<string | null>(null);
    const [rejecting, setRejecting] = useState<UserListItem | null>(null);

    /** Approves or rejects a Pending User, then tells the Admin how it went. */
    const decide = async (user: UserListItem, decision: Decision) => {
        setBusyUserId(user.id);
        setNotice(null);
        const { serverFn, successKey, notNotifiedKey } = decisions[decision];
        const outcome = await runAction(() => serverFn({ data: { userId: user.id } }));
        if (!outcome.ok) {
            setNotice({ kind: 'error', message: t(usersErrorKey(outcome.error)) });
        } else if (outcome.value.notified) {
            setNotice({ kind: 'success', message: t(successKey, { username: outcome.value.username }) });
        } else {
            setNotice({ kind: 'warning', message: t(notNotifiedKey, { username: outcome.value.username, email: outcome.value.email }) });
        }
        // Reloads the list in every case: the decision is saved even when the email failed, and a refusal usually means
        // another Admin already decided.
        await router.invalidate();
        setBusyUserId(null);
    };

    const columns = createColumns<UserListItem>([
        { header: t('users.columns.username'), accessor: 'username' },
        { header: t('users.columns.email'), accessor: 'email' },
        { header: t('users.columns.role'), accessor: 'role', formatter: (role) => t(`users.role.${role}`) },
        {
            header: t('users.columns.state'),
            accessor: 'state',
            cell: (user) => (
                <Tag
                    data-testid={`users-state-${user.username}`}
                    label={t(`users.state.${user.state}`)}
                    variant={stateTagVariant[user.state]}
                />
            )
        },
        {
            header: t('users.columns.actions'),
            accessor: 'id',
            cell: (user) =>
                user.state === UserState.PENDING ? (
                    <Flex>
                        <Button
                            data-testid={`users-approve-${user.username}`}
                            icon={CheckIcon}
                            disabled={busyUserId !== null}
                            onClick={() => decide(user, 'approve')}
                        >
                            {t('users.approve')}
                        </Button>
                        <Button
                            data-testid={`users-reject-${user.username}`}
                            icon={XMarkIcon}
                            variant='danger'
                            disabled={busyUserId !== null}
                            onClick={() => setRejecting(user)}
                        >
                            {t('users.reject')}
                        </Button>
                    </Flex>
                ) : null
        }
    ]);

    return (
        <Page
            data-testid='users'
            title={t('users.title')}
        >
            {result.ok ? (
                <>
                    {notice?.kind === 'success' && (
                        <p
                            role='status'
                            data-testid='users-notice'
                        >
                            {notice.message}
                        </p>
                    )}
                    {notice?.kind === 'warning' && (
                        <p
                            role='alert'
                            className='text-warning'
                            data-testid='users-warning'
                        >
                            {notice.message}
                        </p>
                    )}
                    {notice?.kind === 'error' && (
                        <FormError
                            data-testid='users-error'
                            message={notice.message}
                        />
                    )}
                    {result.value.length > 0 ? (
                        <Table
                            data-testid='users-table'
                            columns={columns}
                            data={result.value}
                        />
                    ) : (
                        <p>{t('users.empty')}</p>
                    )}
                </>
            ) : (
                <FormError
                    data-testid='users-error'
                    message={t(usersErrorKey(result.error))}
                />
            )}
            <Modal
                data-testid='users-reject-modal'
                openModal={rejecting !== null}
                variant='danger'
                title={t('users.rejectModal.title')}
                body={t('users.rejectModal.body', { username: rejecting?.username ?? '' })}
                confirmLabel={t('users.rejectModal.confirm')}
                onClose={async (confirm) => {
                    const user = rejecting;
                    setRejecting(null);
                    if (confirm && user) {
                        await decide(user, 'reject');
                    }
                }}
            />
        </Page>
    );
}
