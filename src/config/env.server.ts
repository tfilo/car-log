import { z } from 'zod';

/** The app's whole configuration, read from environment variables in one place. */
export type Env = {
    databaseUrl: string;
    registrationEnabled: boolean;
    /** Public base URL used to build links in emails, without a trailing slash. */
    appUrl: string;
    smtp: {
        host: string;
        port: number;
        user: string | undefined;
        password: string | undefined;
        /** Whether an email is sent only over an encrypted connection; when false, the connection is encrypted only if the server offers it. */
        requireTls: boolean;
        from: string;
    };
    uploadDir: string;
    /** The most pixels a Vehicle picture's longer side may have. */
    vehiclePictureSize: number;
    /** The largest Backup file the Import reads, in MB. */
    backupMaxMegabytes: number;
    /** How new password hashes are made. A stored hash keeps its parameters until its User logs in; the pepper is never stored. */
    passwordHashing: {
        /**
         * Passed to argon2id as its secret when hashing and verifying. Changing it makes every stored password stop matching.
         * Also keys the hash that failed logins are grouped by (login-limit.server.ts).
         */
        pepper: string;
        /** Memory cost in KiB. */
        memory: number;
        passes: number;
        parallelism: number;
    };
};

/** An empty value counts as not set, so `SMTP_USER=` in an .env file means "no authentication". */
const optionalString = z
    .string()
    .optional()
    .transform((value) => (value === '' ? undefined : value));

/** A whole number from 1 to `max`, written with digits only. Any other value, or none, is refused with `message`. */
function positiveInteger(message: string, max: number) {
    return z.string(message).regex(/^\d+$/, message).transform(Number).pipe(z.number().int().min(1, message).max(max, message));
}

/** A whole number from 1 to `max`, or `fallback` when the variable is unset or empty. */
function optionalPositiveInteger(fallback: number, message: string, max = Number.MAX_SAFE_INTEGER) {
    return optionalString.pipe(positiveInteger(message, max).default(fallback));
}

/** Exactly `true` or `false`. */
const strictBoolean = z.stringbool({ truthy: ['true'], falsy: ['false'], case: 'sensitive', error: 'Expected true or false' });

const MAX_PORT = 65_535;
// The limits node:crypto's argon2 accepts.
const ARGON2_MAX = 2 ** 32 - 1;
const ARGON2_MAX_PARALLELISM = 2 ** 24 - 1;
/** A JavaScript string, which holds the file's text, cannot be much longer than about 512 MB. */
const BACKUP_MAX_MEGABYTES = 500;
/** Shorter peppers are too easy to guess; `openssl rand -base64 32` makes a 44-character one. */
const MIN_PEPPER_LENGTH = 32;

const envSchema = z
    .object({
        DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
        REGISTRATION_ENABLED: strictBoolean,
        APP_URL: z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, '')),
        SMTP_HOST: z.string().min(1),
        SMTP_PORT: positiveInteger(`Expected a whole number from 1 to ${MAX_PORT}`, MAX_PORT),
        SMTP_USER: optionalString,
        SMTP_PASSWORD: optionalString,
        SMTP_REQUIRE_TLS: optionalString.pipe(strictBoolean.default(true)),
        SMTP_FROM: z.string().min(1),
        UPLOAD_DIR: z.string().min(1),
        VEHICLE_PICTURE_SIZE: optionalPositiveInteger(800, 'Expected a positive whole number of pixels'),
        BACKUP_MAX_MB: optionalPositiveInteger(10, `Expected a whole number of MB from 1 to ${BACKUP_MAX_MEGABYTES}`, BACKUP_MAX_MEGABYTES),
        PASSWORD_PEPPER: z.string().min(MIN_PEPPER_LENGTH, `Expected at least ${MIN_PEPPER_LENGTH} characters`),
        ARGON2_MEMORY: optionalPositiveInteger(65_536, `Expected a whole number of KiB from 1 to ${ARGON2_MAX}`, ARGON2_MAX),
        ARGON2_PASSES: optionalPositiveInteger(3, `Expected a whole number from 1 to ${ARGON2_MAX}`, ARGON2_MAX),
        ARGON2_PARALLELISM: optionalPositiveInteger(
            1,
            `Expected a whole number from 1 to ${ARGON2_MAX_PARALLELISM}`,
            ARGON2_MAX_PARALLELISM
        )
    })
    .refine((value) => (value.SMTP_USER === undefined) === (value.SMTP_PASSWORD === undefined), {
        error: 'SMTP_USER and SMTP_PASSWORD must be set together, or both left empty',
        path: ['SMTP_PASSWORD']
    })
    .refine((value) => value.ARGON2_MEMORY >= 8 * value.ARGON2_PARALLELISM, {
        error: 'ARGON2_MEMORY must be at least 8 KiB for each lane of ARGON2_PARALLELISM',
        path: ['ARGON2_MEMORY']
    });

/**
 * Validates raw environment variables. Throws one error that lists every missing or invalid variable.
 * The SMTP_USER/SMTP_PASSWORD pairing and the ARGON2_MEMORY/ARGON2_PARALLELISM minimum are checked only once every
 * variable is valid on its own.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
    const result = envSchema.safeParse(source);
    if (!result.success) {
        throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
    }
    const parsed = result.data;
    return {
        databaseUrl: parsed.DATABASE_URL,
        registrationEnabled: parsed.REGISTRATION_ENABLED,
        appUrl: parsed.APP_URL,
        smtp: {
            host: parsed.SMTP_HOST,
            port: parsed.SMTP_PORT,
            user: parsed.SMTP_USER,
            password: parsed.SMTP_PASSWORD,
            requireTls: parsed.SMTP_REQUIRE_TLS,
            from: parsed.SMTP_FROM
        },
        uploadDir: parsed.UPLOAD_DIR,
        vehiclePictureSize: parsed.VEHICLE_PICTURE_SIZE,
        backupMaxMegabytes: parsed.BACKUP_MAX_MB,
        passwordHashing: {
            pepper: parsed.PASSWORD_PEPPER,
            memory: parsed.ARGON2_MEMORY,
            passes: parsed.ARGON2_PASSES,
            parallelism: parsed.ARGON2_PARALLELISM
        }
    };
}

let cached: Env | undefined;

/** The validated configuration of the running process, parsed from `process.env` on first use. */
export function getEnv(): Env {
    cached ??= parseEnv(process.env);
    return cached;
}
