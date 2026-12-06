import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';

import common from './locales/sk/common.json' with { type: 'json' };

export const i18n = createInstance();

void i18n.use(initReactI18next).init({
    lng: 'sk',
    fallbackLng: 'sk',
    defaultNS: 'common',
    resources: { sk: { common } },
    initAsync: false,
    interpolation: { escapeValue: false }
});
