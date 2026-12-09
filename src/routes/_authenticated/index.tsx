/* eslint-disable react-refresh/only-export-components */
import { createFileRoute } from '@tanstack/react-router';
import { Page } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';

// Nástenka (dashboard). A placeholder until the dashboard ticket fills it in.
export const Route = createFileRoute('/_authenticated/')({
    component: DashboardPage
});

function DashboardPage() {
    const { t } = useTranslation();
    return (
        <Page
            data-testid='dashboard'
            title={t('dashboard.title')}
        />
    );
}
