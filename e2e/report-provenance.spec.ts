import type { Page } from '@playwright/test'
import { expect, test } from './support/test'
import {
  ANALYZE_ENDPOINT,
  addGarmentPhotos,
  analyzeButton,
  chooseOccasion,
  continueTo,
  decisionReport,
  expectNoHorizontalOverflow,
  fillAnalysisForm,
  runAnalysis,
  STEP_HEADING,
} from './support/journey'
import { completeScenario } from './support/scenarios'

/**
 * Report-level provenance (engineering backlog item A1): the fixed notice above
 * the verdict of a mock result, driven only by the X-Verdict-Analysis-Mode
 * header of the response that carried it.
 *
 * Every response here comes from the fail-closed mock layer (support/network.ts).
 * The `openai` responses are browser fixtures with that header set; no request
 * reaches the API route or a model. The header on the real route is checked in
 * api-mock-mode.spec.ts.
 */

const NOTICE = 'Example result: mock mode. No photo was analysed.'
const MOCK = { 'X-Verdict-Analysis-Mode': 'mock' }
const OPENAI = { 'X-Verdict-Analysis-Mode': 'openai' }
const ROUTE_COMPILE = { timeout: 60_000 }

const notice = (page: Page) => decisionReport(page).getByRole('note').filter({ hasText: NOTICE })
const verdictHeading = (page: Page) => decisionReport(page).getByRole('heading', { level: 2 }).first()

/** From a report, "Compare Another Outfit" keeps the photo and the mode; this adds a new garment and analyses again. */
async function compareAgain(page: Page, api: Parameters<typeof runAnalysis>[1], body: unknown, headers?: Record<string, string>) {
  await decisionReport(page).getByRole('button', { name: 'Compare Another Outfit' }).click()
  await expect(decisionReport(page)).toHaveCount(0)
  await addGarmentPhotos(page, 'single', 1)
  await continueTo(page, STEP_HEADING.occasion)
  await chooseOccasion(page, 'Corporate Interview')
  await continueTo(page, STEP_HEADING.preferences)
  await continueTo(page, STEP_HEADING.review)
  const mock = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: body, headers })
  await analyzeButton(page).click()
  await expect(decisionReport(page)).toBeVisible()
  return mock
}

test('a mock result shows the notice above the verdict, in words', async ({ page, api }) => {
  await runAnalysis(page, api, completeScenario('single-garment-full'), { headers: MOCK })

  await expect(notice(page)).toBeVisible()
  await expect(notice(page)).toHaveText(NOTICE)
  await expect(verdictHeading(page)).toHaveText('Highly Recommended')
  const [noticeBox, verdictBox] = [await notice(page).boundingBox(), await verdictHeading(page).boundingBox()]
  expect(noticeBox && verdictBox && noticeBox.y + noticeBox.height <= verdictBox.y).toBe(true)
  // Part of the report, not an announcement or a control.
  await expect(notice(page)).not.toHaveAttribute('aria-live', /.*/)
  await expect(notice(page).getByRole('button')).toHaveCount(0)
})

test('an openai result shows no notice and nothing new', async ({ page, api }) => {
  await runAnalysis(page, api, completeScenario('single-garment-full'), { headers: OPENAI })

  await expect(verdictHeading(page)).toHaveText('Highly Recommended')
  await expect(decisionReport(page).getByText(/mock mode/i)).toHaveCount(0)
  await expect(decisionReport(page).getByTestId('mock-result-notice')).toHaveCount(0)
})

for (const name of ['single-garment-full', 'legacy-analysis-output-1', 'legacy-analysis-output-3'] as const) {
  test(`a response without the header (${name}) renders as before, with no notice`, async ({ page, api }) => {
    await runAnalysis(page, api, completeScenario(name))

    await expect(verdictHeading(page)).toBeVisible()
    await expect(decisionReport(page).getByTestId('mock-result-notice')).toHaveCount(0)
  })
}

test('the notice does not outlive its report: mock, then openai, then a response without the header', async ({ page, api }) => {
  await runAnalysis(page, api, completeScenario('single-garment-full'), { headers: MOCK })
  await expect(notice(page)).toBeVisible()

  const second = await compareAgain(page, api, completeScenario('legacy-analysis-output-3').body, OPENAI)
  expect(second.callCount).toBe(1)
  await expect(decisionReport(page).getByTestId('mock-result-notice')).toHaveCount(0)

  await compareAgain(page, api, completeScenario('legacy-analysis-output-1').body, MOCK)
  await expect(notice(page)).toBeVisible()

  await compareAgain(page, api, completeScenario('single-garment-full').body)
  await expect(decisionReport(page).getByTestId('mock-result-notice')).toHaveCount(0)
})

