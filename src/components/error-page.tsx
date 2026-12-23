import { Notice, Page } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';

/** Shown in place of a page that failed unexpectedly. It says nothing about the error, whose cause is in the server's log. */
export function ErrorPage() {
    const { t } = useTranslation();
    return (
        <Page>
            <Notice
                variant='danger'
                data-testid='page-error'
            >
                {t('unexpectedError')}
            </Notice>
        </Page>
    );
}
