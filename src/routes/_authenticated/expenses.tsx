/* eslint-disable react-refresh/only-export-components */
import { PlusIcon } from '@heroicons/react/16/solid';
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { Button, createColumns, Flex, Modal, Notice, Page, Table } from '@tfilo/tope-ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { categoriesErrorKey } from '../../categories/categories-error-key';
import { listCategoriesFn } from '../../categories/categories.functions';
import type { CategoryListItem } from '../../categories/categories.server';
import { ChoiceSelect } from '../../components/choice-select';
import { DeleteButton } from '../../components/delete-button';
import { showOutcome } from '../../components/toast';
import { MobileRow } from '../../components/mobile-row';
import { NUMBER_COLUMN, PAGE_SIZE, useRecordList } from '../../components/use-record-list';
import { ExpenseFormModal } from '../../expenses/expense-form-modal';
import { expensesErrorMessage } from '../../expenses/expenses-error-message';
import { deleteExpenseFn, listExpensesFn } from '../../expenses/expenses.functions';
import type { ExpenseListItem } from '../../expenses/expenses.server';
import { formatCost, formatDateTime, formatOdometer } from '../../format';
import { runAction } from '../../run-action';
import { NoVehicles } from '../../vehicles/no-vehicles';
import { loadSelectableVehicles } from '../../vehicles/selected-vehicle';
import { VehicleSelector } from '../../vehicles/vehicle-selector';
import { vehiclesErrorKey } from '../../vehicles/vehicles-error-key';
import { selectedVehicleSearchSchema } from '../../vehicles/vehicles.schema';
import type { VehicleListItem } from '../../vehicles/vehicles.server';

// Výdavky: the Expenses of the selected Vehicle, newest first, a page at a time, optionally of one Category. The User
// adds, edits and deletes them here; the Categories themselves are managed on the Vehicle's edit page. The selected
// Vehicle lives in the URL (`vehicleId`), shared with Tankovanie. Without one, or with one that is gone or someone
// else's, the page moves to the User's first Vehicle, so the URL always names the Vehicle shown.
export const Route = createFileRoute('/_authenticated/expenses')({
    validateSearch: selectedVehicleSearchSchema,
    loaderDeps: ({ search }) => ({ vehicleId: search.vehicleId }),
    loader: async ({ deps }) => {
        const { result, redirectTo } = await loadSelectableVehicles(deps.vehicleId);
        if (redirectTo !== null) {
            throw redirect({ to: '/expenses', search: { vehicleId: redirectTo }, replace: true });
        }
        const vehicleId = deps.vehicleId;
        const categories =
            result.ok && vehicleId !== undefined && result.value.length > 0
                ? await runAction(() => listCategoriesFn({ data: { vehicleId } }))
                : null;
        return { result, categories };
    },
    component: ExpensesPage
});

/** The Category filter's value for Expenses of every Category. */
const ALL_CATEGORIES = 'ALL';

function ExpensesPage() {
    const { t } = useTranslation();
    const { result, categories } = Route.useLoaderData();
    const { vehicleId, add } = Route.useSearch();
    // The loader has made sure the URL names one of the User's Vehicles, if they have any.
    const vehicle = result.ok ? result.value.find(({ id }) => id === vehicleId) : undefined;

    return (
        <Page
            data-testid='expenses'
            title={t('expenses.title')}
        >
            {!result.ok ? (
                <Notice
                    variant='danger'
                    data-testid='expenses-error'
                >
                    {t(vehiclesErrorKey(result.error))}
                </Notice>
            ) : vehicle === undefined ? (
                <NoVehicles testIdPrefix='expenses' />
            ) : categories?.ok ? (
                <VehicleExpenses
                    // Mounted afresh for each Vehicle, so its Category filter and messages start over.
                    key={vehicle.id}
                    vehicles={result.value}
                    vehicle={vehicle}
                    startAdding={add === true}
                    categories={categories.value}
                />
            ) : (
                categories && (
                    <Notice
                        variant='danger'
                        data-testid='expenses-error'
                    >
                        {t(categoriesErrorKey(categories.error))}
                    </Notice>
                )
            )}
        </Page>
    );
}

