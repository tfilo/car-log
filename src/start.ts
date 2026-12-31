import { createCsrfMiddleware, createStart } from '@tanstack/react-start';
import { genericErrorMiddleware } from './server-errors';

// The framework refuses server function requests from other sites on its own only while the app has no start options.
// With this file present, that protection has to be listed here. It also covers every route that takes anything but a
// page view or a download, such as the uploads (src/upload.ts).
const csrfMiddleware = createCsrfMiddleware({
    filter: ({ handlerType, request }) => handlerType === 'serverFn' || !['GET', 'HEAD', 'OPTIONS'].includes(request.method)
});

export const startInstance = createStart(() => ({
    requestMiddleware: [csrfMiddleware],
    functionMiddleware: [genericErrorMiddleware]
}));
