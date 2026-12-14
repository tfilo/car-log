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
    /** The most pixels a Vehicle picture's longer side may have in each picture size. */
    vehiclePicture: {
        largeSize: number;
        smallSize: number;
    };
};

/** An empty value counts as not set, so `SMTP_USER=` in an .env file means "no authentication". */
const optionalString = z
    .string()
    .optional()
    .transform((value) => (value === '' ? undefined : value));

/** A positive whole number of pixels, or `fallback` when the variable is unset or empty. */
function optionalPixels(fallback: number) {
    return optionalString.pipe(
        z
            .string()
            .regex(/^\d+$/, 'Expected a positive whole number of pixels')
            .transform(Number)
            .pipe(z.number().int().positive('Expected a positive whole number of pixels'))
            .default(fallback)
    );
}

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
        UPLOAD_DIR: z.string().min(1),
        VEHICLE_PICTURE_LARGE_SIZE: optionalPixels(1200),
        VEHICLE_PICTURE_SMALL_SIZE: optionalPixels(640)
    })
    .refine((value) => (value.SMTP_USER === undefined) === (value.SMTP_PASSWORD === undefined), {
        message: 'SMTP_USER and SMTP_PASSWORD must be set together, or both left empty',
        path: ['SMTP_PASSWORD']
    })
    .refine((value) => value.VEHICLE_PICTURE_SMALL_SIZE <= value.VEHICLE_PICTURE_LARGE_SIZE, {
        message: 'VEHICLE_PICTURE_SMALL_SIZE must not be larger than VEHICLE_PICTURE_LARGE_SIZE',
        path: ['VEHICLE_PICTURE_SMALL_SIZE']
    });

/**
 * Validates raw environment variables. Throws one error that lists every missing or invalid variable.
 * The SMTP_USER/SMTP_PASSWORD pairing and the order of the two picture sizes are checked only once every variable is
 * valid on its own.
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
        uploadDir: parsed.UPLOAD_DIR,
        vehiclePicture: {
            largeSize: parsed.VEHICLE_PICTURE_LARGE_SIZE,
            smallSize: parsed.VEHICLE_PICTURE_SMALL_SIZE
        }
    };
}

let cached: Env | undefined;

/** The validated configuration of the running process, parsed from `process.env` on first use. */
export function getEnv(): Env {
    cached ??= parseEnv(process.env);
    return cached;
}
