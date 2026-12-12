import { Modal } from '@tfilo/tope-ui';
import type { ComponentProps, ReactNode } from 'react';
import { FormError } from './form-error';

type FormModalProps = Omit<ComponentProps<typeof Modal>, 'body' | 'onClose' | 'openModal'> & {
    open: boolean;
    /** Submits the form: called by the confirm button and by Enter in a field. */
    onSubmit: () => Promise<void>;
    /** Called when the modal is closed without confirming. */
    onCancel: () => void;
    /** The form's submit error (`errorMap.onSubmit`), shown below the fields. */
    error: unknown;
    errorTestId: string;
    children: ReactNode;
};

/** A modal whose body is a form: confirming submits it, and a failed submit shows its message below the fields. */
export function FormModal({ open, onSubmit, onCancel, error, errorTestId, children, ...modalProps }: Readonly<FormModalProps>) {
    return (
        <Modal
            {...modalProps}
            openModal={open}
            closedby='closerequest'
            onClose={async (confirm) => {
                if (confirm) {
                    await onSubmit();
                } else {
                    onCancel();
                }
            }}
            body={
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        void onSubmit();
                    }}
                    noValidate
                >
                    {children}
                    <FormError
                        data-testid={errorTestId}
                        message={error}
                    />
                </form>
            }
        />
    );
}
