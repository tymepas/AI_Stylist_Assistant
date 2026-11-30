import type { FullConfig } from '@playwright/test'

/**
 * Runs once before the tests, after Playwright has started its dev server.
 *
 * 1. Refuses to run next to this project's own dev server.
 *
 *    Playwright's server and a `next dev` you started yourself both write to
 *    the same `.next` folder. Each rewrites the build files the other is
 *    reading, and pages that exist start answering 404. With a second dev
 *    server running, two of two full runs failed that way; without one, none
 *    did. A clear stop is better than tests that fail at random.
 *
 *    The check asks the default dev port for its home page and looks for this
 *    app's title. One GET for a page; no API route is called. It is a check of
 *    the usual case, not a proof: a dev server on a different port is not seen.
 *    Set E2E_ALLOW_OTHER_DEV_SERVER=1 to skip it, for example when the server
 *    on that port belongs to a separate copy of the project.
 *
 * 2. Opens each page once.
 *
 *    `next dev` compiles a route the first time it is requested, which can
 *    take tens of seconds on a cold start. Doing it here keeps that one-off
 *    cost out of the first test that happens to open the page.
 *
 *    It also absorbs a start-up race in the dev server: right after a route is
 *    first compiled, Next.js rewrites its manifest files, and a request that
 *    arrives in that moment can get HTTP 500 ("Unexpected end of JSON input").
 *    A page is therefore requested again, a bounded number of times, until it
 *    answers 200. A page that keeps failing still fails the run.
 *
 *    Only GET requests are sent. `/api/root` is the API's fixed "Hello World"
 *    answer; it is requested so the API route is compiled too. It reads no
 *    input and never reaches the analysis code.
 */
const ROUTES = ['/', '/dashboard', '/dashboard/analysis', '/dashboard/profile', '/dashboard/history', '/dashboard/settings', '/api/root']
const ATTEMPTS = 6
const RETRY_DELAY_MS = 1_000

/** Where `npm run dev` and `npm run dev:no-reload` serve the app. */
const DEFAULT_DEV_SERVER = 'http://localhost:3000/'
const APP_TITLE = 'Verdict — Know Before You Buy'

async function refuseToRunNextToTheProjectsDevServer(e2eBaseURL: string): Promise<void> {
  if (process.env.E2E_ALLOW_OTHER_DEV_SERVER) return
  if (new URL(DEFAULT_DEV_SERVER).origin === new URL(e2eBaseURL).origin) return

  let html: string
  try {
    const response = await fetch(DEFAULT_DEV_SERVER, { signal: AbortSignal.timeout(30_000) })
    html = await response.text()
  } catch {
    // Nothing is listening there, or it did not answer: nothing to protect against.
    return
  }
  if (!html.includes(APP_TITLE)) return

  throw new Error(
    [
      `A Verdict dev server is already running at ${DEFAULT_DEV_SERVER}`,
      'Stop it, then run the end-to-end tests again.',
      'The tests start their own dev server, and two dev servers in one project folder share the .next folder:',
      'each overwrites build files the other is using, and pages start answering 404.',
      'If that server belongs to a separate copy of the project, set E2E_ALLOW_OTHER_DEV_SERVER=1.',
    ].join('\n')
  )
}

async function warm(url: URL): Promise<void> {
  let lastStatus = 0
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
    // Read the body so the server finishes rendering before the next request.
    await response.text()
    if (response.ok) return
    lastStatus = response.status
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS))
  }
  throw new Error(`Warm-up request for ${url.pathname} still returned HTTP ${lastStatus} after ${ATTEMPTS} attempts`)
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL
  if (!baseURL) throw new Error('playwright.config.ts must set use.baseURL')

  await refuseToRunNextToTheProjectsDevServer(baseURL)

  // Twice: the first pass compiles every route, the second confirms each one answers once the compiler is idle.
  for (let pass = 0; pass < 2; pass += 1) {
    for (const route of ROUTES) await warm(new URL(route, baseURL))
  }
}
