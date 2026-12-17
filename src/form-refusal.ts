import type { AnyFieldLikeMetaBase } from '@tanstack/react-form';
import { showToast, type ToastTarget } from './components/toast';

/** The parts of a form's API that placing a refusal needs, typed without the form library's many generic parameters. */
type RefusableForm<Field extends string> = {
    state: { values: unknown; fieldMeta: Partial<Record<Field, AnyFieldLikeMetaBase>> };
    store: { subscribe: (onChange: () => void) => { unsubscribe: () => void } };
    fieldInfo: Partial<Record<Field, { instance: unknown }>>;
    setFieldMeta: (field: Field, updater: (prev: AnyFieldLikeMetaBase) => AnyFieldLikeMetaBase) => void;
};

/**
 * Tells the User why the server refused a form: under the field the refusal is about (`fieldOfError`), or in a toast when
 * it is about no single field or that field is not on screen. Call it in `onSubmit` with the translated message.
 *
 * A message under a field blocks the form until the User changes any value, not just that field's: a too low Odometer
 * reading may be fixed by correcting the date.
 */
export function placeRefusal<Field extends string, Code extends string>(
    form: RefusableForm<Field>,
    fieldOfError: Partial<Record<Code, NoInfer<Field>>>,
    { error, message }: { error: Code; message: string },
    toastTarget: Pick<ToastTarget, 'testId' | 'containerId'>
) {
    const field = fieldOfError[error];
    if (field === undefined || !form.fieldInfo[field]?.instance) {
        showToast('error', message, toastTarget);
        return;
    }
    const setSubmitError = (onSubmit: string | undefined) =>
        form.setFieldMeta(field, (prev) => ({ ...prev, errorMap: { ...prev.errorMap, onSubmit } }));

    const refusedValues = form.state.values;
    setSubmitError(message);
    const subscription = form.store.subscribe(() => {
        if (form.state.values !== refusedValues) {
            subscription.unsubscribe();
            setSubmitError(undefined);
        } else if (!form.state.fieldMeta[field]?.errorMap.onSubmit) {
            // The form library drops a submit error when its field loses focus; the User may not have read it yet.
            setSubmitError(message);
        }
    });
}
