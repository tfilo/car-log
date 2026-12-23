import js from '@eslint/js';
import path from 'node:path';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import eslintPluginTailwindcss from 'eslint-plugin-tailwindcss';
import { defineConfig, globalIgnores } from 'eslint/config';
import pluginQuery from '@tanstack/eslint-plugin-query';

export default defineConfig([
    globalIgnores(['node_modules', '.tanstack', '.output', 'src/routeTree.gen.ts', 'src/generated', 'test-results', 'playwright-report']),
    eslintPluginTailwindcss.configs['flat/recommended'] || eslintPluginTailwindcss.configs.recommended,
    {
        settings: {
            // Define the tailwindcss settings with the MANDATORY `cssConfigPath`
            tailwindcss: {
                cssConfigPath: path.resolve(import.meta.dirname, 'src/styles.css')
            }
        },
        rules: {
            'tailwindcss/no-custom-classname': [
                'error',
                {
                    whitelist: ['tope-ui-.*']
                }
            ],
            'tailwindcss/no-unnecessary-arbitrary-value': 'off',
            'no-duplicate-imports': 'error'
        }
    },
    {
        files: ['**/*.{ts,tsx}'],
        extends: [
            js.configs.recommended,
            tseslint.configs.recommended,
            reactHooks.configs.flat.recommended,
            reactRefresh.configs.vite,
            pluginQuery.configs['flat/recommended']
        ],
        languageOptions: {
            ecmaVersion: 2020
        }
    },
    {
        // Deprecated APIs (marked @deprecated) are never used.
        files: ['**/*.{ts,tsx}'],
        languageOptions: {
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname
            }
        },
        rules: {
            '@typescript-eslint/no-deprecated': 'error'
        }
    },
    {
        files: ['src/**/*.{js,jsx,ts,tsx}'],
        languageOptions: {
            globals: globals.browser
        }
    },
    {
        // An emailed link's token is made and checked in one place; only sessions also make tokens.
        files: ['**/*.{ts,tsx}'],
        ignores: ['src/auth/link-token.server.ts', 'src/auth/session.server.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            group: ['**/token.server'],
                            importNames: ['generateToken'],
                            message:
                                'For a token in an emailed link, use createLinkToken and assertLinkTokenUsable from src/auth/link-token.server.ts.'
                        }
                    ]
                }
            ]
        }
    },
    {
        // Every browser test also fails on a Content Security Policy violation. The TypeScript version of the rule, because
        // setting `no-restricted-imports` again would replace the restriction above.
        files: ['e2e/**/*.spec.ts'],
        rules: {
            '@typescript-eslint/no-restricted-imports': [
                'error',
                {
                    paths: [
                        {
                            name: '@playwright/test',
                            importNames: ['test'],
                            message: 'Import test from e2e/test.ts, which fails on a Content Security Policy violation.'
                        }
                    ]
                }
            ]
        }
    },
    {
        // Tests, test helpers and config files outside src/ run in Node.js.
        files: ['**/*.{js,mjs,cjs,ts,mts,cts}'],
        ignores: ['src/**'],
        languageOptions: {
            globals: globals.node
        }
    }
]);
