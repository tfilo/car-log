import { useRouteContext, useRouter, useRouterState } from '@tanstack/react-router';
import { Header, type MenuItem } from '@tfilo/tope-ui';
import { BanknotesIcon, BeakerIcon, ChartBarIcon, HomeIcon, TruckIcon, UsersIcon } from '@heroicons/react/16/solid';
import { useTranslation } from 'react-i18next';
import { logoutFn } from '../auth/auth.functions';
import { authErrorKey } from '../auth/auth-error-key';
import { runAction } from '../run-action';
import { showToast } from './toast';
import { Role } from '../generated/prisma/enums';

/** The app's header with the main menu, Profile and Logout. Shown only to a logged-in User. */
export function AppHeader() {
    const { t } = useTranslation();
    const router = useRouter();
    const user = useRouteContext({ from: '__root__', select: (context) => context.user });
    const pathname = useRouterState({ select: (state) => state.location.pathname });
    // The selected Vehicle, kept when moving between the pages that share it.
    const vehicleId = useRouterState({ select: (state) => state.location.search.vehicleId });

    if (!user) {
        return null;
    }

    const menu: MenuItem[] = [
        {
            label: t('navigation.dashboard'),
            icon: HomeIcon,
            active: pathname === '/',
            onClick: () => router.navigate({ to: '/' })
        },
        {
            label: t('navigation.refuelings'),
            icon: BeakerIcon,
            active: pathname.startsWith('/refuelings'),
            onClick: () => router.navigate({ to: '/refuelings', search: { vehicleId } })
        },
        {
            label: t('navigation.expenses'),
            icon: BanknotesIcon,
            active: pathname.startsWith('/expenses'),
            onClick: () => router.navigate({ to: '/expenses', search: { vehicleId } })
        },
        {
            label: t('navigation.statistics'),
            icon: ChartBarIcon,
            active: pathname.startsWith('/statistics'),
            onClick: () => router.navigate({ to: '/statistics', search: { vehicleId } })
        },
        {
            label: t('navigation.vehicles'),
            icon: TruckIcon,
            active: pathname.startsWith('/vehicles'),
            onClick: () => router.navigate({ to: '/vehicles' })
        },
        // Admin only; the page and its server functions refuse everyone else too.
        ...(user.role === Role.ADMIN
            ? [
                  {
                      label: t('navigation.users'),
                      icon: UsersIcon,
                      active: pathname.startsWith('/users'),
                      onClick: () => router.navigate({ to: '/users' })
                  }
              ]
            : [])
    ];

    const handleLogout = async () => {
        const result = await runAction(() => logoutFn());
        if (!result.ok) {
            showToast('error', t(authErrorKey(result.error)), { testId: 'logout-error' });
            return;
        }
        // Every navigation reloads the current User, so the header disappears on the login page.
        await router.navigate({ to: '/login' });
    };

    return (
        <Header
            data-testid='header'
            menu={menu}
            onProfile={() => router.navigate({ to: '/profile' })}
            onLogout={handleLogout}
        />
    );
}
