/* eslint-disable react-refresh/only-export-components */
// src/routes/__root.tsx
import { lazy, Suspense, type ReactNode } from 'react';
import { Outlet, createRootRoute, HeadContent, Scripts, ClientOnly } from '@tanstack/react-router';
import { I18nextProvider } from 'react-i18next';
import { Content, Header } from '@tfilo/tope-ui';

import { i18n } from '../i18n';
import '../styles.css';

const Devtools = import.meta.env.DEV ? lazy(() => import('../devtools')) : () => null;

export const Route = createRootRoute({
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
    // errorComponent: RouteError, // TODO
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

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
    return (
        <html lang='sk'>
            <head>
                <HeadContent />
            </head>
            <body className='text-default'>
                <I18nextProvider i18n={i18n}>
                    <Header /* menu={...} onLogout={...} */ />
                    <Content>{children}</Content>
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
