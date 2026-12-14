import { useStore } from '@tanstack/react-form';
import { useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { FormModal } from '../components/form-modal';
import { runAction } from '../run-action';
import { categoriesErrorKey } from './categories-error-key';
import { CategoriesErrorCode } from './categories.errors';
import { createCategoryFn, renameCategoryFn } from './categories.functions';
import { categorySchema } from './categories.schema';
import type { CategoryListItem } from './categories.server';

/**
 * Adds a Category to a Vehicle, or renames one (`category`). Mount it only while it is open, so that it starts with
 * the Category's current name. `onSaved` gets the name as saved.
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
        defaultValues: { name: category?.name ?? '' },
        validators: {
            onChange: categorySchema
        },
        onSubmit: async ({ value, formApi }) => {
            const { name } = categorySchema.parse(value);
            const result = await runAction<unknown, CategoriesErrorCode>(() =>
                category === null
                    ? createCategoryFn({ data: { vehicleId, name } })
                    : renameCategoryFn({ data: { categoryId: category.id, name } })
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
    const modalKey = category === null ? 'categories.addModal' : 'categories.renameModal';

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
        </FormModal>
    );
}
