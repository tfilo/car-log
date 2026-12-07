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
    globalIgnores(['node_modules', '.tanstack', '.output', 'src/routeTree.gen.ts', 'src/generated']),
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
            ecmaVersion: 2020,
            globals: globals.browser
        }
    }
]);
