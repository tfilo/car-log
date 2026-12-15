import { XMarkIcon } from '@heroicons/react/16/solid';
import { Button } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { ToastContainer } from 'react-toastify';

/**
 * Where toasts are shown: the app's one, or a modal's own (`containerId`). Its close button is a tope-ui Button with a
 * Slovak name; its colors come from the tope-ui theme (`styles.css`).
 */
export function AppToastContainer({ containerId }: Readonly<{ containerId?: string }>) {
    const { t } = useTranslation();
    return (
        <ToastContainer
            containerId={containerId}
            aria-label={t('toast.region')}
            // Its timer bar is named in English only, and a Notice has none.
            hideProgressBar
            closeButton={({ closeToast }) => (
                <Button
                    data-testid='toast-close'
                    variant='transparent'
                    icon={XMarkIcon}
                    showChildren={false}
                    onClick={(e) => {
                        e.stopPropagation();
                        closeToast(true);
                    }}
                >
                    {t('toast.close')}
                </Button>
            )}
        />
    );
}
