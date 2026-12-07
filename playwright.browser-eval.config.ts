import os from 'node:os'
import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import { MOCK_SERVER_ENV, newRunId, resolvePlan } from './browser-eval/plan'

/**
 * Playwright configuration of the browser evaluation runner (see
 * browser-eval/README.md). Separate from playwright.config.ts on purpose:
 *
 * - `npm run test:e2e`, `npx playwright test`, `npm test`, the build and CI
 *   use the other configuration or none. They never load this file, and its
 *   one spec (`*.browser-eval.ts`) does not match their patterns.
 * - This configuration is used only through `npm run eval:browser`.
 *
 * WHAT IT STARTS. Decided by browser-eval/plan.ts from the command's options,
 * before anything runs:
 *
 * - A mock run (the default): Playwright starts its own dev server on its own
 *   port with `ANALYSIS_MODE=mock` and an empty `OPENAI_API_KEY` in the
 *   server's process environment (`.env.local` cannot override a variable
 *   that is already set), and never reuses a running server. The browser
 *   opens that server and nothing else. With an empty key the model client
 *   refuses before any network call, whatever the mode.
 * - A refused plan, or a preflight: no server and no browser.
 * - A live run: no server. The browser opens the target named in the owner's
 *   authorization file. Reached only with `--mode live`, the exact opt-in
 *   phrase and an authorization that matches the manifest and the images.
 *
 * Cases run one at a time, in manifest order, with no retry. Traces, videos,
 * automatic screenshots and the HTML reporter are off: the only files a run
 * writes are its own records and reports, inside its run directory.
 */

// One run id for the main process and the worker: the worker inherits the environment.
process.env.BROWSER_EVAL_RUN_ID ||= newRunId()

const plan = resolvePlan(process.env, { repoRoot: __dirname })
const startsMockServer = plan.ok && plan.mode === 'mock' && !plan.preflight

export default defineConfig({
  testDir: './browser-eval',
  testMatch: '**/*.browser-eval.ts',
  // Playwright's own bookkeeping. Inside the run directory, so nothing about a run is left anywhere else.
  outputDir: plan.ok && !plan.preflight ? path.join(plan.runDir, '.playwright') : path.join(os.tmpdir(), 'verdict-browser-eval-preflight'),
  globalSetup: './browser-eval/support/global-setup.ts',
  globalTeardown: './browser-eval/support/global-teardown.ts',

  fullyParallel: false,
  workers: 1,
  retries: 0,
  // A live batch ends at its first failed test: Playwright schedules nothing after it. This is one of several
  // independent stops (browser-eval/batch.ts); a mock demonstration goes on, so its report shows every case.
  maxFailures: plan.ok && plan.mode === 'live' ? 1 : 0,
  forbidOnly: true,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],

  use: {
    // A refused plan opens nothing; the address below is never requested.
    baseURL: plan.ok ? plan.baseURL : 'http://localhost:9',
    ...devices['Desktop Chrome'],
    serviceWorkers: 'block',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },

  webServer: startsMockServer
    ? {
        // The project's own script; only the port is overridden (the last --port wins).
        command: `npm run dev:no-reload -- --port ${plan.port}`,
        url: plan.baseURL,
        reuseExistingServer: false,
        timeout: 180_000,
        stdout: process.env.BROWSER_EVAL_SERVER_LOGS ? 'pipe' : 'ignore',
        stderr: 'pipe',
        env: { ...MOCK_SERVER_ENV },
      }
    : undefined,
})
