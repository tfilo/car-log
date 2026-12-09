import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const argon2Async = promisify(argon2);

// OWASP's recommended minimum for argon2id: 19 MiB of memory, 2 passes, 1 lane.
const PARAMETERS = { memory: 19_456, passes: 2, parallelism: 1, tagLength: 32 };
const SALT_BYTES = 16;

// Stored in the PHC string format, e.g. `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>` (base64 without padding),
// so the parameters can be raised later without breaking existing hashes.
const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

const toBase64 = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '');

/** Hashes a password with argon2id and a random salt. */
export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(SALT_BYTES);
    const hash = await argon2Async('argon2id', { message: password, nonce: salt, ...PARAMETERS });
    const { memory, passes, parallelism } = PARAMETERS;
    return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${toBase64(salt)}$${toBase64(hash)}`;
}

/** Checks a password against a stored hash in constant time. A malformed hash never matches. */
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