test('Start New Analysis clears the notice with the report', async ({ page, api }) => {
  await runAnalysis(page, api, completeScenario('single-garment-full'), { headers: MOCK })
  await expect(notice(page)).toBeVisible()

  await decisionReport(page).getByRole('button', { name: 'Start New Analysis' }).click()
  await expect(page.getByRole('heading', { name: STEP_HEADING.photo })).toBeVisible()
  await expect(page.getByText(NOTICE)).toHaveCount(0)
})

test('a mock report can still be saved, and History lists it as a mock example (version 2)', async ({ page, api }) => {
  await runAnalysis(page, api, completeScenario('single-garment-full'), { headers: MOCK })
  const panel = decisionReport(page).getByTestId('save-summary')
  await panel.getByRole('button', { name: 'Save summary' }).click()
  await expect(panel).toContainText('Summary saved on this device')

  const stored = JSON.parse((await page.evaluate(() => window.localStorage.getItem('verdict_saved_summaries'))) as string)
  expect(stored.version).toBe(2)
  expect(stored.summaries).toHaveLength(1)
  expect(stored.summaries[0].analysisMode).toBe('mock')
  expect(Object.keys(stored.summaries[0]).sort()).toEqual(['analysisMode', 'garmentMode', 'id', 'occasion', 'ratings', 'savedAt', 'score', 'verdict'])

  await panel.getByRole('link', { name: 'View saved summaries' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Saved summaries' })).toBeVisible(ROUTE_COMPILE)
  const card = page.getByRole('article', { name: 'Saved summary: Highly Recommended for Corporate Interview' })
  await expect(card).toBeVisible()
  await expect(card.getByTestId('summary-source')).toHaveText('Mock exampleNo photo was analysed.')
})

// ---------------------------------------------------------------------------
// Report entry: where the page is when a new report first appears.
//
// These tests start from a review step that is genuinely scrolled down (as on a
// phone, where Analyze is below the fold) and then measure the report as it
// first appears. Nothing scrolls towards the notice before the measurement.
// ---------------------------------------------------------------------------

type Box = { top: number; bottom: number; left: number; right: number }
interface EntryPosition {
  scrollY: number
  innerWidth: number
  innerHeight: number
  headerBottom: number
  notice: Box | null
  verdict: Box | null
  focusIsReport: boolean
}

/** Scrolls the review step to its end, as a user reaching the Analyze button does, and returns how far it went. */
async function scrollReviewStepDown(page: Page): Promise<number> {
  await expect(page.getByRole('heading', { name: STEP_HEADING.review })).toBeVisible()
  const scrollY = await page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, left: 0, behavior: 'instant' })
    return window.scrollY
  })
  expect(scrollY, 'the review step must be scrolled, or this test would prove nothing').toBeGreaterThan(0)
  return scrollY
}

/** Measured as soon as the report is shown, with no scrolling or other interaction first. */
async function entryPosition(page: Page): Promise<EntryPosition> {
  await expect(decisionReport(page)).toBeVisible()
  return page.evaluate(() => {
    const box = (selector: string) => {
      const element = document.querySelector(selector)
      if (!element) return null
      const { top, bottom, left, right } = element.getBoundingClientRect()
      return { top, bottom, left, right }
    }
    return {
      scrollY: window.scrollY,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      // The dashboard's top bar is sticky; anything under it is not visible.
      headerBottom: document.querySelector('header.sticky')?.getBoundingClientRect().bottom ?? 0,
      notice: box('[data-testid="mock-result-notice"]'),
      verdict: box('[data-testid="verdict-band"]'),
      focusIsReport: document.activeElement?.getAttribute('aria-label') === 'Decision report',
    }
  })
}

function expectOnScreen(box: Box | null, at: EntryPosition, what: string) {
  expect(box, `${what} is rendered`).not.toBeNull()
  expect(box!.top, `${what} starts below the sticky top bar`).toBeGreaterThanOrEqual(at.headerBottom)
  expect(box!.bottom, `${what} ends inside the viewport`).toBeLessThanOrEqual(at.innerHeight)
  expect(box!.left, `${what} starts inside the viewport`).toBeGreaterThanOrEqual(0)
  expect(box!.right, `${what} ends inside the viewport`).toBeLessThanOrEqual(at.innerWidth)
}

/** Fills the form, scrolls the review step down, answers with `body` and `headers`, presses Analyze. */
async function analyseFromScrolledReview(page: Page, api: Parameters<typeof runAnalysis>[1], headers?: Record<string, string>, name: 'single-garment-full' | 'legacy-analysis-output-3' = 'single-garment-full') {
  const scenario = completeScenario(name)
  api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: scenario.body, headers })
  await fillAnalysisForm(page, scenario.request)
  const before = await scrollReviewStepDown(page)
  await analyzeButton(page).click()
  return { before, at: await entryPosition(page) }
}

const VIEWPORTS = [[320, 740], [375, 812], [390, 844], [768, 1024], [1440, 900]] as const

