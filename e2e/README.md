# End-to-end tests (Playwright)

Browser tests for Verdict. They drive a real Chromium against a local dev server and walk complete user journeys: choosing photos, filling in the analysis form, reading the verdict report.

They are an additional layer. Jest (`npm test`) remains the unit and integration test framework and is not changed by anything here.

**What these tests show, and what they do not.** They show that the application works in a browser: that the pages render, the controls respond, the right request is sent, and every kind of response is displayed correctly. They say nothing about the quality of the AI's analysis. No model is called, so no rating, explanation or observation in these tests came from one. Model quality is measured separately (see `evaluation/` and `benchmark/`).

## Setup

```bash
npm ci
npx playwright install chromium
```

The first command installs `@playwright/test` with the other dev dependencies. The second downloads the Chromium build Playwright drives (once per machine, stored outside the repository). On Linux, add `--with-deps` to also install the system libraries Chromium needs.

No `.env` file, API key or other credential is needed, and none is used.

## Running

| Command | What it does |
| --- | --- |
| `npm run test:e2e` | Runs every test, headless. |
| `npm run test:e2e:ui` | Opens Playwright's UI mode: pick tests, watch them run, step through each action with a snapshot of the page. |
| `npm run test:e2e:report` | Opens the HTML report of the last run. |

Playwright starts the dev server itself and stops it afterwards. You do not start anything first.

Useful variations:

```bash
npx playwright test upload                      # one file
npx playwright test -g "consistency flags"      # tests whose title matches
npx playwright test --project=mobile-chromium   # the phone tests only
npx playwright test --headed                    # watch the browser
npx playwright test --debug                     # step through with the inspector
```

Set `E2E_SERVER_LOGS=1` to see the dev server's output during a run, including the API's request log.

### Stop your own dev server first

The tests start their own dev server on **port 3100**. It uses the project's `.next` folder, and so does a `next dev` you started yourself. Do not run both at once.

This was measured, not assumed. With a second dev server running in the same folder and being used, two of two full runs failed: the test server answered `/dashboard/analysis`, a page that exists, with HTTP 404 four and five times, and the other server answered one of its own pages with 404 in each run. Each compiler overwrites build files the other is reading. Without a second server, no run showed this.

So before the tests start, a check asks `http://localhost:3000/` for its home page. If it is this app, the run stops with an explanation and no test runs. The limits of that check:

- It looks only at port 3000, where `npm run dev` and `npm run dev:no-reload` serve. A dev server you moved to another port is not noticed.
- It only tells you to stop the server. It never uses it and never sends it an API request.
- If the server on port 3000 is a separate copy of the project (its own folder, its own `.next`), set `E2E_ALLOW_OTHER_DEV_SERVER=1` to skip the check.

For the same reason, do not run `npm run build` while the tests are running: the build writes to the same folder. (That combination was not tested.) Running them one after the other, in either order, was tested and works.

If port 3100 itself is taken, Playwright stops with "http://localhost:3100 is already used" and runs nothing. It never attaches to a server it did not start.

## How it is put together

```
playwright.config.ts          configuration, the dev server, the two projects
e2e/
  *.spec.ts                   the tests
  support/
    test.ts                   the `test` every spec imports: network policy + console error check
    network.ts                the network policy and API mocks
    journey.ts                the analysis journey as helper functions
    scenarios.ts              loads the response fixtures
    files.ts                  the files tests upload
    global-setup.ts           opens each page once before the tests start
  fixtures/
    images/                   small test images
    analysis-responses/       API responses, one JSON file per scenario
```

