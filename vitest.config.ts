import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  // The configured cron expressions, so a test can check them against the code.
  const crons = JSON.parse(readFileSync('./wrangler.jsonc', 'utf8').match(/"crons":\s*(\[[^\]]*\])/)?.[1] ?? '[]') as string[];
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        // Tests never talk to Cloudflare: the AI binding stays local and unused.
        remoteBindings: false,
        miniflare: {
          // Test-only values. Real secrets are set with `wrangler secret put`.
          bindings: {
            TEST_MIGRATIONS: migrations,
            TEST_CRONS: crons,
            SESSION_SECRET: 'test-session-secret-not-used-anywhere-else',
            DATA_ENCRYPTION_KEY: 'test-encryption-key-not-used-anywhere-else',
            TENANT_BOOTSTRAP: JSON.stringify([
              { slug: 'alpha', name: 'Haushalt Alpha', pin: '135790' },
              { slug: 'beta', name: 'Haushalt Beta', pin: '246801' },
            ]),
            LLM_PROVIDER: 'builtin',
          },
        },
      }),
    ],
    test: {
      include: ['test/**/*.test.ts'],
      setupFiles: ['./test/setup.ts'],
    },
  };
});
