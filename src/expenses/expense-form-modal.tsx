import { useSelector } from '@tanstack/react-form';
import { Column, Grid, useAppForm } from '@tfilo/tope-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { CategoryListItem } from '../categories/categories.server';
import { FormModal } from '../components/form-modal';
import { showToast } from '../components/toast';
import type { OdometerRecord } from '../odometer/odometer-record';
import { runAction } from '../run-action';
import { wallClockNow } from '../wall-clock';
import { expenseFormValues, newExpenseFormValues } from './expense-form-values';
import { expensesErrorMessage } from './expenses-error-message';
import { ExpensesErrorCode } from './expenses.errors';
import { createExpenseFn, updateExpenseFn } from './expenses.functions';
import { MAX_DESCRIPTION_LENGTH, expenseFormSchema } from './expenses.schema';
import type { ExpenseListItem } from './expenses.server';

/** The field a refusal is about, shown under that field; any other refusal is shown in a toast. */
const fieldOfError = {
    [ExpensesErrorCode.CATEGORY_NOT_FOUND]: 'categoryId',
    [ExpensesErrorCode.ODOMETER_REQUIRED]: 'odometer',
    [ExpensesErrorCode.ODOMETER_TOO_LOW]: 'odometer',
    [ExpensesErrorCode.ODOMETER_TOO_HIGH]: 'odometer'
} as const;

function hasField(error: string): error is keyof typeof fieldOfError {
    return error in fieldOfError;
}

/**
 * Adds an Expense to a Vehicle, or edits one (`expense`). Mount it only while it is open, so that a new Expense starts
 * at the current date and time.
 */
export function ExpenseFormModal({
    vehicleId,
    categories,
    defaultCategoryId,
    expense,
    onCancel,
    onSaved
}: Readonly<{
    vehicleId: string;
    /** The Vehicle's Categories, by name; at least one. */
    categories: CategoryListItem[];
    /** The Category a new Expense starts in. */
    defaultCategoryId: string;
    expense: ExpenseListItem | null;
    onCancel: () => void;
    onSaved: () => Promise<void>;
}>) {
    const { t } = useTranslation();
    const toastContainerId = useId();
    // An Expense in a Category with a distance Service interval needs an Odometer reading.
    const categoriesWithKm = new Set(categories.filter((category) => category.serviceInterval.km !== null).map(({ id }) => id));

    const form = useAppForm({
        defaultValues: expense === null ? newExpenseFormValues(defaultCategoryId, wallClockNow()) : expenseFormValues(expense),
        validators: {
            onChange: expenseFormSchema(categoriesWithKm)
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction<unknown, ExpensesErrorCode, OdometerRecord>(() =>
                expense === null
                    ? createExpenseFn({ data: { vehicleId, ...value } })
                    : updateExpenseFn({ data: { expenseId: expense.id, ...value } })
            );
            if (!result.ok) {
                const message = expensesErrorMessage(t, result.error, result.details);
                if (hasField(result.error)) {
                    formApi.setFieldMeta(fieldOfError[result.error], (prev) => ({
                        ...prev,
                        errorMap: { ...prev.errorMap, onSubmit: message }
                    }));
                } else {
                    showToast('error', message, { testId: 'expense-error', containerId: toastContainerId });
                }
                return;
            }
            await onSaved();
        }
    });

    const odometerRequired = useSelector(form.store, (state) => categoriesWithKm.has(state.values.categoryId));
    const modalKey = expense === null ? 'expenses.addModal' : 'expenses.editModal';

    return (
        <FormModal
            data-testid='expense-modal'
            open
            size='large'
            title={t(`${modalKey}.title`)}
            confirmLabel={t(`${modalKey}.confirm`)}
            onSubmit={() => form.handleSubmit()}
            onCancel={onCancel}
            toastContainerId={toastContainerId}
        >
            <Grid maxRows={2}>
                <Column>
                    <form.AppField name='categoryId'>
                        {(field) => (
                            <field.Select
                                data-testid='expense-category'
                                label={t('expenses.form.category')}
                                compact
                                required
                                options={categories.map((category) => ({ value: category.id, label: category.name }))}
                            />
                        )}
                    </form.AppField>
                </Column>
                <Column>
                    <form.AppField name='price'>
                        {(field) => (
                            <field.Input
                                data-testid='expense-price'
                                label={t('expenses.form.price')}
                                inputMode='decimal'
                                autoComplete='off'
                                required
                            />
                        )}
                    </form.AppField>
                </Column>
                <Column>
                    <form.AppField name='dateTime'>
                        {(field) => (
                            <field.DateTimeInput
                                data-testid='expense-date-time'
                                label={t('expenses.form.dateTime')}
                                type='dateTime'
                                closeDateTimePickerIfSelected={false}
                                required
                            />
                        )}
                    </form.AppField>
                </Column>
                <Column>
                    <form.AppField name='odometer'>
                        {(field) => (
                            <field.Input
                                data-testid='expense-odometer'
                                label={t('expenses.form.odometer')}
                                inputMode='numeric'
                                autoComplete='off'
                                required={odometerRequired}
                            />
                        )}
                    </form.AppField>
                </Column>
                <Column colspan={2}>
                    <form.AppField name='description'>
                        {(field) => (
                            <field.TextArea
                                data-testid='expense-description'
                                label={t('expenses.form.description')}
                                rows={3}
                                maxLength={MAX_DESCRIPTION_LENGTH}
                            />
                        )}
                    </form.AppField>
                </Column>
            </Grid>
        </FormModal>
    );
}