| Spec | Covers |
| --- | --- |
| `smoke.spec.ts` | The app opens; the landing page, dashboard and analysis page render; navigation works. |
| `upload.spec.ts` | Choosing, previewing, refusing, replacing, removing and reordering photos; the photo count limits. |
| `analysis-flow.spec.ts` | The journey to a verdict: loading state, what the request contains, the review step, starting again. |
| `report.spec.ts` | The verdict report for each kind of result, with sections available and unavailable, and older result formats. |
| `shopping-advisor.spec.ts` | Suggestions, retailer links, and the states where there are none. |
| `failure-states.spec.ts` | Missing input, API errors, a dropped connection, being offline, malformed responses, and occasion search and keyboard selection. |
| `layout.spec.ts` | Navigation order, no sideways scrolling and no grid wider than its container from 320 to 2560 px, and report and Shopping Advisor layout. |
| `saved-summaries.spec.ts` | Opt-in saved summaries: saving from a report, automatic saving, History, deleting one or all. |
| `verdict-integrity.spec.ts` | Backlog E: a verified result is shown and saved; a result whose verdict contradicts its ratings, or whose scoring version is unsupported, is refused with no report, no Save Summary and History bytes unchanged, with one request and no retry; recovery by a new analysis; the no-score result; both refusals at 375 and 1280 px. |
| `report-layout.spec.ts` | Bounding-box checks: each of the four verdicts never runs into the calculated score (with and without occasion context, long next steps, the no-score state), the score's "of 5" stays on the score's line at 320 to 390 px, and rating-card parts stay apart and inside their card. Each band comes from `support/bandScenarios.ts`, whose band and score are what `computeVerdict` gives for its ratings; no test sets a band or score by hand. |
| `homepage.spec.ts` | The bounded hero from 320 px to ultrawide, with the example verdict inside its card. The hero is painted with JavaScript disabled, using its real opacity, because Playwright counts opacity 0 as visible. The hero photograph is the local file, unfiltered, in a frame sized by its aspect ratio. The example walk-through is labelled as an example, has keyboard tabs and Pause, and does not advance on its own with reduced motion. |
| `mobile.spec.ts` | The same journey and report at 375 x 812 with touch input. |
| `network-policy.spec.ts` | The safety net itself: unmocked API calls, other hosts and WebSockets are blocked, and a test that causes one fails. |
| `photo-evidence.spec.ts` | R1: the "Photo evidence" note states what the application measured and what the model reported, apart from the verdict; a dark photo qualifies a positive next step and changes no rating, score or band; one dark view is named without qualifying the next step, while a dark outfit item is named in the next step; results without photo checks, and malformed ones, render as before. Desktop and phone. |
| `summary-warnings.spec.ts` | Stage 3B-2: the next step and the considerations state a different-garment conflict or limited evidence under a positive verdict, agree with a capped Not Recommended, name the rating behind a Consider Alternatives, and add nothing to a clean result; on a desktop and a phone viewport. |
| `fixture-contract.spec.ts` | No browser: every response fixture is what the real server code would build. |
| `api-mock-mode.spec.ts` | No browser: the real `/api/analyze` route, in the app's mock mode. |

There are two Playwright projects, both Chromium. `chromium` runs everything except `mobile.spec.ts` in a desktop window. `mobile-chromium` runs `mobile.spec.ts` only, emulating a phone.

Every test gets a new browser context, so no cookies, storage, routes or uploaded files carry over from one test to the next. Tests run in parallel and in any order.

## How API mocking works

The browser never talks to the real API. `support/network.ts` installs one rule on every browser context before any page exists:

- Requests to the app's own pages, scripts and styles go through.
- A request to `/api/**` is answered by a mock, if the test registered one. If not, the request is **aborted and the test fails** with the list of blocked requests.
- A request to any other host is aborted and fails the test. That includes another port on `localhost`. The one exception is the two decorative Unsplash photos on the landing page, which are answered with a local one-pixel image so that no test depends on the internet. Only image requests to that host get the placeholder.
- A WebSocket to any other host is closed and fails the test. The dev server's own hot-reload socket is left alone.
- Service workers are blocked in the configuration, so none could make a request around these rules. The app registers none.

