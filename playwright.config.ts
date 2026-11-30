import { defineConfig, devices } from '@playwright/test'

/**
 * Playwright end-to-end tests (browser automation). See e2e/README.md.
 *
 * Jest (`npm test`) stays the unit and integration test framework. Playwright
 * is an additional layer: it drives a real Chromium against a local dev server
 * and checks complete user journeys.
 *
 * SPENDING SAFEGUARDS. Nothing here can reach a paid model API unless several
 * independent checks all fail at once:
 *
 * 1. Playwright always starts its own dev server (`reuseExistingServer: false`)
 *    on its own port. It never attaches to a server you started yourself, which
 *    may be running with real credentials. If the port is taken, the run stops.
 * 2. That server is started with `ANALYSIS_MODE=mock` and an empty
 *    `OPENAI_API_KEY` in its process environment. Next.js does not let a
 *    `.env*` file override a variable that is already set, so the values in
 *    `.env.local` are not used. No file is read or changed by this config.
 *    With an empty key the OpenAI service refuses before any network call
 *    (lib/services/openai/openAIAnalysisService.ts), whatever the mode.
 * 3. In the browser, every request to `/api/**` is intercepted and answered
 *    from a fixture. A request with no fixture is aborted and fails the test
 *    (e2e/support/network.ts). Requests to any other host are blocked too.
 */

/** Not 3000: a dev server you are running yourself keeps working and is never used by the tests. */
export const E2E_PORT = 3100
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`

/** The environment of the dev server that Playwright starts. Exported so a test can assert it. */
export const E2E_SERVER_ENV = {
  ANALYSIS_MODE: 'mock',
  OPENAI_API_KEY: '',
  NEXT_TELEMETRY_DISABLED: '1',
} as const

const isCI = Boolean(process.env.CI)

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  outputDir: './test-results',
  globalSetup: './e2e/support/global-setup.ts',

  fullyParallel: true,
  forbidOnly: isCI,
  // Retries only in CI: a local failure should be seen, not retried away.
  retries: isCI ? 2 : 0,
  workers: isCI ? 2 : undefined,

  // One journey uploads up to four photos and walks six form steps against a dev server.
  timeout: 60_000,
  expect: { timeout: 10_000 },

  reporter: isCI
    ? [['github'], ['list'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],

  use: {
    baseURL: E2E_BASE_URL,
    // Each test gets a new browser context: no cookies, storage or routes are shared.
    // The app registers no service worker. Blocking them means none could ever make
    // a request outside the network policy in e2e/support/network.ts.
    serviceWorkers: 'block',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
    // The dev server compiles a route the first time it is opened.
    navigationTimeout: 60_000,
  },

  projects: [
    {
      name: 'chromium',
      testIgnore: '**/mobile.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // Chromium emulating a phone: touch input, a mobile user agent and a 375 x 812 viewport.
      // This is emulation, not a physical device (see "Known limitations" in e2e/README.md).
      name: 'mobile-chromium',
      testMatch: '**/mobile.spec.ts',
      use: { ...devices['Pixel 5'], viewport: { width: 375, height: 812 } },
    },
  ],

  webServer: {
    // The project's own script; only the port is overridden (the last --port wins).
    command: `npm run dev:no-reload -- --port ${E2E_PORT}`,
    url: E2E_BASE_URL,
    reuseExistingServer: false,
    timeout: 180_000,
    // Set E2E_SERVER_LOGS=1 to see the dev server's output, including the API's request log.
    stdout: process.env.E2E_SERVER_LOGS ? 'pipe' : 'ignore',
    stderr: 'pipe',
    env: { ...E2E_SERVER_ENV },
  },
})
