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
        from: string;
    };
    uploadDir: string;
};

/** An empty value counts as not set, so `SMTP_USER=` in an .env file means "no authentication". */
const optionalString = z
    .string()
    .optional()
    .transform((value) => (value === '' ? undefined : value));

const envSchema = z
    .object({
        DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
        REGISTRATION_ENABLED: z.stringbool({ truthy: ['true'], falsy: ['false'], case: 'sensitive' }),
        APP_URL: z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, '')),
        SMTP_HOST: z.string().min(1),
        SMTP_PORT: z.coerce.number().int().min(1).max(65535),
        SMTP_USER: optionalString,
        SMTP_PASSWORD: optionalString,
        SMTP_FROM: z.string().min(1),
        UPLOAD_DIR: z.string().min(1)
    })
    .refine((value) => (value.SMTP_USER === undefined) === (value.SMTP_PASSWORD === undefined), {
        message: 'SMTP_USER and SMTP_PASSWORD must be set together, or both left empty',
        path: ['SMTP_PASSWORD']
    });

/**
 * Validates raw environment variables. Throws one error that lists every missing or invalid variable.
 * The SMTP_USER/SMTP_PASSWORD pairing is checked only once every variable is valid on its own.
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
            from: parsed.SMTP_FROM
        },
        uploadDir: parsed.UPLOAD_DIR
    };
}

let cached: Env | undefined;

/** The validated configuration of the running process, parsed from `process.env` on first use. */
export function getEnv(): Env {
    cached ??= parseEnv(process.env);
    return cached;
}
