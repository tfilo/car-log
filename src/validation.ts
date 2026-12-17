// Zod helpers shared by every feature's schemas.
import { i18n } from './i18n';

/** A Zod error option that translates `key`, with the values its message names, each time a value is validated. */
export const translated =
    (key: string, values: Record<string, unknown> = {}) =>
    () =>
        i18n.t(key, values);
