// What the router shows in place of a page that cannot be shown.
import { useNavigate } from '@tanstack/react-router';
import { Button, Notice } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { MessagePage } from './message-page';

/** Shown for an address that names no page. */
export function NotFoundPage() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    return (
        <MessagePage
            data-testid='not-found'
            title={t('notFoundPage.title')}
            action={
                <Button
                    data-testid='not-found-dashboard'
                    onClick={() => navigate({ to: '/' })}
                >
                    {t('notFoundPage.toDashboard')}
                </Button>
            }
        >
            <Notice variant='danger'>{t('notFoundPage.message')}</Notice>
        </MessagePage>
    );
}

/**
 * Shown when a page fails to load or to render. It never shows the error itself, whose cause is in the server's log.
 * Trying again reloads the whole page, which also helps a tab left open while a new version was deployed, whose code
 * files are gone.
 */
export function RouteErrorPage() {
    const { t } = useTranslation();
    return (
        <MessagePage
            data-testid='route-error'
            title={t('errorPage.title')}
            action={
                <Button
                    data-testid='route-error-retry'
                    onClick={() => window.location.reload()}
                >
                    {t('errorPage.retry')}
                </Button>
            }
        >
            <Notice variant='danger'>{t('errorPage.message')}</Notice>
        </MessagePage>
    );
}
