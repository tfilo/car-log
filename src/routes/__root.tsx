/* eslint-disable react-refresh/only-export-components */
// src/routes/__root.tsx
import { lazy, Suspense, type ReactNode } from 'react';
import { Outlet, createRootRouteWithContext, HeadContent, Scripts, ClientOnly } from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';

import { getCurrentUser } from '../auth/auth.functions';
import { AppHeader } from '../components/app-header';
import { ErrorPage } from '../components/error-page';
import { PageArea } from '../components/page-area';
import { AppToastContainer } from '../components/toast-container';
import { i18n } from '../i18n';
import { contentSecurityPolicy } from '../security-headers';
import '../styles.css';

const Devtools = import.meta.env.DEV ? lazy(() => import('../devtools')) : () => null;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
    // Runs on every navigation, so the current User (and the session's extension) is always fresh.
    beforeLoad: async () => ({ user: await getCurrentUser() }),
    // Sent with every page, "not found" and error pages included: the root route is part of each of them.
    headers: ({ ssr }) => (ssr?.nonce ? { 'Content-Security-Policy': contentSecurityPolicy(ssr.nonce) } : undefined),
    head: () => ({
        meta: [
            {
                charSet: 'utf-8'
            },
            {
                name: 'viewport',
                content: 'width=device-width, initial-scale=1'
            },
            {
                title: i18n.t('appName')
            },
            { name: 'theme-color', content: '#0852ba' },
            { name: 'apple-mobile-web-app-title', content: i18n.t('appName') }
        ],
        links: [
            { rel: 'icon', href: '/favicon.ico', sizes: '16x16 32x32' },
            { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/icons/icon-32.png' },
            { rel: 'apple-touch-icon', sizes: '180x180', href: '/icons/icon-180.png' },
            { rel: 'manifest', href: '/site.webmanifest' }
        ]
    }),
    errorComponent: RootError,
    // notFoundComponent: NotFoundPage, // TODO
    component: RootComponent
});

function RootComponent() {
    return (
        <RootDocument>
            <Outlet />
        </RootDocument>
    );
}

// Replaces RootComponent, so it renders the document too.
function RootError() {
    return (
        <RootDocument>
            <ErrorPage />
        </RootDocument>
    );
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
    return (
        <html lang='sk'>
            <head>
                <HeadContent />
            </head>
            <body className='text-default'>
                <I18nextProvider i18n={i18n}>
                    <AppHeader />
                    <PageArea>{children}</PageArea>
                    <AppToastContainer />
                    <ClientOnly>
                        <Suspense fallback={null}>
                            <Devtools />
                        </Suspense>
                    </ClientOnly>
                </I18nextProvider>
                <Scripts />
            </body>
        </html>
    );
}
