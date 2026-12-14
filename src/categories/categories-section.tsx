import { PlusIcon } from '@heroicons/react/16/solid';
import { useRouter } from '@tanstack/react-router';
import { Button, Flex, Modal, Section, Table, Tag, createColumns } from '@tfilo/tope-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteButton } from '../components/delete-button';
import { FormError } from '../components/form-error';
import { MobileRow } from '../components/mobile-row';
import { formatKm, NBSP } from '../format';
import { runAction } from '../run-action';
import { categoriesErrorKey } from './categories-error-key';
import { deleteCategoryFn } from './categories.functions';
import type { CategoryListItem } from './categories.server';
import { CategoryFormModal } from './category-form-modal';
import { ServiceStatus } from './service-status';

/** What the section tells the User after an action: a confirmation, or why it failed. */
type Notice = { kind: 'success' | 'error'; message: string };

/** The open Category form: adding a new Category, or editing a stored one. */
type OpenForm = { kind: 'add' } | { kind: 'edit'; category: CategoryListItem };

/** How each Service status looks: every status but OK needs attention, and Overdue most. */
const statusTagVariant = {
    [ServiceStatus.OK]: 'outline',
    [ServiceStatus.DUE_SOON]: 'primary',
    [ServiceStatus.OVERDUE]: 'danger',
    [ServiceStatus.NEVER_RECORDED]: 'secondary'
} as const;

/** A Category's Service status as a Tag, or nothing without a Service interval. */
function StatusTag({ category, testId }: Readonly<{ category: CategoryListItem; testId: string }>) {
    const { t } = useTranslation();
    if (category.serviceStatus === undefined) {
        return null;
    }
    return (
        <Tag
            data-testid={testId}
            label={t(`categories.serviceStatus.${category.serviceStatus}`)}
            variant={statusTagVariant[category.serviceStatus]}
        />
    );
}

/**
 * The Categories of a Vehicle on its edit page, each with its Service interval and Service status. The User adds them,
 * edits one by clicking its row, and deletes one only while it has no Expenses. Each change is saved at once, apart from the Vehicle's details, and the page's loader
 * then reads the Categories again.
 */
export function CategoriesSection({ vehicleId, categories }: Readonly<{ vehicleId: string; categories: CategoryListItem[] }>) {
    const { t } = useTranslation();
    const router = useRouter();
    const [openForm, setOpenForm] = useState<OpenForm | null>(null);
    const [deleting, setDeleting] = useState<CategoryListItem | null>(null);
    const [notice, setNotice] = useState<Notice | null>(null);

    /** A Category's Service interval, such as `15 000 km · 12 mes.`, or nothing without one. */
    const intervalText = ({ serviceIntervalKm, serviceIntervalMonths }: CategoryListItem): string =>
        [
            serviceIntervalKm === undefined ? null : `${formatKm(serviceIntervalKm)}${NBSP}km`,
            serviceIntervalMonths === undefined ? null : t('categories.months', { count: serviceIntervalMonths })
        ]
            .filter((part) => part !== null)
            .join(' · ');

    const deleteButton = (row: CategoryListItem, testId: string) => (
        <DeleteButton
            data-testid={testId}
            // A Category with Expenses cannot be deleted; the label, the button's tooltip, says why.
            label={t(row.expenseCount > 0 ? 'categories.deleteInUse' : 'categories.delete')}
            disabled={row.expenseCount > 0}
            onClick={() => setDeleting(row)}
        />
    );

    const openEdit = (category: CategoryListItem) => {
        setNotice(null);
        setOpenForm({ kind: 'edit', category });
    };

    const remove = async (category: CategoryListItem) => {
        setNotice(null);
        const outcome = await runAction(() => deleteCategoryFn({ data: { categoryId: category.id } }));
        setNotice(
            outcome.ok
                ? { kind: 'success', message: t('categories.deleted', { name: category.name }) }
                : { kind: 'error', message: t(categoriesErrorKey(outcome.error)) }
        );
        // Also after a refusal: the Category was most likely deleted, or given an Expense, elsewhere.
        await router.invalidate();
    };

    const columns = createColumns<CategoryListItem>([
        { header: t('categories.columns.name'), accessor: 'name' },
        { header: t('categories.columns.expenses'), accessor: 'expenseCount', additionalClassName: 'text-right' },
        {
            header: t('categories.columns.serviceInterval'),
            accessor: 'serviceIntervalKm',
            additionalClassName: 'whitespace-nowrap',
            cell: (row) => intervalText(row)
        },
        {
            header: t('categories.columns.serviceStatus'),
            accessor: 'serviceStatus',
            cell: (row) => (
                <StatusTag
                    category={row}
                    testId={`categories-status-${row.id}`}
                />
            )
        },
        {
            header: t('categories.columns.actions'),
            accessor: 'id',
            additionalClassName: 'w-none whitespace-nowrap border-l text-right sticky right-none bg-white',
            cell: (row) => deleteButton(row, `categories-delete-${row.id}`)
        }
    ]);

    return (
        <Section title={t('categories.title')}>
            {categories.length === 0 ? (
                <p data-testid='categories-empty'>{t('categories.empty')}</p>
            ) : (
                <Table
                    data-testid='categories-table'
                    columns={columns}
                    data={categories}
                    onRowClick={openEdit}
                    renderMobileRow={(row) => (
                        <MobileRow
                            title={row.name}
                            // Both layouts are in the page at once, so these need their own test ids.
                            aside={
                                <StatusTag
                                    category={row}
                                    testId={`categories-status-mobile-${row.id}`}
                                />
                            }
                            actions={deleteButton(row, `categories-delete-mobile-${row.id}`)}
                        >
                            {row.serviceStatus !== undefined && (
                                <p>
                                    {t('categories.columns.serviceInterval')}: {intervalText(row)}
                                </p>
                            )}
                            <p>
                                {t('categories.columns.expenses')}: {row.expenseCount}
                            </p>
                        </MobileRow>
                    )}
                />
            )}
            {notice?.kind === 'success' && (
                <p
                    role='status'
                    data-testid='categories-notice'
                >
                    {notice.message}
                </p>
            )}
            {notice?.kind === 'error' && (
                <FormError
                    data-testid='categories-error'
                    message={notice.message}
                />
            )}
            <Flex>
                <Button
                    data-testid='categories-add'
                    icon={PlusIcon}
                    onClick={() => {
                        setNotice(null);
                        setOpenForm({ kind: 'add' });
                    }}
                >
                    {t('categories.add')}
                </Button>
            </Flex>
            {openForm && (
                <CategoryFormModal
                    vehicleId={vehicleId}
                    category={openForm.kind === 'edit' ? openForm.category : null}
                    onCancel={() => setOpenForm(null)}
                    onSaved={async (name) => {
                        setOpenForm(null);
                        setNotice({
                            kind: 'success',
                            message: t(openForm.kind === 'add' ? 'categories.added' : 'categories.updated', { name })
                        });
                        await router.invalidate();
                    }}
                />
            )}
            <Modal
                data-testid='categories-delete-modal'
                openModal={deleting !== null}
                variant='danger'
                title={t('categories.deleteModal.title')}
                body={t('categories.deleteModal.body', { name: deleting?.name ?? '' })}
                confirmLabel={t('categories.deleteModal.confirm')}
                onClose={async (confirm) => {
                    const category = deleting;
                    setDeleting(null);
                    if (confirm && category) {
                        await remove(category);
                    }
                }}
            />
        </Section>
    );
}
