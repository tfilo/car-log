import { createRouter } from '@tanstack/react-router';
import { QueryClient, QueryCache } from '@tanstack/react-query';
import { createIsomorphicFn } from '@tanstack/react-start';
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query';
import { ErrorPage } from './components/error-page';
import { routeTree } from './routeTree.gen';
import { createNonce } from './security-headers';

// The server makes a router for each request, so each page gets its own nonce.
const getSsrOptions = createIsomorphicFn().server(() => ({ nonce: createNonce() }));

export function getRouter() {
    const queryClient = new QueryClient({
        queryCache: new QueryCache(),
        defaultOptions: {
            queries: { staleTime: 30_000 }
        }
    });

    const router = createRouter({
        routeTree,
        context: { queryClient },
        defaultErrorComponent: ErrorPage,
        scrollRestoration: true,
        defaultPreload: 'intent',
        defaultPreloadStaleTime: 0,
        ssr: getSsrOptions()
    });

    setupRouterSsrQueryIntegration({
        router,
        queryClient
    });

    return router;
}
