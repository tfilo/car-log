/* eslint-disable react-refresh/only-export-components */
import { createFileRoute } from '@tanstack/react-router';
import { Page } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { ImportForm } from '../../import/import-form';
import { EmailChangeForm } from '../../profile/email-change-form';
import { PasswordChangeForm } from '../../profile/password-change-form';
import { UsernameChangeForm } from '../../profile/username-change-form';

// Profile: the logged-in User changes their own password, email and username, and imports their data from Refueling Log. Opened with the Header's Profile button.
export const Route = createFileRoute('/_authenticated/profile')({
    component: ProfilePage
});

function ProfilePage() {
    const { t } = useTranslation();
    const { user } = Route.useRouteContext();

    return (
        <Page
            data-testid='profile'
            title={t('profile.title')}
        >
            <PasswordChangeForm username={user.username} />
            <EmailChangeForm
                username={user.username}
                email={user.email}
            />
            <UsernameChangeForm username={user.username} />
            <ImportForm />
        </Page>
    );
}