`network-policy.spec.ts` tests these rules directly. It also contains four tests marked `test.fail()`: each does something forbidden (an unmocked API call, a request to the model provider's host, a console error, an uncaught page error) and is correct only if the suite fails it. If one of those ever passes outright, a safety check has stopped working, and Playwright reports that as a failure.

A test registers a mock and can inspect what the browser sent to it:

```ts
import { expect, test } from './support/test'
import { decisionReport, runAnalysis } from './support/journey'
import { completeScenario } from './support/scenarios'

test('shows the verdict', async ({ page, api }) => {
  // Fills in the form from the scenario, answers POST /api/analyze with its response, presses Analyze.
  const analyze = await runAnalysis(page, api, completeScenario('single-garment-full'))

  await expect(decisionReport(page).getByRole('heading', { level: 2, name: 'Highly Recommended' })).toBeVisible()
  expect(analyze.callCount).toBe(1)
  expect(analyze.uploads[0].fields.occasion).toBe('Corporate Interview')
})
```

`api.mock('POST', '/api/analyze', reply, { hold: true })` keeps the response back until `release()` is called. That is how the loading state is tested without a sleep.

Always import `test` and `expect` from `./support/test`, not from `@playwright/test`. That import is what applies the network policy and the console error check.

**Console errors.** Any browser console error or uncaught page error fails the test that caused it, in every spec. A test that provokes one on purpose (an HTTP 500 makes Chromium log a failed request) declares it with `consoleErrors.expect(/pattern/)`.

## How the tests are kept from making paid API calls

A paid model call would need all of the following to fail at the same time. Each is a specific check, not a general promise.

1. **The browser cannot reach the API route.** Every `/api/**` request is intercepted as described above. A missing mock aborts the request and fails the test.
2. **Playwright never uses a server it did not start.** `reuseExistingServer` is `false` and the port is 3100. A dev server you started yourself, possibly with real credentials in `.env.local`, is never used. If port 3100 is taken, the run stops with an error.
3. **The server Playwright starts is in mock mode with no key.** Its process environment has `ANALYSIS_MODE=mock` and `OPENAI_API_KEY=` (empty). Next.js does not let a `.env*` file override a variable that is already set in the process environment, so the values in `.env.local` are not used. This was verified with a throwaway `.env.local` in a scratch folder, including the empty value on Windows. The config sets these two variables for the child process only: it reads no file and changes no file, and `.env.local` is never opened by the tests.
4. **With an empty key the model client refuses before any network call**, whatever the mode (`lib/services/openai/openAIAnalysisService.ts`).

One spec, `api-mock-mode.spec.ts`, deliberately sends requests to the real route. It first asserts points 2 and 3 from the loaded configuration and fails without sending anything if they do not hold. In mock mode the route returns a canned result and never builds a model request.

What was checked, and how:

| Claim | Check |
| --- | --- |
| A taken port is never reused | With a stand-in server on port 3100, Playwright exited with an error and ran 0 tests. The stand-in received one request, Playwright's `GET /` probe. |
| The server runs in mock mode with no key | Next.js's own env loader, run in this project folder inside a process with the test server's environment, reported mock mode and an empty key (only true/false was printed, never a value). |
| The browser cannot reach the API or other hosts | `network-policy.spec.ts`, on every run. |
| Only the API spec reaches the route | With `E2E_SERVER_LOGS=1`, the server's request log for a full run shows four `POST /api/analyze`: three refused with 400 and one answered with `"analysis_mode":"mock"`. |
| The server is stopped afterwards | After runs, nothing listens on port 3100 and no `next dev` process of this project is left. |

What is not covered by these checks: someone editing `playwright.config.ts` to remove them, or running the dev server in OpenAI mode by hand. CI provides no credentials at all, so there is nothing to spend there.

The spend guard, rate limits, origin policy, upload validation and Zod schemas are untouched. No production code was changed for these tests.

## Fixture conventions

### Response fixtures: `fixtures/analysis-responses/*.json`

One file per scenario. A scenario is the request and its response together:

```json
{
  "description": "What this scenario is for, in a sentence or two.",
  "format": "analysis-output/4",
  "request": { "occasion": "Office Work", "garmentMode": "single", "garmentCount": 1, "styleDna": false, "stylePreferences": { "preferredStyles": [], "favoriteColors": [], "occasionPreferences": [] } },
  "status": 200,
  "body": { "status": "complete", "...": "exactly what POST /api/analyze returns" }
}
```

The journey helpers fill in the form from `request` (the occasion, how many garment photos and in which mode, which preferences, whether Style DNA is stored), so the response always belongs to what was submitted.

| Fixture | What it is |
| --- | --- |
| `single-garment-full` | Every block available, with one photo limit (lighting); Shopping Advisor with three suggestions. |
| `single-garment-clean` | The same garment with nothing limiting the photo or the evidence: the summary has nothing to warn about. |
| `single-garment-limited-flagged` | Two ratings not evaluated, low confidence, photo limits, partial evidence, four consistency flags; Shopping Advisor asks for Style DNA. |
| `single-garment-evidence-warnings` | Synthetic: a blurred photo with Excellent occasion fit and formality, and formality evidence citing the personal photo (Stage 3B-4a warnings). |
| `garment-views-differences` | Two views of one garment that do not fully agree; whether they show one garment is unclear. |
| `garment-views-different-items` | Two different garments submitted as views of one garment, with a positive verdict. |
| `outfit-items-contributions` | Three outfit items; two say how they affect the ratings, one does not. |
| `outfit-items-optional-blocks-unavailable` | Observations, evidence, outfit notes and Shopping Advisor all unavailable; ratings and verdict complete. |
| `legacy-analysis-output-3`, `legacy-analysis-output-1` | Older result formats the report still has to render. |
| `unable-to-analyze` | HTTP 200 with status `unable_to_analyze`. |
| `error-*` | HTTP 4xx and 5xx bodies, copied from the route and the spend guard. Each `description` names its source. |

**A fixture must be what the real API would send.** `fixture-contract.spec.ts` enforces this for every successful response: it takes the fixture apart into the blocks a model returns, runs them through the application's own validation and assembly functions (the ones `app/api/[[...path]]/route.js` calls), and requires the result to equal the fixture. A fixture therefore cannot contain a value the Zod schemas refuse, a verdict the formula would not compute, or a consistency flag the checks would not raise.

When you add or edit a fixture, run `npx playwright test fixture-contract`. If it fails, the diff shows what the server would have produced; change the fixture to match. **Never change a schema or a validation rule to make a fixture pass.**

Two error bodies (`error-missing-image`, `error-invalid-occasion`) are also checked against the running route by `api-mock-mode.spec.ts`. The other error bodies come from code paths that only run in OpenAI mode, so they are copies and are not checked automatically.

### Images: `fixtures/images/`

Four small drawings (a figure outline, a jacket, a shirt, trousers) in JPEG, PNG and WEBP, each 640 x 800 and under 10 KB. They are generated by `generate-images.cjs` in that folder. None is a photograph, none shows a real person, and nothing is downloaded. Their content does not matter: no model looks at them.

Invalid files (a GIF, a HEIC header, a damaged JPEG, an empty file, a 26 MB file) are built in memory in `support/files.ts`, so nothing large or misleading is committed.

Do not add real photographs of people to this folder.

### Writing tests

- Find elements the way a user would: `getByRole`, `getByLabel`, `getByText`. `getByTestId` is used in one test, where nothing else identifies the element.
- Do not sleep. Wait for something visible, or hold a response with `{ hold: true }`.
- Keep tests independent. Each starts from a fresh page.
- Do not repeat Jest's unit tests here. Test what only a browser can show.

## CI

`.github/workflows/ci.yml` has a separate job, **End-to-end tests (Playwright, Chromium)**, next to the existing Node 22 and Node 24 job, which is unchanged. It runs on every pull request and every push to `main`, on Node 22:

1. checks out the repository and installs dependencies with `npm ci`;
2. installs headless Chromium and its system libraries;
3. runs `npm run test:e2e`;
4. uploads the HTML report as the `playwright-report` artifact (on every run that reached the tests), and on failure the `test-results` folder with traces and screenshots.

In CI a failed test is retried up to twice, a trace is recorded on the first retry, and two workers are used. Locally there are no retries.

The job receives no secrets. It is a new check: it does not become required for merging unless it is added to the branch protection rules.

## Known limitations

- **Mobile emulation is not a physical device.** The `mobile-chromium` project is desktop Chromium with a small viewport, touch events and a mobile user agent. It shows that the layout fits and that controls respond to touch. It does not open a camera: "Take photo" is tested by handing the capture input a file. Real camera capture, the operating system's photo picker, HEIC photos converted by iOS, photo orientation from a real sensor, memory limits on large photos, and Safari on iOS are not tested here and need a real device.
- **Chromium only.** Firefox and WebKit are not run.
- **A dev server, not a production build.** The tests run against `next dev`, as the project's `dev:no-reload` script starts it. Behaviour that differs in production (minified bundles, the standalone output, the hosting platform's 4.5 MB request limit and its own error pages) is not exercised. The platform's HTTP 413 is simulated.
- **Dev server start-up.** Right after `next dev` first compiles a route it can answer one request with HTTP 500 ("Unexpected end of JSON input") while it rewrites its manifest files. `global-setup.ts` opens every page before the tests and retries a bounded number of times, which absorbs this. With one dev server it has only been seen at start-up.
- **Resolved: a malformed "complete" response.** The analysis page used to check only the `status` of a response, so a body that said `complete` without its ratings made the report throw. The page now validates the whole result before showing it (`lib/services/analysisResponseValidation.ts`): a malformed core is reported as an unexpected response with every input kept and nothing retried, and a malformed optional block is shown as unavailable. `failure-states.spec.ts` covers both; no test accepts an application error in the console any more.
- **No real model, no real retailers.** See the top of this file. Retailer links are checked as links and never followed.
- **OpenAI-mode error bodies are copies.** See "Fixture conventions".
- **Not covered yet:** drag and drop of a photo, the 70-second client timeout, cancelling a photo while it is being prepared, the Style DNA generation flow on the profile page (`/api/generate-profile`), keyboard-only operation beyond the navigation and the occasion picker, and automated accessibility checks.
