import { Modal } from '@tfilo/tope-ui';
import { useEffect, type ComponentProps, type ReactNode } from 'react';
import { toast } from 'react-toastify';
import { AppToastContainer } from './toast-container';

type FormModalProps = Omit<ComponentProps<typeof Modal>, 'body' | 'onClose' | 'openModal'> & {
    open: boolean;
    /** Submits the form: called by the confirm button and by Enter in a field. */
    onSubmit: () => Promise<void>;
    /** Called when the modal is closed without confirming. */
    onCancel: () => void;
    /** The modal's own ToastContainer, for a failed submit: the page behind an open modal is inert, its toasts too. */
    toastContainerId: string;
    children: ReactNode;
};

/** A modal whose body is a form: confirming submits it, and a failed submit shows its message in a toast. */
export function FormModal({ open, onSubmit, onCancel, toastContainerId, children, ...modalProps }: Readonly<FormModalProps>) {
    // A modal kept mounted while closed opens again without the toasts of the last time.
    useEffect(() => {
        if (!open) {
            toast.dismiss({ containerId: toastContainerId });
        }
    }, [open, toastContainerId]);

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
                    <AppToastContainer containerId={toastContainerId} />
                </form>
            }
        />
    );
}
