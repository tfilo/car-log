import { afterEach, describe, expect, it } from 'vitest';
import { getEnv } from '../config/env.server';
import { hasCurrentParameters, hashPassword, verifyPassword } from './password.server';

const PASSWORD = 'correct horse battery staple';

describe('password hashing', () => {
    const original = { ...getEnv().passwordHashing };

    afterEach(() => {
        Object.assign(getEnv().passwordHashing, original);
    });

    it('verifies a password against its own hash and rejects another password', async () => {
        const hash = await hashPassword(PASSWORD);

        expect(await verifyPassword(PASSWORD, hash)).toBe(true);
        expect(await verifyPassword('wrong password', hash)).toBe(false);
    });

    it('stores the configured parameters in the hash, but not the pepper', async () => {
        Object.assign(getEnv().passwordHashing, { memory: 1024, passes: 1, parallelism: 2 });

        const hash = await hashPassword(PASSWORD);

        expect(hash).toMatch(/^\$argon2id\$v=19\$m=1024,t=1,p=2\$/);
        expect(hash).not.toContain(original.pepper);
    });

    it('still verifies a hash made with other parameters after they change', async () => {
        Object.assign(getEnv().passwordHashing, { memory: 1024, passes: 1, parallelism: 2 });
        const hash = await hashPassword(PASSWORD);

        Object.assign(getEnv().passwordHashing, { memory: original.memory, passes: original.passes, parallelism: original.parallelism });

        expect(await verifyPassword(PASSWORD, hash)).toBe(true);
    });

    it.each([{ memory: 2048 }, { passes: 2 }, { parallelism: 1 }])('tells a hash made before %o was configured', async (changed) => {
        Object.assign(getEnv().passwordHashing, { memory: 1024, passes: 1, parallelism: 2 });
        const hash = await hashPassword(PASSWORD);
        expect(hasCurrentParameters(hash)).toBe(true);

        Object.assign(getEnv().passwordHashing, changed);

        expect(hasCurrentParameters(hash)).toBe(false);
    });

    it('rejects the right password once the pepper changes', async () => {
        const hash = await hashPassword(PASSWORD);

        getEnv().passwordHashing.pepper = 'another-pepper-of-at-least-32-characters';

        expect(await verifyPassword(PASSWORD, hash)).toBe(false);
    });

    it('never matches a malformed hash', async () => {
        expect(await verifyPassword(PASSWORD, 'not-a-real-hash')).toBe(false);
    });
});