function VehicleExpenses({
    vehicles,
    vehicle,
    categories,
    startAdding
}: Readonly<{
    vehicles: VehicleListItem[];
    vehicle: VehicleListItem;
    categories: CategoryListItem[];
    /** Opens the add form at once, as a quick-add button on Nástenka asks (`add` in the URL), when there is a Category. */
    startAdding: boolean;
}>) {
    const { t } = useTranslation();
    const router = useRouter();
    const navigate = Route.useNavigate();
    const [categoryId, setCategoryId] = useState<string | null>(null);
    const loadPage = useCallback(
        (page: number, pageSize: number) => listExpensesFn({ data: { vehicleId: vehicle.id, page, pageSize, categoryId } }),
        [vehicle.id, categoryId]
    );
    const { total, fetchPage, reloadList, openForm, setOpenForm, closeForm, deleting, setDeleting, confirmDelete } = useRecordList({
        outcomePage: 'expenses',
        loadPage,
        deleteItem: (expense: ExpenseListItem) => deleteExpenseFn({ data: { expenseId: expense.id } }),
        errorMessage: expensesErrorMessage,
        deletedMessage: (expense) => t('expenses.deleted', { dateTime: formatDateTime(expense.dateTime) }),
        startAdding: startAdding && categories.length > 0,
        stopAdding: () => void navigate({ search: { vehicleId: vehicle.id }, replace: true })
    });

    const hasCategories = categories.length > 0;
    const hasSeveralCategories = categories.length > 1;
    const columns = createColumns<ExpenseListItem>([
        {
            header: t('expenses.columns.dateTime'),
            accessor: 'dateTime',
            formatter: formatDateTime,
            additionalClassName: 'whitespace-nowrap'
        },
        { header: t('expenses.columns.category'), accessor: 'categoryName' },
        { header: t('expenses.columns.price'), accessor: 'price', additionalClassName: NUMBER_COLUMN, formatter: formatCost },
        {
            header: t('expenses.columns.odometer'),
            accessor: 'odometer',
            additionalClassName: NUMBER_COLUMN,
            formatter: (odometer) => (odometer === undefined ? '' : formatOdometer(odometer))
        },
        { header: t('expenses.columns.description'), accessor: 'description', formatter: (description) => description ?? '' },
        {
            header: t('expenses.columns.actions'),
            accessor: 'id',
            additionalClassName: 'w-none whitespace-nowrap border-l text-right sticky right-none bg-white',
            cell: (row) => (
                <DeleteButton
                    data-testid={`expenses-delete-${row.id}`}
                    label={t('expenses.delete')}
                    onClick={() => setDeleting(row)}
                />
            )
        }
    ]);

    return (
        <>
            <Flex direction='column'>
                <Flex>
                    <VehicleSelector
                        vehicles={vehicles}
                        selectedId={vehicle.id}
                        onSelect={(selected) => void navigate({ search: { vehicleId: selected } })}
                    />
                    {hasSeveralCategories && (
                        <ChoiceSelect
                            data-testid='expenses-category-filter'
                            label={t('expenses.categoryFilter')}
                            value={ALL_CATEGORIES}
                            onChange={(value) => setCategoryId(categories.find(({ id }) => id === value)?.id ?? null)}
                            options={[
                                { value: ALL_CATEGORIES, label: t('expenses.allCategories') },
                                ...categories.map((category) => ({ value: category.id, label: category.name }))
                            ]}
                        />
                    )}
                </Flex>
                {hasCategories ? (
                    <Flex justify='end'>
                        <Button
                            data-testid='expenses-add'
                            icon={PlusIcon}
                            onClick={() => {
                                setOpenForm({ kind: 'add' });
                            }}
                        >
                            {t('expenses.add')}
                        </Button>
                    </Flex>
                ) : (
                    <>
                        <Notice data-testid='expenses-no-categories'>{t('expenses.noCategories')}</Notice>
                        <Flex>
                            <Button
                                data-testid='expenses-go-to-categories'
                                onClick={() => router.navigate({ to: '/vehicles/$vehicleId', params: { vehicleId: vehicle.id } })}
                            >
                                {t('expenses.goToCategories')}
                            </Button>
                        </Flex>
                    </>
                )}
            </Flex>

            {/* Hidden, not removed, while the list is empty: the Table loads the list, also after the first Expense is added. */}
            <div className={total === 0 ? 'hidden' : undefined}>
                <Table
                    data-testid='expenses-table'
                    columns={columns}
                    onFetch={fetchPage}
                    pageSize={PAGE_SIZE}
                    onRowClick={(row) => {
                        setOpenForm({ kind: 'edit', item: row });
                    }}
                    renderMobileRow={(row) => (
                        <MobileRow
                            title={row.categoryName}
                            aside={formatCost(row.price)}
                            actions={
                                <DeleteButton
                                    // Both layouts are in the page at once, so this button needs its own test id.
                                    data-testid={`expenses-delete-mobile-${row.id}`}
                                    label={t('expenses.delete')}
                                    onClick={() => setDeleting(row)}
                                />
                            }
                        >
                            <p>{formatDateTime(row.dateTime)}</p>
                            {row.odometer !== undefined && (
                                <p>
                                    {t('expenses.columns.odometer')}: {formatOdometer(row.odometer)}
                                </p>
                            )}
                            {row.description !== undefined && <p>{row.description}</p>}
                        </MobileRow>
                    )}
                />
            </div>
            {total === 0 && <Notice data-testid='expenses-empty'>{t('expenses.empty')}</Notice>}
            {openForm && (
                <ExpenseFormModal
                    vehicleId={vehicle.id}
                    categories={categories}
                    // A new Expense starts in the Category the list is filtered by, if any.
                    defaultCategoryId={categoryId ?? categories[0].id}
                    expense={openForm.kind === 'edit' ? openForm.item : null}
                    onCancel={closeForm}
                    onSaved={async () => {
                        closeForm();
                        showOutcome('expenses', {
                            kind: 'success',
                            message: t(openForm.kind === 'add' ? 'expenses.added' : 'expenses.updated')
                        });
                        reloadList();
                    }}
                />
            )}
            <Modal
                data-testid='expenses-delete-modal'
                openModal={deleting !== null}
                variant='danger'
                title={t('expenses.deleteModal.title')}
                body={t('expenses.deleteModal.body', { dateTime: deleting ? formatDateTime(deleting.dateTime) : '' })}
                confirmLabel={t('expenses.deleteModal.confirm')}
                onClose={confirmDelete}
            />
        </>
    );
}
