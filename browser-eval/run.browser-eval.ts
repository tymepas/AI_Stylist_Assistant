import path from 'node:path'
import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type Route } from '@playwright/test'
import { GARMENT_MODE_LABELS } from '@/lib/constants/garmentModes'
import { STORAGE_KEY as STYLE_DNA_STORAGE_KEY } from '@/lib/services/aiStyleProfileService'
import { DIMENSION_DISPLAY, summarizeEvidence } from '@/lib/services/evidenceSummary'
import { AUTO_SAVE_KEY, SAVED_SUMMARIES_KEY } from '@/lib/services/savedSummaryService'
import { ANALYSIS_MODE_HEADER } from '@/lib/services/analysisProvenance'
import { SCORING_VERSION_HEADER } from '@/lib/services/scoringVersion'
import { STORAGE_KEY as STYLE_PROFILE_STORAGE_KEY, toStyleProfile } from '@/lib/services/styleProfileService'
import { UPLOAD_TIMEOUT_MS } from '@/lib/services/uploadRequest'
import {
  ANALYZE_ENDPOINT,
  GARMENT_STEP_HEADING,
  PERSONAL_PHOTO_LABEL,
  STEP_HEADING,
  addPhoto,
  analyzeButton,
  chooseGarmentMode,
  chooseOccasion,
  chooseStylePreferences,
  continueTo,
  decisionReport,
  errorState,
  garmentSlotLabel,
  openAnalysis,
} from '../e2e/support/journey'
import { parseMultipart } from '../e2e/support/network'
import { ConsoleErrors } from '../e2e/support/test'
import { blockAvailability, compareExpectation, evaluateExchange, overallStatus, type CapturedExchange, type Check, type ExchangeEvaluation } from './checks'
import { AUTHORIZATION_STEP, executeCase, stopReason, type BatchFiles, type BatchState } from './batch'
import { loadVerifiedImages, type ResolvedCase } from './manifest'
import { describePlan, liveAuthorizationProblem, MOCK_SERVER_ENV, resolvePlan, type ReadyPlan } from './plan'
import { CASE_RECORD_FORMAT, UNAVAILABLE, type CaseRecord } from './report'
import { readCaseRecords, readRun, readStop, REPO_ROOT, screenshotFile, writeCaseRecord, writeStop } from './support/runFiles'

/**
 * The browser evaluation runner. Started only by `npm run eval:browser`
 * (scripts/evaluation/browser-eval.cjs) with its own Playwright config; the
 * end-to-end tests, Jest and CI never load this file.
 *
 * For every case of the manifest, in order and one at a time, it walks the
 * analysis form in a new browser context exactly as a user would, presses
 * Analyze once, records what the API answered and what the page showed, and
 * writes a record. It never calls the API itself, never repeats a submission,
 * and stops the batch when a response is not what the run expects.
 *
 * Nothing from a response is printed: the console shows case ids, fixed codes
 * and counts.
 */

const plan = resolvePlan(process.env, { repoRoot: REPO_ROOT })

/** The page stops waiting at UPLOAD_TIMEOUT_MS; a little longer here so its own timeout is what is observed. */
const RESPONSE_TIMEOUT_MS = UPLOAD_TIMEOUT_MS + 20_000
const RENDER_TIMEOUT_MS = 30_000
const CASE_TIMEOUT_MS = 300_000
/** Chromium logs a console error for a request the runner itself blocked. That is the runner, not the application. */
const RUNNER_BLOCKED = /ERR_BLOCKED_BY_CLIENT/
/** Marks the page furniture that is hidden while the result area is captured. */
const HIDDEN_FOR_CAPTURE = 'data-browser-eval-hidden'

