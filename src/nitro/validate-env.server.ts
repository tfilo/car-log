import { definePlugin } from 'nitro';
import { getEnv } from '../config/env.server';

// Nitro runs plugins when the server boots, before it serves any request.
// A missing or invalid environment variable therefore stops the server immediately with a clear message.
export default definePlugin(() => {
    getEnv();
});
