import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EyeIcon, EyeSlashIcon } from '@heroicons/react/16/solid';

/** Props for a tope-ui password Input with a show/hide button. */
export function usePasswordVisibility() {
    const { t } = useTranslation();
    const [visible, setVisible] = useState(false);
    return {
        type: visible ? 'text' : 'password',
        endAction: {
            icon: visible ? EyeSlashIcon : EyeIcon,
            title: visible ? t('auth.hidePassword') : t('auth.showPassword'),
            onClick: () => setVisible((shown) => !shown)
        }
    };
}