/** The files of this run, and what this process knows about a stop. See batch.ts for how the two are used. */
const FILES: BatchFiles = {
  readRun: () => (plan.ok ? readRun(plan.runDir) : null),
  readCaseRecords: () => (plan.ok ? readCaseRecords(plan.runDir) : []),
  readStop: () => (plan.ok ? readStop(plan.runDir) : null),
  writeCaseRecord: (record) => {
    if (plan.ok) writeCaseRecord(plan.runDir, record)
  },
  writeStop: (stop) => {
    if (plan.ok) writeStop(plan.runDir, stop)
  },
}
const STATE: BatchState = { stopped: null }

test('plan: manifest, images and authorization', () => {
  for (const line of describePlan(plan)) console.log(line)
  expect(plan.ok, 'The run was refused. The reasons are listed above, after "status: REFUSED".').toBe(true)
})

if (plan.ok && !plan.preflight) {
  for (const resolved of plan.assets.cases) {
    test(`${String(resolved.case.order).padStart(2, '0')} ${resolved.case.id}`, async ({ browser }) => {
      test.setTimeout(CASE_TIMEOUT_MS + plan.paceSeconds * 1000)
      // A mock run opens only a server this command started itself, in the application's mock mode with no API key.
      // Checked from the loaded configuration before any browser is opened; otherwise the case does not run.
      if (plan.mode === 'mock') {
        const server = test.info().config.webServer
        const ownMockServer =
          server !== null &&
          server.reuseExistingServer === false &&
          server.env?.ANALYSIS_MODE === MOCK_SERVER_ENV.ANALYSIS_MODE &&
          server.env?.OPENAI_API_KEY === MOCK_SERVER_ENV.OPENAI_API_KEY &&
          server.url === plan.baseURL &&
          new URL(plan.baseURL).hostname === 'localhost'
        if (!ownMockServer) throw new Error('A mock run was refused: the runner did not start its own mock-mode server with an empty API key.')
      }
      // Whether this case may start is decided from what earlier cases left on disk (batch.ts). A live case starts
      // only when every earlier case has a clean record; a stop file, a failed or missing record, or a stop noted in
      // this process all refuse it. A refused case opens no browser, sends nothing and leaves no record.
      const execution = await executeCase({
        mode: plan.mode,
        plannedIds: plan.manifest.cases.map((entry) => entry.id),
        caseId: resolved.case.id,
        files: FILES,
        state: STATE,
        run: async () => {
          if (plan.paceSeconds > 0 && resolved.case.order > 1) await new Promise((resolve) => setTimeout(resolve, plan.paceSeconds * 1000))
          return runCase(browser, plan, resolved)
        },
      })
      test.skip(execution.outcome === 'skipped', execution.outcome === 'skipped' ? execution.reason : '')
      // The case ran but could not be recorded. The batch is stopped: the next case finds no record of this one.
      if (execution.outcome !== 'recorded') throw new Error(`${resolved.case.id}: the case could not be recorded (${execution.outcome === 'not_recorded' ? execution.reason : 'unknown'}). The batch was stopped.`)
      const record = execution.record

      const failedTechnical = record.checks.filter((check) => check.category === 'technical' && check.status === 'fail').map((check) => check.id)
      const failedIntegrity = record.checks.filter((check) => check.category === 'integrity' && check.status === 'fail').map((check) => check.id)
      console.log(
        `${record.case_id}: ${record.execution.status}` +
          ` | analysis mode ${record.provenance.actual}` +
          ` | requests ${record.execution.request_count}` +
          ` | objective checks ${record.objective_status}` +
          (failedIntegrity.length > 0 ? ` | integrity findings: ${failedIntegrity.join(', ')}` : '') +
          (record.screenshot.file ? '' : ' | no screenshot')
      )

      // Fixed text only: an assertion message from the page could quote a result.
      if (record.execution.status === 'failed') throw new Error(`${record.case_id}: technical failure at step "${record.execution.failed_step ?? 'unknown'}". See the report.`)
      if (record.stop) throw new Error(`${record.case_id}: the batch was stopped (${record.stop}). See the report.`)
      if (failedTechnical.length > 0) throw new Error(`${record.case_id}: technical checks failed (${failedTechnical.join(', ')}). See the report.`)
    })
  }
}

