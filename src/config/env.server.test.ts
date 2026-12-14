import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.server';

const validSource = {
    DATABASE_URL: 'postgresql://carlog:carlog@localhost:5432/carlog',
    REGISTRATION_ENABLED: 'true',
    APP_URL: 'https://car-log.example.com',
    SMTP_HOST: 'smtp.example.com',
    SMTP_PORT: '587',
    SMTP_USER: 'mailer',
    SMTP_PASSWORD: 'secret',
    SMTP_FROM: 'Denník vozidla <noreply@example.com>',
    UPLOAD_DIR: '/data/uploads'
};

describe('parseEnv', () => {
    it('reads a complete configuration', () => {
        expect(parseEnv(validSource)).toEqual({
            databaseUrl: 'postgresql://carlog:carlog@localhost:5432/carlog',
            registrationEnabled: true,
            appUrl: 'https://car-log.example.com',
            smtp: {
                host: 'smtp.example.com',
                port: 587,
                user: 'mailer',
                password: 'secret',
                from: 'Denník vozidla <noreply@example.com>'
            },
            uploadDir: '/data/uploads',
            vehiclePicture: { largeSize: 1200, smallSize: 640 }
        });
    });

    it('names every missing or invalid variable in one error', () => {
        const parse = () => parseEnv({ ...validSource, DATABASE_URL: undefined, REGISTRATION_ENABLED: 'yes', SMTP_PORT: 'abc' });

        expect(parse).toThrow(/Invalid environment configuration/);
        expect(parse).toThrow(/DATABASE_URL/);
        expect(parse).toThrow(/REGISTRATION_ENABLED/);
        expect(parse).toThrow(/SMTP_PORT/);
        expect(parse).not.toThrow(/APP_URL/);
    });

    it('treats empty SMTP credentials as no authentication', () => {
        const env = parseEnv({ ...validSource, SMTP_USER: '', SMTP_PASSWORD: '' });

        expect(env.smtp.user).toBeUndefined();
        expect(env.smtp.password).toBeUndefined();
    });

    it('rejects an SMTP user without a password', () => {
        expect(() => parseEnv({ ...validSource, SMTP_PASSWORD: '' })).toThrow(/SMTP_PASSWORD/);
    });

    it('drops a trailing slash from APP_URL so email links can append paths', () => {
        expect(parseEnv({ ...validSource, APP_URL: 'https://car-log.example.com/' }).appUrl).toBe('https://car-log.example.com');
    });

    describe('vehicle picture sizes', () => {
        it('defaults to 1200 px large and 640 px small when unset', () => {
            expect(parseEnv(validSource).vehiclePicture).toEqual({ largeSize: 1200, smallSize: 640 });
        });

        it('treats empty values as unset', () => {
            const env = parseEnv({ ...validSource, VEHICLE_PICTURE_LARGE_SIZE: '', VEHICLE_PICTURE_SMALL_SIZE: '' });

            expect(env.vehiclePicture).toEqual({ largeSize: 1200, smallSize: 640 });
        });

        it('reads custom limits as numbers', () => {
            const env = parseEnv({ ...validSource, VEHICLE_PICTURE_LARGE_SIZE: '2000', VEHICLE_PICTURE_SMALL_SIZE: '800' });

            expect(env.vehiclePicture).toEqual({ largeSize: 2000, smallSize: 800 });
        });

        it('accepts a small limit equal to the large limit', () => {
            const env = parseEnv({ ...validSource, VEHICLE_PICTURE_LARGE_SIZE: '800', VEHICLE_PICTURE_SMALL_SIZE: '800' });

            expect(env.vehiclePicture).toEqual({ largeSize: 800, smallSize: 800 });
        });

        it.each(['0', '-640', '640.5', 'abc', '640px'])('rejects %s as a limit, naming the variable', (value) => {
            expect(() => parseEnv({ ...validSource, VEHICLE_PICTURE_LARGE_SIZE: value })).toThrow(/VEHICLE_PICTURE_LARGE_SIZE/);
            expect(() => parseEnv({ ...validSource, VEHICLE_PICTURE_SMALL_SIZE: value })).toThrow(/VEHICLE_PICTURE_SMALL_SIZE/);
        });

        it('names both invalid limits in one error', () => {
            const parse = () => parseEnv({ ...validSource, VEHICLE_PICTURE_LARGE_SIZE: '0', VEHICLE_PICTURE_SMALL_SIZE: 'abc' });

            expect(parse).toThrow(/VEHICLE_PICTURE_LARGE_SIZE/);
            expect(parse).toThrow(/VEHICLE_PICTURE_SMALL_SIZE/);
        });

        it('rejects a small limit larger than the large limit', () => {
            expect(() => parseEnv({ ...validSource, VEHICLE_PICTURE_LARGE_SIZE: '600', VEHICLE_PICTURE_SMALL_SIZE: '640' })).toThrow(
                /VEHICLE_PICTURE_SMALL_SIZE/
            );
        });

        it('rejects a small limit larger than the default large limit', () => {
            expect(() => parseEnv({ ...validSource, VEHICLE_PICTURE_SMALL_SIZE: '1201' })).toThrow(/VEHICLE_PICTURE_SMALL_SIZE/);
        });
    });
});
