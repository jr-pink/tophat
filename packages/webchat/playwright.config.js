import { defineConfig, devices } from '@playwright/test';

// One worker, one server process per spec file (tests-e2e/fixtures.js). Build first: `npm run e2e:build`.
const KEY = process.env.WEBCHAT_ARTIFACT_KEY ||= String(process.pid);

export default defineConfig({
  testDir: './tests-e2e',
  testMatch: /.*\.spec\.js/u,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  globalTimeout: Number(process.env.WEBCHAT_GLOBAL_TIMEOUT_MS || 20 * 60_000),
  outputDir: `test-results-${KEY}`,
  reporter: [['list'], ['html', { open: 'never', outputFolder: `playwright-report-${KEY}` }]],
  use: { trace: 'retain-on-failure', video: 'retain-on-failure' },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } } }]
});