interface StorageSnapshot {
  styleDna: string | null
  savedSummaries: string | null
  autoSave: string | null
  styleProfile: string | null
}

async function readStorage(page: Page): Promise<StorageSnapshot> {
  return page.evaluate(
    ([styleDna, savedSummaries, autoSave, styleProfile]) => ({
      styleDna: window.localStorage.getItem(styleDna),
      savedSummaries: window.localStorage.getItem(savedSummaries),
      autoSave: window.localStorage.getItem(autoSave),
      styleProfile: window.localStorage.getItem(styleProfile),
    }),
    [STYLE_DNA_STORAGE_KEY, SAVED_SUMMARIES_KEY, AUTO_SAVE_KEY, STYLE_PROFILE_STORAGE_KEY]
  )
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value) => b.includes(value))
}

/** A pattern that matches an element whose whole text is `text`. */
function exactText(text: string): RegExp {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
}

/**
 * Null when the element is safe to capture, otherwise the reason it is not.
 *
 * The result area is text and drawn meters. An uploaded photograph can only
 * appear as an image element or as an object URL, so either one anywhere
 * inside the element stops the capture, as does any of the run's file names
 * or directories appearing in its text.
 */
async function captureProblem(area: Locator, forbiddenText: readonly string[]): Promise<string | null> {
  return area.evaluate((element, forbidden) => {
    if (element.querySelector('img, picture, video, canvas, object, embed, iframe')) return 'the result area contains an image or an embedded element'
    for (const node of [element, ...Array.from(element.querySelectorAll('*'))]) {
      if (/url\(["']?blob:/i.test(window.getComputedStyle(node).backgroundImage)) return 'the result area shows an uploaded image as a background'
    }
    const text = (element as HTMLElement).innerText.toLowerCase()
    return forbidden.some((item) => item !== '' && text.includes(item.toLowerCase())) ? 'the result area contains a file name or a path' : null
  }, forbiddenText)
}

/** The rating shown on each rating card, by the card's heading. Read from the page, never from the response. */
async function displayedRatings(report: Locator): Promise<Record<string, string>> {
  return report.evaluate((article) => {
    const shown: Record<string, string> = {}
    for (const card of Array.from(article.querySelectorAll('li'))) {
      const heading = card.querySelector('h4')?.textContent?.trim()
      const label = Array.from(card.querySelectorAll('p')).find((paragraph) => paragraph.textContent?.trim() === 'Rating')
      const rating = label?.nextElementSibling?.querySelector('span')?.textContent?.trim()
      if (heading && rating) shown[heading] = rating
    }
    return shown
  })
}

async function runCase(browser: Browser, ready: ReadyPlan, resolved: ResolvedCase): Promise<CaseRecord> {
  const entry = resolved.case
  const startedAt = new Date()
  const appOrigin = new URL(ready.baseURL).origin
  const exchange: CapturedExchange = { analyzeRequests: 0, blockedAnalyzeRequests: 0, blockedApiRequests: [], blockedExternalRequests: 0, request: null, response: null }
  const blocked: string[] = []
  const uiChecks: Check[] = []
  const check = (id: string, ok: boolean, detail?: string) => uiChecks.push({ id, category: 'technical', status: ok ? 'pass' : 'fail', ...(ok || !detail ? {} : { detail }) })
  const consoleErrors = new ConsoleErrors()
  consoleErrors.expect(RUNNER_BLOCKED)

  let step = 'open_browser'
  let failure: string | null = null
  let evaluation: ExchangeEvaluation | null = null
  let responseMs: number | null = null
  let renderedMs: number | null = null
  let scoringVersionHeader: string | null = null
  let screenshot: CaseRecord['screenshot'] = { file: null, reason: 'The case did not reach a result.' }
  let context: BrowserContext | null = null

  /**
   * The network policy of a case. The first POST /api/analyze goes to the
   * application untouched. A second one is aborted before it leaves the
   * browser, so a case can never cause two analyses. Every other API endpoint
   * and every other origin is aborted: this workflow needs neither, and that
   * keeps Style DNA generation and retailer links from ever being requested.
   */
  const decide = async (route: Route): Promise<void> => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return route.continue()
    if (url.origin !== appOrigin) {
      exchange.blockedExternalRequests += 1
      blocked.push(`${request.method()} ${url.origin} (another origin)`)
      return route.abort('blockedbyclient')
    }
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      if (request.method() === 'POST' && url.pathname === ANALYZE_ENDPOINT) {
        exchange.analyzeRequests += 1
        if (exchange.analyzeRequests > 1) {
          exchange.blockedAnalyzeRequests += 1
          blocked.push('POST /api/analyze (a second submission)')
          return route.abort('blockedbyclient')
        }
        const upload = parseMultipart(request)
        exchange.request = { fields: upload.fields, files: upload.files.map((file) => ({ field: file.field, bytes: file.bytes.length })) }
        return route.continue()
      }
      exchange.blockedApiRequests.push(`${request.method()} ${url.pathname}`)
      blocked.push(`${request.method()} ${url.pathname} (not part of this workflow)`)
      return route.abort('blockedbyclient')
    }
    return route.continue()
  }

  try {
    // Each image is read into memory once and accepted only if those bytes have the hash that was checked for the
    // batch (in a live run, the hash the authorization covers). These buffers are what is uploaded below: the disk is
    // not read again, so the bytes the page receives are the bytes that were verified here.
    step = 'load_verified_images'
    const images = loadVerifiedImages(resolved)
    if (!images.ok) throw new Error('image_changed_after_check')

    step = 'open_browser'
    // A new context per case: no cookies, storage or uploaded files from another case. Nothing is recorded by the browser.
    context = await browser.newContext({ baseURL: ready.baseURL, serviceWorkers: 'block', viewport: { width: 1280, height: 900 }, locale: 'en-US' })
    context.setDefaultTimeout(20_000)
    context.setDefaultNavigationTimeout(90_000)
    await context.route('**/*', decide)
    const page = await context.newPage()
    consoleErrors.watch(page)

    step = 'open_analysis_page'
    await openAnalysis(page)
    const before = await readStorage(page)
    check('browser_state_is_fresh', before.styleDna === null && before.savedSummaries === null && before.autoSave === null && before.styleProfile === null, 'stored data was found before the case began')
    check('no_result_shown_before_submission', (await decisionReport(page).count()) === 0)

    step = 'upload_personal_photo'
    await addPhoto(page, PERSONAL_PHOTO_LABEL, images.person)
    await continueTo(page, STEP_HEADING.mode)

    step = 'choose_garment_mode'
    await chooseGarmentMode(page, entry.mode)
    await continueTo(page, GARMENT_STEP_HEADING[entry.mode])

    step = 'upload_garment_images'
    for (let index = 0; index < images.garments.length; index += 1) {
      await addPhoto(page, garmentSlotLabel(entry.mode, index), images.garments[index])
    }
    await continueTo(page, STEP_HEADING.occasion)

    step = 'choose_occasion'
    await chooseOccasion(page, entry.occasion)
    await continueTo(page, STEP_HEADING.preferences)

    step = 'choose_preferences'
    await chooseStylePreferences(page, { preferredStyles: entry.stylePreferences, favoriteColors: entry.favoriteColors, occasionPreferences: [] })
    await continueTo(page, STEP_HEADING.review)
    // Every upload showed its preview before the form moved on (addPhoto waits for it).
    check('uploads_accepted_by_the_page', true)

    step = 'confirm_inputs'
    const count = entry.garments.length
    const review = await readStorage(page)
    const storedProfile = review.styleProfile ? toStyleProfile(JSON.parse(review.styleProfile)) : null
    const inputsShown =
      (await page.getByText('Style DNA: not added (optional)', { exact: true }).count()) >= 1 &&
      (await page.getByText(`${GARMENT_MODE_LABELS[entry.mode].title} · ${count} ${count === 1 ? 'photo' : 'photos'}`, { exact: true }).count()) >= 1 &&
      (await page.getByRole('definition').filter({ hasText: exactText(entry.occasion) }).count()) >= 1
    check('review_step_shows_the_case_inputs', inputsShown, 'the review step does not show the mode, image count, occasion or Style DNA state of the case')
    check(
      'preferences_selected_as_in_the_case',
      storedProfile !== null && sameSet(storedProfile.preferredStyles, entry.stylePreferences) && sameSet(storedProfile.favoriteColors, entry.favoriteColors) && storedProfile.occasionPreferences.length === 0
    )
    check('style_dna_is_not_stored', review.styleDna === null)
    check('saved_summaries_are_off', review.savedSummaries === null && review.autoSave === null)
    // Nothing is sent unless every input is confirmed.
    if (uiChecks.some((entryCheck) => entryCheck.status === 'fail')) throw new Error('inputs_not_confirmed')

    // A live case submits only if, at this moment, the batch is still authorized exactly as it was planned: the
    // manifest, the image files and the authorization file are read again and checked against today's date.
    if (ready.mode === 'live') {
      step = AUTHORIZATION_STEP
      const problem = liveAuthorizationProblem(ready, process.env, { repoRoot: REPO_ROOT })
      if (problem) throw new Error(problem)
    }

    step = 'submit'
    const answered = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === ANALYZE_ENDPOINT, { timeout: RESPONSE_TIMEOUT_MS })
    // If the click itself fails, nothing awaits `answered`; its timeout must not surface as an unhandled rejection.
    answered.catch(() => undefined)
    const submittedAt = Date.now()
    await analyzeButton(page).click()

    step = 'await_response'
    const response = await answered
    const body: unknown = await response.json().catch(() => undefined)
    responseMs = Date.now() - submittedAt
    scoringVersionHeader = await response.headerValue(SCORING_VERSION_HEADER)
    exchange.response = {
      status: response.status(),
      analysisMode: await response.headerValue(ANALYSIS_MODE_HEADER),
      scoringVersion: scoringVersionHeader,
      requestId: await response.headerValue('X-Request-Id'),
      body,
    }
    evaluation = evaluateExchange(entry, ready.expectedProvenance, exchange)

    step = 'await_rendered_result'
    const report = decisionReport(page)
    const abstention = errorState(page, 'Unable to Analyze')
    let area: Locator | null = null
    if (evaluation.outcome === 'complete' && evaluation.result?.status === 'complete') {
      const result = evaluation.result
      await report.waitFor({ state: 'visible', timeout: RENDER_TIMEOUT_MS })
      renderedMs = Date.now() - submittedAt
      area = report

      step = 'compare_displayed_result'
      check('page_shows_the_received_verdict', (await report.getByTestId('verdict-band').innerText()).trim() === result.overall_recommendation)
      const scoreShown =
        summarizeEvidence(result.dimensions).level === 'insufficient'
          ? (await report.getByText('No score: nothing that counts towards the verdict could be evaluated.').count()) === 1
          : (await report.getByRole('img', { name: `Calculated score ${result.verdict_score.toFixed(1)} out of 5, in the ${result.overall_recommendation} band`, exact: true }).count()) === 1
      check('page_shows_the_received_score', scoreShown)
      const shown = await displayedRatings(report)
      const mismatched = DIMENSION_DISPLAY.filter((dimension) => shown[dimension.label] !== result.dimensions[dimension.key].rating).map((dimension) => dimension.key)
      check('page_shows_the_six_received_ratings', mismatched.length === 0, `differs for: ${mismatched.join(', ')}`)
      const mockNotices = await report.getByTestId('mock-result-notice').count()
      check('mock_notice_fits_the_analysis_mode', evaluation.provenance === 'mock' ? mockNotices === 1 : mockNotices === 0)
    } else if (evaluation.outcome === 'abstained' && evaluation.result?.status === 'unable_to_analyze') {
      await abstention.waitFor({ state: 'visible', timeout: RENDER_TIMEOUT_MS })
      renderedMs = Date.now() - submittedAt
      area = abstention

      step = 'compare_displayed_result'
      check('page_shows_the_abstention_and_no_verdict', (await report.count()) === 0 && (await abstention.getByText(evaluation.result.reason).count()) > 0)
    } else {
      // A refused or failed response: the page must show no report. Its own message is not captured.
      await page.getByRole('alert').first().waitFor({ state: 'visible', timeout: RENDER_TIMEOUT_MS }).catch(() => undefined)
      renderedMs = Date.now() - submittedAt
      check('page_shows_no_verdict_for_a_refused_response', (await report.count()) === 0)
      screenshot = { file: null, reason: 'No valid result was shown.' }
    }

    step = 'after_result'
    const after = await readStorage(page)
    check('nothing_was_saved_to_history', after.savedSummaries === null && after.autoSave === null)
    check('exactly_one_analysis_request_after_rendering', exchange.analyzeRequests === 1 && exchange.blockedAnalyzeRequests === 0, `${exchange.analyzeRequests} attempted`)
    // A non-200 response makes Chromium log a console error of its own; that case is already reported through its status.
    const unexpectedErrors = evaluation.outcome === 'complete' || evaluation.outcome === 'abstained' ? consoleErrors.unexpected().length : 0
    check('no_browser_errors', unexpectedErrors === 0, `${unexpectedErrors} console or page error(s)`)

    if (area) {
      step = 'capture_result_area'
      const forbidden = ready.assets.cases.flatMap((item) => [item.person, ...item.garments]).flatMap((image) => [image.relativePath, path.basename(image.relativePath), path.dirname(image.absolutePath)])
      const problem = await captureProblem(area, [...new Set(forbidden)])
      if (problem) {
        screenshot = { file: null, reason: `Not captured: ${problem}.` }
      } else {
        const file = screenshotFile(ready.runDir, entry.order, entry.id)
        // The element only: never the page, the browser window or anything outside the result area. The page's
        // sticky header and fixed sidebar would otherwise be drawn over the top of a tall result (covering the
        // mock notice), so they are hidden for the capture. The case is over; nothing is checked after this.
        await area.evaluate((element, attribute) => {
          for (const node of Array.from(document.querySelectorAll('body *'))) {
            const position = window.getComputedStyle(node).position
            if ((position === 'sticky' || position === 'fixed') && !element.contains(node) && !node.contains(element)) node.setAttribute(attribute, '')
          }
        }, HIDDEN_FOR_CAPTURE)
        await area.screenshot({ path: file.absolute, animations: 'disabled', caret: 'hide', style: `[${HIDDEN_FOR_CAPTURE}] { visibility: hidden !important; }` })
        screenshot = { file: file.relative, reason: null }
      }
    }
    step = 'done'
  } catch (error) {
    // The class of the error, or a fixed code thrown above. A message is kept only in a mock run, where the page holds canned text.
    const name = error instanceof Error ? error.name : 'Error'
    const message = error instanceof Error ? error.message.split('\n')[0].slice(0, 200) : ''
    const fixedCode = message === 'inputs_not_confirmed' || message === 'image_changed_after_check' || step === AUTHORIZATION_STEP
    failure = fixedCode ? message : ready.mode === 'mock' ? `${name}: ${message}` : name
    // A request that was sent but not answered may still have reached the model: it counts, and it is not repeated.
    if (!evaluation && exchange.analyzeRequests > 0) evaluation = evaluateExchange(entry, ready.expectedProvenance, exchange)
  } finally {
    // Closed before anything is reported, so no page state outlives the case.
    await context?.close().catch(() => undefined)
  }

  const failed = step !== 'done'
  const checks = [...uiChecks, ...(evaluation?.checks ?? [])]
  const outcome = evaluation?.outcome ?? null
  // What the exchange itself calls for: wrong provenance, a refused or invalid answer, no answer, or a request count other than one.
  const exchangeStop = evaluation?.stop ?? (exchange.analyzeRequests > 1 ? 'unexpected_request_count' : null)
  // A case whose exchange stops the batch, or whose technical checks failed, is a failed case even when its answer
  // was a well-formed result: a mock answer in a live run is not a result of that run, so it is neither counted as
  // completed nor offered for fashion review.
  const technicalCheckFailed = checks.some((entryCheck) => entryCheck.category === 'technical' && entryCheck.status === 'fail')
  const status: CaseRecord['execution']['status'] = failed || exchangeStop || technicalCheckFailed ? 'failed' : outcome === 'complete' ? 'completed' : outcome === 'abstained' ? 'abstained' : 'failed'
  // In a live run every failed step, authorization problem and failed check also stops the batch (batch.ts).
  const stop = stopReason({ mode: ready.mode, exchangeStop, failedStep: failed ? step : null, checks })
  failure = failure ?? exchangeStop
  const estimate = ready.facts.estimate?.perCaseMicroUsd[entry.order - 1] ?? null

  return {
    format: CASE_RECORD_FORMAT,
    run_id: ready.runId,
    case_id: entry.id,
    order: entry.order,
    started_at: startedAt.toISOString(),
    finished_at: new Date().toISOString(),
    inputs: {
      garment_mode: entry.mode,
      occasion: entry.occasion,
      style_preferences: entry.stylePreferences,
      favorite_colors: entry.favoriteColors,
      style_dna: false,
      comparison_group: entry.comparisonGroup,
      source: entry.source,
      images: [resolved.person, ...resolved.garments].map((image) => ({ slot: image.slot, file: image.relativePath, bytes: image.bytes, sha256: image.sha256 })),
    },
    execution: {
      status,
      outcome,
      failed_step: failed ? step : null,
      failure,
      request_count: Math.min(exchange.analyzeRequests, 1),
      http_status: exchange.response?.status ?? null,
      request_id: exchange.response?.requestId ?? null,
      latency_ms: { response: responseMs, rendered: renderedMs },
    },
    provenance: { expected: ready.expectedProvenance, actual: evaluation?.provenance ?? 'none', scoring_version: scoringVersionHeader },
    analysis: evaluation?.result ?? null,
    blocks: evaluation?.result?.status === 'complete' ? blockAvailability(entry, evaluation.result) : null,
    checks,
    objective_status: overallStatus(checks),
    expectation: compareExpectation(entry, evaluation?.result ?? null),
    human_review: { status: 'pending', expected_behavior: entry.expectedBehavior, notes: entry.reviewNotes },
    usage: {
      model: UNAVAILABLE,
      tokens: UNAVAILABLE,
      billed_cost: UNAVAILABLE,
      estimated_worst_case_micro_usd: ready.mode === 'live' && exchange.analyzeRequests > 0 ? estimate : null,
      spend_guard: ready.mode === 'mock' ? 'not_applicable_in_mock_mode' : outcome === 'spend_or_rate_limit_refusal' ? 'refused' : exchange.response ? 'not_refused' : 'unknown',
    },
    screenshot: failed && !screenshot.file ? { file: null, reason: `The case failed at step "${step}".` } : screenshot,
    browser: { console_errors: consoleErrors.unexpected().length, blocked_requests: blocked },
    stop,
  }
}
