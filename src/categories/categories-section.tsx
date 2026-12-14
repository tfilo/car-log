import { PlusIcon } from '@heroicons/react/16/solid';
import { useRouter } from '@tanstack/react-router';
import { Button, Flex, Modal, Section, Table, createColumns } from '@tfilo/tope-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteButton } from '../components/delete-button';
import { FormError } from '../components/form-error';
import { runAction } from '../run-action';
import { categoriesErrorKey } from './categories-error-key';
import { deleteCategoryFn } from './categories.functions';
import type { CategoryListItem } from './categories.server';
import { CategoryFormModal } from './category-form-modal';

/** What the section tells the User after an action: a confirmation, or why it failed. */
type Notice = { kind: 'success' | 'error'; message: string };

/** The open Category form: adding a new Category, or renaming a stored one. */
type OpenForm = { kind: 'add' } | { kind: 'rename'; category: CategoryListItem };

/**
 * The Categories of a Vehicle on its edit page. The User adds them, renames them by clicking a row, and deletes one
 * only while it has no Expenses. Each change is saved at once, apart from the Vehicle's details, and the page's loader
 * then reads the Categories again.
 */
export function CategoriesSection({ vehicleId, categories }: Readonly<{ vehicleId: string; categories: CategoryListItem[] }>) {
    const { t } = useTranslation();
    const router = useRouter();
    const [openForm, setOpenForm] = useState<OpenForm | null>(null);
    const [deleting, setDeleting] = useState<CategoryListItem | null>(null);
    const [notice, setNotice] = useState<Notice | null>(null);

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
            header: t('categories.columns.actions'),
            accessor: 'id',
            additionalClassName: 'w-none whitespace-nowrap border-l text-right sticky right-none bg-white',
            cell: (row) => (
                <DeleteButton
                    data-testid={`categories-delete-${row.id}`}
                    // A Category with Expenses cannot be deleted; the label, the button's tooltip, says why.
                    label={t(row.expenseCount > 0 ? 'categories.deleteInUse' : 'categories.delete')}
                    disabled={row.expenseCount > 0}
                    onClick={() => setDeleting(row)}
                />
            )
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
                    onRowClick={(row) => {
                        setNotice(null);
                        setOpenForm({ kind: 'rename', category: row });
                    }}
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
                    category={openForm.kind === 'rename' ? openForm.category : null}
                    onCancel={() => setOpenForm(null)}
                    onSaved={async (name) => {
                        setOpenForm(null);
                        setNotice({
                            kind: 'success',
                            message: t(openForm.kind === 'add' ? 'categories.added' : 'categories.renamed', { name })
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
