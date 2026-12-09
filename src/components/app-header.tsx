import { useRouteContext, useRouter, useRouterState } from '@tanstack/react-router';
import { Header, type MenuItem } from '@tfilo/tope-ui';
import { HomeIcon } from '@heroicons/react/16/solid';
import { useTranslation } from 'react-i18next';
import { logoutFn } from '../auth/auth.functions';

/** The app's header with the main menu and Logout. Shown only to a logged-in User. */
export function AppHeader() {
    const { t } = useTranslation();
    const router = useRouter();
    const user = useRouteContext({ from: '__root__', select: (context) => context.user });
    const pathname = useRouterState({ select: (state) => state.location.pathname });

    if (!user) {
        return null;
    }

    const menu: MenuItem[] = [
        {
            label: t('navigation.dashboard'),
            icon: HomeIcon,
            active: pathname === '/',
            onClick: () => router.navigate({ to: '/' })
        }
    ];

    const handleLogout = async () => {
        await logoutFn();
        // Every navigation reloads the current User, so the header disappears on the login page.
        await router.navigate({ to: '/login' });
    };

    return (
        <Header
            data-testid='header'
            menu={menu}
            onLogout={handleLogout}
        />
    );
}
