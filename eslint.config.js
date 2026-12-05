import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', '.wrangler', 'node_modules', 'worker-configuration.d.ts', 'public/sw.js'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/web/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // The planner and suggestions modules must stay free of Cloudflare and worker imports.
    files: ['src/planner/**/*.ts', 'src/suggestions/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: ['cloudflare:*', '**/worker/**', 'hono', 'hono/*', 'drizzle-orm', 'drizzle-orm/*'] },
      ],
    },
  },
);