for (const [width, height] of VIEWPORTS) {
  test(`at ${width} x ${height}px a mock report opens at the top: notice and verdict on screen without scrolling`, async ({ page, api }) => {
    await page.setViewportSize({ width, height })
    const { before, at } = await analyseFromScrolledReview(page, api, MOCK)

    expect(before).toBeGreaterThan(0)
    expect(at.scrollY).toBe(0)
    expectOnScreen(at.notice, at, 'the mock notice')
    expectOnScreen(at.verdict, at, 'the verdict heading')
    expect(at.notice!.bottom, 'the notice comes before the verdict').toBeLessThanOrEqual(at.verdict!.top)
    expect(at.focusIsReport, 'focus moves to the new report').toBe(true)
    // Nothing inside the notice is cut off, and nothing scrolls sideways.
    const clipped = await notice(page).evaluate((element) => [element, ...element.querySelectorAll('*')].some((child) => child.scrollWidth > child.clientWidth + 1))
    expect(clipped).toBe(false)
    await expectNoHorizontalOverflow(page)
  })
}

for (const [label, headers, name] of [
  ['an openai report', OPENAI, 'single-garment-full'],
  ['a report without the header', undefined, 'single-garment-full'],
  ['a legacy report without the header', undefined, 'legacy-analysis-output-3'],
] as const) {
  for (const [width, height] of [[375, 812], [1440, 900]] as const) {
    test(`at ${width} x ${height}px ${label} opens at the same place, verdict on screen, no notice`, async ({ page, api }) => {
      await page.setViewportSize({ width, height })
      const { before, at } = await analyseFromScrolledReview(page, api, headers, name)

      expect(before).toBeGreaterThan(0)
      expect(at.scrollY).toBe(0)
      expect(at.notice).toBeNull()
      expectOnScreen(at.verdict, at, 'the verdict heading')
      expect(at.focusIsReport).toBe(true)
    })
  }
}

test('the report of a comparison opens at the top as well', async ({ page, api }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await analyseFromScrolledReview(page, api, MOCK)

  await decisionReport(page).getByRole('button', { name: 'Compare Another Outfit' }).click()
  await expect(decisionReport(page)).toHaveCount(0)
  await addGarmentPhotos(page, 'single', 1)
  await continueTo(page, STEP_HEADING.occasion)
  await chooseOccasion(page, 'Corporate Interview')
  await continueTo(page, STEP_HEADING.preferences)
  await continueTo(page, STEP_HEADING.review)
  api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: completeScenario('legacy-analysis-output-3').body, headers: MOCK })
  expect(await scrollReviewStepDown(page)).toBeGreaterThan(0)
  await analyzeButton(page).click()

  await expect(verdictHeading(page)).toHaveText('Recommended')
  const at = await entryPosition(page)
  expect(at.scrollY).toBe(0)
  expectOnScreen(at.notice, at, 'the mock notice')
  expectOnScreen(at.verdict, at, 'the verdict heading')
})

test('reading the report does not jump back to the top', async ({ page, api }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await analyseFromScrolledReview(page, api, MOCK)
  const scrollY = () => page.evaluate(() => new Promise<number>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.scrollY)))))

  await page.evaluate(() => window.scrollTo({ top: 900, left: 0, behavior: 'instant' }))
  const firstRating = decisionReport(page).getByRole('region', { name: 'The six ratings', exact: true }).getByRole('listitem').first()
  await firstRating.getByText('Why this rating').click()
  await expect(firstRating.getByText('Based on:')).toBeVisible()
  expect(await scrollY()).toBeGreaterThan(0)

  const panel = decisionReport(page).getByTestId('save-summary')
  await panel.getByRole('button', { name: 'Save summary' }).click()
  await expect(panel).toContainText('Summary saved on this device')
  expect(await scrollY()).toBeGreaterThan(0)
})

test('keyboard users start in the new report, and Tab continues inside it', async ({ page, api }) => {
  const { at } = await analyseFromScrolledReview(page, api, MOCK)
  expect(at.focusIsReport).toBe(true)

  await page.keyboard.press('Tab')
  const inside = await page.evaluate(() => Boolean(document.activeElement?.closest('article[aria-label="Decision report"]')) && document.activeElement?.getAttribute('aria-label') !== 'Decision report')
  expect(inside, 'the next Tab stop is a control inside the report').toBe(true)
})

test('a failed analysis still shows its error, and no report', async ({ page, api, consoleErrors }) => {
  consoleErrors.expect(/503/)
  const scenario = completeScenario('single-garment-full')
  api.mock('POST', ANALYZE_ENDPOINT, { status: 503, json: { error: 'service_unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' }, headers: MOCK })
  await fillAnalysisForm(page, scenario.request)
  await scrollReviewStepDown(page)
  await analyzeButton(page).click()

  await expect(page.getByRole('alert').filter({ has: page.getByRole('heading', { name: 'Service Unavailable', exact: true }) })).toBeVisible()
  await expect(decisionReport(page)).toHaveCount(0)
})
