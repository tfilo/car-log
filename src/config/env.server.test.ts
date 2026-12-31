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
    UPLOAD_DIR: '/data/uploads',
    PASSWORD_PEPPER: 'a-pepper-of-at-least-32-characters'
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
                requireTls: true,
                from: 'Denník vozidla <noreply@example.com>'
            },
            uploadDir: '/data/uploads',
            vehiclePictureSize: 800,
            backupMaxMegabytes: 10,
            passwordHashing: {
                pepper: 'a-pepper-of-at-least-32-characters',
                memory: 65_536,
                passes: 3,
                parallelism: 1
            }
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

    describe('encrypted SMTP connection', () => {
        it('is required when unset or empty', () => {
            expect(parseEnv(validSource).smtp.requireTls).toBe(true);
            expect(parseEnv({ ...validSource, SMTP_REQUIRE_TLS: '' }).smtp.requireTls).toBe(true);
        });

        it('reads true and false', () => {
            expect(parseEnv({ ...validSource, SMTP_REQUIRE_TLS: 'true' }).smtp.requireTls).toBe(true);
            expect(parseEnv({ ...validSource, SMTP_REQUIRE_TLS: 'false' }).smtp.requireTls).toBe(false);
        });

        it.each(['yes', '0', 'FALSE', ' false', 'false,true'])('rejects %j, naming the variable and what it expects', (value) => {
            expect(() => parseEnv({ ...validSource, SMTP_REQUIRE_TLS: value })).toThrow(/Expected true or false\s+→ at SMTP_REQUIRE_TLS/);
        });
    });

    describe('SMTP port', () => {
        it.each([
            ['1', 1],
            ['65535', 65_535]
        ])('accepts %s', (value, port) => {
            expect(parseEnv({ ...validSource, SMTP_PORT: value }).smtp.port).toBe(port);
        });

        it.each([undefined, '', '0', '-1', '65536', '1.5', '0x10', '1e3', ' 25 ', 'abc'])(
            'rejects %j, naming the variable and what it expects',
            (value) => {
                expect(() => parseEnv({ ...validSource, SMTP_PORT: value })).toThrow(
                    /Expected a whole number from 1 to 65535\s+→ at SMTP_PORT/
                );
            }
        );
    });

    describe('public URL of the app', () => {
        it.each(['http://localhost:3000', 'https://car-log.example.com'])('accepts %s', (value) => {
            expect(parseEnv({ ...validSource, APP_URL: value }).appUrl).toBe(value);
        });

        it('drops a trailing slash so email links can append paths', () => {
            expect(parseEnv({ ...validSource, APP_URL: 'https://car-log.example.com/' }).appUrl).toBe('https://car-log.example.com');
        });

        it.each([undefined, '', 'abc', 'car-log.example.com', 'https://', 'ftp://car-log.example.com', 'localhost:3000'])(
            'rejects %j, naming the variable',
            (value) => {
                expect(() => parseEnv({ ...validSource, APP_URL: value })).toThrow(/→ at APP_URL/);
            }
        );
    });

    describe('database URL', () => {
        it.each(['postgres://carlog:carlog@localhost:5432/carlog', 'postgresql://carlog:carlog@localhost:5432/carlog'])(
            'accepts %s',
            (value) => {
                expect(parseEnv({ ...validSource, DATABASE_URL: value }).databaseUrl).toBe(value);
            }
        );

        it.each([undefined, '', 'abc', 'localhost:5432/carlog', 'mysql://carlog:carlog@localhost:3306/carlog'])(
            'rejects %j, naming the variable',
            (value) => {
                expect(() => parseEnv({ ...validSource, DATABASE_URL: value })).toThrow(/→ at DATABASE_URL/);
            }
        );
    });

    describe('vehicle picture size', () => {
        it('defaults to 800 px when unset', () => {
            expect(parseEnv(validSource).vehiclePictureSize).toBe(800);
        });

        it('treats an empty value as unset', () => {
            expect(parseEnv({ ...validSource, VEHICLE_PICTURE_SIZE: '' }).vehiclePictureSize).toBe(800);
        });

        it('reads a custom limit as a number', () => {
            expect(parseEnv({ ...validSource, VEHICLE_PICTURE_SIZE: '1200' }).vehiclePictureSize).toBe(1200);
        });

        it.each(['0', '-640', '640.5', 'abc', '640px'])('rejects %s as a limit, naming the variable', (value) => {
            expect(() => parseEnv({ ...validSource, VEHICLE_PICTURE_SIZE: value })).toThrow(/VEHICLE_PICTURE_SIZE/);
        });
    });

    describe('largest Backup', () => {
        it('defaults to 10 MB when unset or empty', () => {
            expect(parseEnv(validSource).backupMaxMegabytes).toBe(10);
            expect(parseEnv({ ...validSource, BACKUP_MAX_MB: '' }).backupMaxMegabytes).toBe(10);
        });

        it('reads a custom limit as a number, up to 500 MB', () => {
            expect(parseEnv({ ...validSource, BACKUP_MAX_MB: '50' }).backupMaxMegabytes).toBe(50);
            expect(parseEnv({ ...validSource, BACKUP_MAX_MB: '500' }).backupMaxMegabytes).toBe(500);
        });

        it.each(['0', '-5', '2.5', 'abc', '10MB', '501'])('rejects %s as a limit, naming the variable', (value) => {
            expect(() => parseEnv({ ...validSource, BACKUP_MAX_MB: value })).toThrow(/BACKUP_MAX_MB/);
        });
    });

    describe('password pepper', () => {
        it('is required', () => {
            expect(() => parseEnv({ ...validSource, PASSWORD_PEPPER: undefined })).toThrow(/PASSWORD_PEPPER/);
        });

        it.each(['', 'x'.repeat(31)])('rejects %j as too short, naming the variable', (value) => {
            expect(() => parseEnv({ ...validSource, PASSWORD_PEPPER: value })).toThrow(/PASSWORD_PEPPER/);
        });

        it('accepts 32 characters', () => {
            expect(parseEnv({ ...validSource, PASSWORD_PEPPER: 'x'.repeat(32) }).passwordHashing.pepper).toBe('x'.repeat(32));
        });
    });

    describe('Argon2 parameters', () => {
        it('treat empty values as unset', () => {
            const env = parseEnv({ ...validSource, ARGON2_MEMORY: '', ARGON2_PASSES: '', ARGON2_PARALLELISM: '' });

            expect(env.passwordHashing).toMatchObject({ memory: 65_536, passes: 3, parallelism: 1 });
        });

        it('read custom values as numbers', () => {
            const env = parseEnv({ ...validSource, ARGON2_MEMORY: '19456', ARGON2_PASSES: '2', ARGON2_PARALLELISM: '4' });

            expect(env.passwordHashing).toMatchObject({ memory: 19_456, passes: 2, parallelism: 4 });
        });

        it('accept the largest values argon2 allows', () => {
            const env = parseEnv({
                ...validSource,
                ARGON2_MEMORY: '4294967295',
                ARGON2_PASSES: '4294967295',
                ARGON2_PARALLELISM: '16777215'
            });

            expect(env.passwordHashing).toMatchObject({ memory: 4_294_967_295, passes: 4_294_967_295, parallelism: 16_777_215 });
        });

        it.each([
            ['ARGON2_MEMORY', '4294967296'],
            ['ARGON2_PASSES', '4294967296'],
            ['ARGON2_PARALLELISM', '16777216']
        ])('rejects %s above its limit (%s)', (name, value) => {
            expect(() => parseEnv({ ...validSource, [name]: value })).toThrow(new RegExp(name));
        });

        it.each(['ARGON2_MEMORY', 'ARGON2_PASSES', 'ARGON2_PARALLELISM'])('rejects malformed values of %s, naming the variable', (name) => {
            for (const value of ['0', '-1', '1.5', 'abc', '64k', ' 3']) {
                expect(() => parseEnv({ ...validSource, [name]: value })).toThrow(new RegExp(name));
            }
        });

        it('rejects less than 8 KiB of memory for each lane', () => {
            expect(() => parseEnv({ ...validSource, ARGON2_MEMORY: '31', ARGON2_PARALLELISM: '4' })).toThrow(/ARGON2_MEMORY/);
        });

        it('accepts exactly 8 KiB of memory for each lane', () => {
            expect(parseEnv({ ...validSource, ARGON2_MEMORY: '32', ARGON2_PARALLELISM: '4' }).passwordHashing.memory).toBe(32);
        });
    });
});
