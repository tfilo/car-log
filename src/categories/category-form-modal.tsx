import { Column, Grid, Notice, useAppForm } from '@tfilo/tope-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { FormModal } from '../components/form-modal';
import { placeRefusal } from '../form-refusal';
import { runAction } from '../run-action';
import { categoriesErrorKey } from './categories-error-key';
import { CategoriesErrorCode } from './categories.errors';
import { createCategoryFn, updateCategoryFn } from './categories.functions';
import { categorySchema, type CategoryFormValues } from './categories.schema';
import type { CategoryListItem } from './categories.server';

/** The field a refusal is about, shown under that field; any other refusal is shown in a toast. */
const fieldOfError = {
    [CategoriesErrorCode.DUPLICATE_NAME]: 'name'
} as const;

/** The form of a new Category (`null`), or of a stored one with its current name and Service interval. */
function categoryFormValues(category: CategoryListItem | null): CategoryFormValues {
    return {
        name: category?.name ?? '',
        serviceIntervalKm: String(category?.serviceInterval.km ?? ''),
        serviceIntervalMonths: String(category?.serviceInterval.months ?? '')
    };
}

/**
 * Adds a Category to a Vehicle, or edits one (`category`): its name and its optional Service interval. Mount it only
 * while it is open, so that it starts with the Category's current values. `onSaved` gets the name as saved.
 */
export function CategoryFormModal({
    vehicleId,
    category,
    onCancel,
    onSaved
}: Readonly<{
    vehicleId: string;
    category: CategoryListItem | null;
    onCancel: () => void;
    onSaved: (name: string) => Promise<void>;
}>) {
    const { t } = useTranslation();
    const toastContainerId = useId();

    const form = useAppForm({
        defaultValues: categoryFormValues(category),
        validators: {
            onChange: categorySchema
        },
        onSubmit: async ({ value, formApi }) => {
            const { name } = categorySchema.parse(value);
            const result = await runAction<unknown, CategoriesErrorCode>(() =>
                category === null
                    ? createCategoryFn({ data: { vehicleId, ...value } })
                    : updateCategoryFn({ data: { categoryId: category.id, ...value } })
            );
            if (!result.ok) {
                placeRefusal(
                    formApi,
                    fieldOfError,
                    { error: result.error, message: t(categoriesErrorKey(result.error)) },
                    { testId: 'category-error', containerId: toastContainerId }
                );
                return;
            }
            await onSaved(name);
        }
    });

    const modalKey = category === null ? 'categories.addModal' : 'categories.editModal';

    return (
        <FormModal
            data-testid='category-modal'
            open
            title={t(`${modalKey}.title`)}
            confirmLabel={t(`${modalKey}.confirm`)}
            onSubmit={() => form.handleSubmit()}
            onCancel={onCancel}
            toastContainerId={toastContainerId}
        >
            <Grid maxRows={2}>
                <Column colspan={2}>
                    <form.AppField name='name'>
                        {(field) => (
                            <field.Input
                                data-testid='category-name'
                                label={t('categories.form.name')}
                                autoComplete='off'
                                required
                            />
                        )}
                    </form.AppField>
                </Column>
                <Column>
                    <form.AppField name='serviceIntervalKm'>
                        {(field) => (
                            <field.Input
                                data-testid='category-interval-km'
                                label={t('categories.form.serviceIntervalKm')}
                                inputMode='numeric'
                                autoComplete='off'
                            />
                        )}
                    </form.AppField>
                </Column>
                <Column>
                    <form.AppField name='serviceIntervalMonths'>
                        {(field) => (
                            <field.Input
                                data-testid='category-interval-months'
                                label={t('categories.form.serviceIntervalMonths')}
                                inputMode='numeric'
                                autoComplete='off'
                            />
                        )}
                    </form.AppField>
                </Column>
                <Column colspan={2}>
                    <Notice>{t('categories.form.serviceIntervalHint')}</Notice>
                </Column>
            </Grid>
        </FormModal>
    );
}
