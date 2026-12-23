import { createCsrfMiddleware, createStart } from '@tanstack/react-start';
import { genericErrorMiddleware } from './server-errors';

// The framework refuses server function requests from other sites on its own only while the app has no start options.
// With this file present, that protection has to be listed here.
const csrfMiddleware = createCsrfMiddleware({ filter: ({ handlerType }) => handlerType === 'serverFn' });

export const startInstance = createStart(() => ({
    requestMiddleware: [csrfMiddleware],
    functionMiddleware: [genericErrorMiddleware]
}));
