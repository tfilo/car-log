import { createRouter } from '@tanstack/react-router';
import { QueryClient, QueryCache } from '@tanstack/react-query';
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query';
import { ErrorPage } from './components/error-page';
import { routeTree } from './routeTree.gen';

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
        defaultPreloadStaleTime: 0
    });

    setupRouterSsrQueryIntegration({
        router,
        queryClient
    });

    return router;
}
