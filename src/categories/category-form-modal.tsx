import { useStore } from '@tanstack/react-form';
import { Column, Grid, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { FormModal } from '../components/form-modal';
import { runAction } from '../run-action';
import { categoriesErrorKey } from './categories-error-key';
import { CategoriesErrorCode } from './categories.errors';
import { createCategoryFn, updateCategoryFn } from './categories.functions';
import { categorySchema, type CategoryFormValues } from './categories.schema';
import type { CategoryListItem } from './categories.server';

/** The form of a new Category (`null`), or of a stored one with its current name and Service interval. */
function categoryFormValues(category: CategoryListItem | null): CategoryFormValues {
    return {
        name: category?.name ?? '',
        serviceIntervalKm: category?.serviceIntervalKm === undefined ? '' : String(category.serviceIntervalKm),
        serviceIntervalMonths: category?.serviceIntervalMonths === undefined ? '' : String(category.serviceIntervalMonths)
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
                const message = t(categoriesErrorKey(result.error));
                if (result.error === CategoriesErrorCode.DUPLICATE_NAME) {
                    formApi.setFieldMeta('name', (prev) => ({ ...prev, errorMap: { ...prev.errorMap, onSubmit: message } }));
                } else {
                    formApi.setErrorMap({ onSubmit: { form: message, fields: {} } });
                }
                return;
            }
            await onSaved(name);
        }
    });

    const submitError = useStore(form.store, (state) => state.errorMap.onSubmit);
    const modalKey = category === null ? 'categories.addModal' : 'categories.editModal';

    return (
        <FormModal
            data-testid='category-modal'
            open
            title={t(`${modalKey}.title`)}
            confirmLabel={t(`${modalKey}.confirm`)}
            onSubmit={() => form.handleSubmit()}
            onCancel={onCancel}
            error={submitError}
            errorTestId='category-error'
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
            </Grid>
            <p className='text-sm text-secondary'>{t('categories.form.serviceIntervalHint')}</p>
        </FormModal>
    );
}
