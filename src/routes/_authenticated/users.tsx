/* eslint-disable react-refresh/only-export-components */
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, NoSymbolIcon, PlayIcon, PlusIcon, XMarkIcon } from '@heroicons/react/16/solid';
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { Button, Flex, Modal, Page, Table, Tag, createColumns } from '@tfilo/tope-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usersErrorKey } from '../../users/users-error-key';
import { CreateUserModal } from '../../users/create-user-modal';
import { DeleteUserModal } from '../../users/delete-user-modal';
import {
    approveUserFn,
    changeUserRoleFn,
    disableUserFn,
    enableUserFn,
    listUsersFn,
    rejectUserFn,
    type UsersResult
} from '../../users/users.functions';
import type { NotifiedOutcome, UserListItem } from '../../users/users.server';
import { DeleteButton } from '../../components/delete-button';
import { FormError } from '../../components/form-error';
import { MobileRow } from '../../components/mobile-row';
import { Role, UserState } from '../../generated/prisma/enums';
import { runAction, type ActionOutcome } from '../../run-action';
import type { UsersErrorCode } from '../../users/users.errors';

// Používatelia: the Admin's list of every User, with Approval of Pending ones, and creating, disabling, enabling,
// changing the Role of and permanently deleting Users.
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

/** For a User's current Role: the Role the button changes it to, and how the button looks. */
const roleChanges = {
    [Role.ADMIN]: { role: Role.USER, icon: ArrowDownIcon, labelKey: 'users.makeUser' },
    [Role.USER]: { role: Role.ADMIN, icon: ArrowUpIcon, labelKey: 'users.makeAdmin' }
} as const;

/** Where a User's action buttons are: in the Table's actions column, or in the row laid out for narrow screens. */
type Layout = 'table' | 'mobile';

/** Both layouts are in the page at once, so each button needs its own test id in each of them. */
const actionTestId = (action: string, user: UserListItem, layout: Layout) =>
    layout === 'mobile' ? `users-${action}-mobile-${user.username}` : `users-${action}-${user.username}`;

/** What the page tells the Admin after an action: a confirmation, a warning that the person was not emailed, or why it failed. */
type Notice = { kind: 'success' | 'warning' | 'error'; message: string };

