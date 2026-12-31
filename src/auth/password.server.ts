import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { getEnv } from '../config/env.server';

const argon2Async = promisify(argon2);

const TAG_LENGTH = 32;
const SALT_BYTES = 16;

// Stored in the PHC string format, e.g. `$argon2id$v=19$m=65536,t=3,p=1$<salt>$<hash>` (base64 without padding),
// so the parameters (ARGON2_MEMORY, ARGON2_PASSES, ARGON2_PARALLELISM) can be raised later without breaking existing
// hashes; `login` then replaces a User's hash with one made with the new parameters. The pepper (PASSWORD_PEPPER) is passed as argon2's secret and is never stored.
const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

const toBase64 = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '');

/** The start of a PHC string, up to its salt: the algorithm and its parameters. */
const phcPrefix = ({ memory, passes, parallelism }: { memory: number; passes: number; parallelism: number }) =>
    `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$`;

/** Hashes a password with argon2id, a random salt, the pepper and the configured parameters. */
export async function hashPassword(password: string): Promise<string> {
    const { pepper, memory, passes, parallelism } = getEnv().passwordHashing;
    const salt = randomBytes(SALT_BYTES);
    const hash = await argon2Async('argon2id', {
        message: password,
        nonce: salt,
        secret: pepper,
        memory,
        passes,
        parallelism,
        tagLength: TAG_LENGTH
    });
    return `${phcPrefix({ memory, passes, parallelism })}${toBase64(salt)}$${toBase64(hash)}`;
}

/** Whether a stored hash was made with the parameters configured now, so hashing its password again would gain nothing. */
export function hasCurrentParameters(storedHash: string): boolean {
    return storedHash.startsWith(phcPrefix(getEnv().passwordHashing));
}

/**
 * Checks a password against a stored hash in constant time, with the parameters stored in the hash and the current
 * pepper. A malformed hash never matches.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
    const match = PHC.exec(storedHash);
    if (!match) {
        return false;
    }
    const [, memory, passes, parallelism, salt, expected] = match;
    const expectedBytes = Buffer.from(expected, 'base64');
    const actual = await argon2Async('argon2id', {
        message: password,
        nonce: Buffer.from(salt, 'base64'),
        secret: getEnv().passwordHashing.pepper,
        memory: Number(memory),
        passes: Number(passes),
        parallelism: Number(parallelism),
        tagLength: expectedBytes.length
    });
    return timingSafeEqual(actual, expectedBytes);
}

// A hash of a random password, checked when a login names no existing user,
// so the answer takes as long as for a real user and does not reveal which usernames exist.
let dummyHash: Promise<string> | undefined;

/** Spends the same time as `verifyPassword` and always fails. */
export async function verifyAgainstDummyHash(password: string): Promise<false> {
    dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
    await verifyPassword(password, await dummyHash);
    return false;
}
