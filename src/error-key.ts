import type { UNEXPECTED } from './run-action';

/**
 * Makes a module's error-key function: the translation key of a refused or failed action, `<prefix>.errors.<code>`.
 * The prefix is the module's namespace in the translations, such as `vehicles`.
 */
export function errorKeyFor<Code extends string>(prefix: string): (error: Code | typeof UNEXPECTED) => string {
    return (error) => `${prefix}.errors.${error}`;
}