function UsersPage() {
    const { t } = useTranslation();
    const router = useRouter();
    const result = Route.useLoaderData();
    const [notice, setNotice] = useState<Notice | null>(null);
    const [busyUserId, setBusyUserId] = useState<string | null>(null);
    const [rejecting, setRejecting] = useState<UserListItem | null>(null);
    const [creating, setCreating] = useState(false);
    const [deleting, setDeleting] = useState<UserListItem | null>(null);

    /**
     * Runs an action on a User, then reloads the list in every case: a refusal usually means another Admin acted first.
     * After the Admin disables or demotes themselves, the reload also takes them off this page.
     */
    const act = async <T,>(user: UserListItem, call: () => Promise<UsersResult<T>>, describe: (value: T) => Notice) => {
        setBusyUserId(user.id);
        setNotice(null);
        const outcome: ActionOutcome<T, UsersErrorCode> = await runAction(call);
        setNotice(outcome.ok ? describe(outcome.value) : { kind: 'error', message: t(usersErrorKey(outcome.error)) });
        await router.invalidate();
        setBusyUserId(null);
    };

    /** A confirmation, or a warning when the change was saved but the person could not be emailed. */
    const emailed = (successKey: string, notNotifiedKey: string) => (outcome: NotifiedOutcome) =>
        outcome.notified
            ? ({ kind: 'success', message: t(successKey, { username: outcome.username }) } as const)
            : ({ kind: 'warning', message: t(notNotifiedKey, { username: outcome.username, email: outcome.email }) } as const);

    /** Approves or rejects a Pending User, then tells the Admin how it went. */
    const decide = (user: UserListItem, decision: Decision) => {
        const { serverFn, successKey, notNotifiedKey } = decisions[decision];
        return act(user, () => serverFn({ data: { userId: user.id } }), emailed(successKey, notNotifiedKey));
    };

    const success = (key: string, user: UserListItem) => () => ({ kind: 'success', message: t(key, { username: user.username }) }) as const;

    const disable = (user: UserListItem) => act(user, () => disableUserFn({ data: { userId: user.id } }), success('users.disabled', user));
    const enable = (user: UserListItem) => act(user, () => enableUserFn({ data: { userId: user.id } }), success('users.enabled', user));
    const changeRole = (user: UserListItem) => {
        const { role } = roleChanges[user.role];
        return act(user, () => changeUserRoleFn({ data: { userId: user.id, role } }), success(`users.roleChanged.${role}`, user));
    };

    const busy = busyUserId !== null;

    /**
     * A User's action buttons: approve and reject a Pending User; otherwise disable or enable, change the Role, and delete
     * a Disabled User.
     */
    const actionButtons = (user: UserListItem, layout: Layout) =>
        user.state === UserState.PENDING ? (
            <div className='flex flex-row'>
                <Button
                    data-testid={actionTestId('approve', user, layout)}
                    icon={CheckIcon}
                    showChildren={false}
                    variant='transparent'
                    disabled={busy}
                    onClick={() => decide(user, 'approve')}
                >
                    {t('users.approve')}
                </Button>
                <Button
                    data-testid={actionTestId('reject', user, layout)}
                    icon={XMarkIcon}
                    showChildren={false}
                    variant='transparent'
                    disabled={busy}
                    onClick={() => setRejecting(user)}
                >
                    {t('users.reject')}
                </Button>
            </div>
        ) : (
            <div className='flex flex-row'>
                {user.state === UserState.ACTIVE ? (
                    <Button
                        data-testid={actionTestId('disable', user, layout)}
                        icon={NoSymbolIcon}
                        variant='transparent'
                        disabled={busy}
                        onClick={() => disable(user)}
                        showChildren={false}
                    >
                        {t('users.disable')}
                    </Button>
                ) : (
                    <Button
                        data-testid={actionTestId('enable', user, layout)}
                        icon={PlayIcon}
                        variant='transparent'
                        disabled={busy}
                        onClick={() => enable(user)}
                        showChildren={false}
                    >
                        {t('users.enable')}
                    </Button>
                )}
                <Button
                    data-testid={actionTestId('role', user, layout)}
                    icon={roleChanges[user.role].icon}
                    variant='transparent'
                    disabled={busy}
                    onClick={() => changeRole(user)}
                    showChildren={false}
                >
                    {t(roleChanges[user.role].labelKey)}
                </Button>
                {user.state === UserState.DISABLED && (
                    <DeleteButton
                        data-testid={actionTestId('delete', user, layout)}
                        label={t('users.delete')}
                        disabled={busy}
                        onClick={() => setDeleting(user)}
                    />
                )}
            </div>
        );

    /** The User's State, as a coloured Tag. */
    const stateTag = (user: UserListItem, testId: string) => (
        <Tag
            data-testid={testId}
            label={t(`users.state.${user.state}`)}
            variant={stateTagVariant[user.state]}
        />
    );

    const columns = createColumns<UserListItem>([
        { header: t('users.columns.username'), accessor: 'username' },
        { header: t('users.columns.email'), accessor: 'email' },
        { header: t('users.columns.role'), accessor: 'role', formatter: (role) => t(`users.role.${role}`) },
        {
            header: t('users.columns.state'),
            accessor: 'state',
            cell: (user) => <div className='whitespace-nowrap'>{stateTag(user, `users-state-${user.username}`)}</div>
        },
        {
            header: t('users.columns.actions'),
            accessor: 'id',
            additionalClassName: 'w-none whitespace-nowrap border-l text-right sticky right-none bg-white',
            cell: (user) => actionButtons(user, 'table')
        }
    ]);

    return (
        <Page
            data-testid='users'
            title={t('users.title')}
        >
            {result.ok ? (
                <>
                    <Flex justify='end'>
                        <Button
                            data-testid='users-create'
                            icon={PlusIcon}
                            disabled={busy}
                            onClick={() => {
                                setNotice(null);
                                setCreating(true);
                            }}
                        >
                            {t('users.create')}
                        </Button>
                    </Flex>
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
                            renderMobileRow={(user) => (
                                <MobileRow
                                    title={user.username}
                                    aside={stateTag(user, `users-state-mobile-${user.username}`)}
                                    actions={actionButtons(user, 'mobile')}
                                >
                                    <p>{user.email}</p>
                                    <p>
                                        {t('users.columns.role')}: {t(`users.role.${user.role}`)}
                                    </p>
                                </MobileRow>
                            )}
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
            <CreateUserModal
                open={creating}
                onCancel={() => setCreating(false)}
                onCreated={async (outcome) => {
                    setCreating(false);
                    setNotice(emailed('users.created', 'users.createdNotNotified')(outcome));
                    await router.invalidate();
                }}
            />
            {deleting && (
                <DeleteUserModal
                    user={deleting}
                    onCancel={() => setDeleting(null)}
                    onDeleted={async (user) => {
                        setDeleting(null);
                        setNotice({ kind: 'success', message: t('users.deleted', { username: user.username }) });
                        await router.invalidate();
                    }}
                />
            )}
        </Page>
    );
}
