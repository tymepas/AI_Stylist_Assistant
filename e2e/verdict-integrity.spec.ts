import type { Page } from '@playwright/test'
import { computeVerdict, computeVerdictV2, verdictCap } from '@/lib/services/analysisService'
import type { CompleteAnalysisResult, Dimensions } from '@/types/schema'
import { expect, test } from './support/test'
import {
  ANALYZE_ENDPOINT,
  STEP_HEADING,
  addGarmentPhotos,
  analyzeButton,
  chooseOccasion,
  continueTo,
  decisionReport,
  errorState,
  expectNoHorizontalOverflow,
  fillAnalysisForm,
} from './support/journey'
import { completeScenario } from './support/scenarios'

/**
 * Backlog E: browser verdict integrity.
 *
 * The browser checks that the score and band of a complete result are the ones the shared
 * deterministic calculation (computeVerdict) gives for its ratings, and that the response's
 * X-Verdict-Scoring-Version, when present, is the one it supports. A result that fails either
 * check is refused: no report, no verdict, no Save Summary, no History entry, no second request.
 * A result that passes is shown exactly as received.
 *
 * Every response is a synthetic fixture answered by the fail-closed network policy.
 */

const SCORING_VERSION = { 'X-Verdict-Scoring-Version': 'verdict-score/3' }
const MOCK_CURRENT = { ...SCORING_VERSION, 'X-Verdict-Analysis-Mode': 'mock' }
const OPENAI_CURRENT = { ...SCORING_VERSION, 'X-Verdict-Analysis-Mode': 'openai' }

const SUMMARIES_KEY = 'verdict_saved_summaries'
const AUTO_KEY = 'verdict_saved_summaries_auto'

const VERIFIED = completeScenario('single-garment-full')
// Its own ratings calculate to Highly Recommended, 4.9. This body says Not Recommended, 2.3.
const CONTRADICTORY = { ...VERIFIED.body, overall_recommendation: 'Not Recommended', verdict_score: 2.3 }

const NOT_VERIFIED_TITLE = 'Verdict Could Not Be Verified'
const NOT_VERIFIED_TEXT = 'The analysis returned a score or recommendation that could not be verified against its ratings. No verdict has been displayed or saved.'
const VERSION_TITLE = 'Analysis Version Mismatch'
const MOCK_NOTICE = 'Example result: mock mode. No photo was analysed.'
const VERSION_TEXT ='This analysis was produced using an incompatible scoring version. Refresh the page before starting another analysis. No verdict has been saved.'

/**
 * Stored History, written before the failing request. The second entry holds a score saved before
 * backlog D (4.4, Recommended, for ratings that now calculate to 4.5, Highly Recommended): a record
 * of an earlier decision, which is kept exactly and never re-verified.
 */
const SEEDED_HISTORY = JSON.stringify({
  version: 2,
  summaries: [
    {
      id: 'seeded-summary-current',
      savedAt: '2026-12-01T09:00:00.000Z',
      occasion: 'Office Work',
      garmentMode: 'single',
      verdict: 'Recommended',
      score: 4,
      ratings: { occasion: 'Good', color: 'Good', formality: 'Good', seasonality: 'Good', style: 'Good', style_preference_match: 'Good' },
      analysisMode: 'mock',
    },
    {
      id: 'seeded-summary-before-d',
      savedAt: '2026-11-20T09:00:00.000Z',
      occasion: 'Corporate Interview',
      garmentMode: 'single',
      verdict: 'Recommended',
      score: 4.4,
      ratings: { occasion: 'Excellent', color: 'Good', formality: 'Excellent', seasonality: 'Fair', style: 'Good', style_preference_match: 'Good' },
      analysisMode: 'unknown',
    },
  ],
})

async function seedStorage(page: Page, entries: Record<string, string>): Promise<void> {
  await page.goto('/dashboard/history')
  await page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) window.localStorage.setItem(key, value)
  }, entries)
}

const readStored = (page: Page) => page.evaluate((key) => window.localStorage.getItem(key), SUMMARIES_KEY)

/** The refused state: the error, and nothing of a report. */
async function expectRefused(page: Page, title: string, text: string) {
  const error = errorState(page, title)
  await expect(error).toContainText(text)
  await expect(decisionReport(page)).toBeHidden()
  await expect(page.getByTestId('verdict-band')).toHaveCount(0)
  await expect(page.getByTestId('save-summary')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save summary' })).toHaveCount(0)
  await expect(page.getByText('Not Recommended', { exact: true })).toHaveCount(0)
  return error
}

test.describe('a verified result', () => {
  test('control: a response whose verdict matches its ratings is shown exactly as received and can be saved', async ({ page, api }) => {
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: VERIFIED.body, headers: OPENAI_CURRENT })
    await fillAnalysisForm(page, VERIFIED.request)
    await analyzeButton(page).click()

    const report = decisionReport(page)
    await expect(report.getByTestId('verdict-band')).toHaveText('Highly Recommended')
    await expect(report.getByRole('img', { name: 'Calculated score 4.9 out of 5, in the Highly Recommended band' })).toBeVisible()
    const panel = report.getByTestId('save-summary')
    await panel.getByRole('button', { name: 'Save summary' }).click()
    await expect(panel).toContainText('Summary saved on this device')

    const stored = JSON.parse((await readStored(page)) as string)
    expect(stored.summaries).toHaveLength(1)
    expect(stored.summaries[0]).toMatchObject({ verdict: 'Highly Recommended', score: 4.9, analysisMode: 'openai' })
    expect(analyze.callCount).toBe(1)
  })
})

test.describe('a contradictory result is refused', () => {
  test('with automatic saving on: no report, no verdict, no save, History bytes unchanged, one request only', async ({ page, api }) => {
    await seedStorage(page, { [SUMMARIES_KEY]: SEEDED_HISTORY, [AUTO_KEY]: 'true' })
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: CONTRADICTORY, headers: OPENAI_CURRENT })
    await fillAnalysisForm(page, VERIFIED.request)
    await analyzeButton(page).click()

    const error = await expectRefused(page, NOT_VERIFIED_TITLE, NOT_VERIFIED_TEXT)
    await expect(error).toContainText('Your photos and choices are still here.')
    expect(await readStored(page)).toBe(SEEDED_HISTORY)

    // No second request is made on the user's behalf. A short wait gives one the chance to appear: there is no event to wait for when nothing happens.
    await page.waitForTimeout(300)
    expect(analyze.callCount).toBe(1)
    await expect(decisionReport(page)).toBeHidden()
    expect(await readStored(page)).toBe(SEEDED_HISTORY)

    // History still lists both entries, the one saved before backlog D with its original score and band.
    await page.goto('/dashboard/history')
    await expect(page.getByRole('heading', { name: '2 saved summaries' })).toBeVisible({ timeout: 45_000 })
    await expect(page.getByRole('article', { name: /Recommended for Corporate Interview/ })).toContainText('4.4')
    expect(await readStored(page)).toBe(SEEDED_HISTORY)
  })

  test('with automatic saving off: no Save Summary is offered and nothing is written', async ({ page, api }) => {
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: CONTRADICTORY })
    await fillAnalysisForm(page, VERIFIED.request)
    await analyzeButton(page).click()

    await expectRefused(page, NOT_VERIFIED_TITLE, NOT_VERIFIED_TEXT)
    expect(await readStored(page)).toBeNull()
    expect(analyze.callCount).toBe(1)
  })

  test('a response without a scoring version is still checked: a contradiction is refused', async ({ page, api }) => {
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: { ...VERIFIED.body, verdict_score: 4.5 } })
    await fillAnalysisForm(page, VERIFIED.request)
    await analyzeButton(page).click()

    await expectRefused(page, NOT_VERIFIED_TITLE, NOT_VERIFIED_TEXT)
    expect(analyze.callCount).toBe(1)
  })
})

test.describe('an unsupported scoring version is refused', () => {
  test('even when its numbers happen to match: no report, nothing saved, refresh advised, no reload', async ({ page, api }) => {
    await seedStorage(page, { [SUMMARIES_KEY]: SEEDED_HISTORY, [AUTO_KEY]: 'true' })
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: VERIFIED.body, headers: { 'X-Verdict-Scoring-Version': 'verdict-score/2', 'X-Verdict-Analysis-Mode': 'openai' } })
    await fillAnalysisForm(page, VERIFIED.request)
    let reloaded = false
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) reloaded = true
    })
    await analyzeButton(page).click()

    const error = await expectRefused(page, VERSION_TITLE, VERSION_TEXT)
    await expect(error).toContainText('Your photos and choices are still here, but refreshing the page will clear them.')
    expect(await readStored(page)).toBe(SEEDED_HISTORY)
    expect(analyze.callCount).toBe(1)
    expect(reloaded).toBe(false)

    // Its button returns to the review step with every input in place; it sends nothing.
    await error.getByRole('button', { name: 'Back to Review' }).click()
    await expect(page.getByRole('heading', { name: STEP_HEADING.review })).toBeVisible()
    await expect(page.getByText(VERIFIED.request.occasion, { exact: true })).toBeVisible()
    expect(analyze.callCount).toBe(1)
  })
})

/**
 * Stage 3B-1, verdict-score/3: a synthetic, valid response whose ratings the P7 cap lowers. Occasion fit and
 * formality Poor, every other weighted rating Good: the weighted score is 2.9 (Consider Alternatives under
 * verdict-score/2); the cap makes it 2.4, Not Recommended.
 */
function cappedBody(): CompleteAnalysisResult {
  const dimensions = Object.fromEntries(
    Object.entries(VERIFIED.body.dimensions).map(([key, value]) => [key, ['occasion', 'formality'].includes(key) ? { ...value, rating: 'Poor' } : { ...value, rating: 'Good' }]),
  ) as unknown as Dimensions
  return { ...VERIFIED.body, dimensions, ...computeVerdict(dimensions) }
}

test.describe('a capped verdict-score/3 result (Stage 3B-1)', () => {
  test('is shown exactly as calculated: the band, the score and the Score capped explanation agree, and it is saved capped', async ({ page, api }) => {
    const body = cappedBody()
    // The fixture really is capped, by the rules both server and browser use.
    expect({ overall_recommendation: body.overall_recommendation, verdict_score: body.verdict_score }).toEqual({ overall_recommendation: 'Not Recommended', verdict_score: 2.4 })
    expect(computeVerdictV2(body.dimensions)).toEqual({ overall_recommendation: 'Consider Alternatives', verdict_score: 2.9 })
    expect(verdictCap(body.dimensions)).toEqual({ limit: 2.4, reasons: ['occasion_and_formality_poor'], uncapped_score: 2.9 })

    await seedStorage(page, { [AUTO_KEY]: 'true' })
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: body, headers: MOCK_CURRENT })
    await fillAnalysisForm(page, VERIFIED.request)
    await analyzeButton(page).click()

    const report = decisionReport(page)
    await expect(report.getByTestId('verdict-band')).toHaveText('Not Recommended')
    await expect(report.getByRole('img', { name: 'Calculated score 2.4 out of 5, in the Not Recommended band' })).toBeVisible()
    const note = report.getByTestId('verdict-cap-note')
    await expect(note).toBeVisible()
    await expect(note).toContainText('Score capped')
    await expect(note).toContainText('Occasion fit and formality are both rated Poor, so this garment is not recommended for the occasion, whatever its other ratings.')
    await expect(note).toContainText('The score is capped at 2.4; the weighted ratings alone give 2.9.')
    // The explanation sits with the verdict it explains, and nothing shows the uncapped band.
    await expect(report.getByText('Consider Alternatives', { exact: true })).toHaveCount(0)
    await expect(report.getByTestId('save-summary')).toContainText('Saved automatically')
    const stored = JSON.parse((await readStored(page)) as string)
    expect(stored.summaries[0]).toMatchObject({ verdict: 'Not Recommended', score: 2.4, analysisMode: 'mock' })
    expect(analyze.callCount).toBe(1)
  })

  test('the same ratings with the uncapped verdict-score/2 numbers are refused, labelled or not, with one request and no automatic retry', async ({ page, api }) => {
    const capped = cappedBody()
    const stale = { ...capped, ...computeVerdictV2(capped.dimensions) }
    await seedStorage(page, { [SUMMARIES_KEY]: SEEDED_HISTORY, [AUTO_KEY]: 'true' })

    // Labelled as the historical contract: version mismatch.
    const labelled = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: stale, headers: { 'X-Verdict-Scoring-Version': 'verdict-score/2', 'X-Verdict-Analysis-Mode': 'openai' } })
    await fillAnalysisForm(page, VERIFIED.request)
    // From here on, any navigation of the page (a reload included) is recorded.
    let reloaded = false
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) reloaded = true
    })
    await analyzeButton(page).click()
    const mismatch = await expectRefused(page, VERSION_TITLE, VERSION_TEXT)
    await expect(page.getByTestId('verdict-cap-note')).toHaveCount(0)
    // Time passes: nothing is sent again by itself.
    await page.waitForTimeout(1500)
    expect(labelled.callCount).toBe(1)
    expect(reloaded).toBe(false)
    expect(await readStored(page)).toBe(SEEDED_HISTORY)

    // Unlabelled: checked against the current calculation, so the uncapped numbers are a contradiction.
    const unlabelled = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: stale, headers: { 'X-Verdict-Analysis-Mode': 'openai' } })
    await mismatch.getByRole('button', { name: 'Back to Review' }).click()
    await expect(page.getByRole('heading', { name: STEP_HEADING.review })).toBeVisible()
    expect(unlabelled.callCount).toBe(0)
    await analyzeButton(page).click()
    await expectRefused(page, NOT_VERIFIED_TITLE, NOT_VERIFIED_TEXT)
    await page.waitForTimeout(1500)
    expect(unlabelled.callCount).toBe(1)
    expect(labelled.callCount).toBe(1)
    expect(reloaded).toBe(false)
    expect(await readStored(page)).toBe(SEEDED_HISTORY)
  })
})

test.describe('recovery and the no-score result', () => {
  test('after a refused result, an analysis the user starts again is shown with its own source and saved under a new id', async ({ page, api }) => {
    await seedStorage(page, { [SUMMARIES_KEY]: SEEDED_HISTORY, [AUTO_KEY]: 'true' })
    // A first, verified report from the mock branch, saved automatically.
    api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: VERIFIED.body, headers: MOCK_CURRENT })
    await fillAnalysisForm(page, VERIFIED.request)
    await analyzeButton(page).click()
    await expect(decisionReport(page).getByTestId('save-summary')).toContainText('Saved automatically')
    await expect(decisionReport(page).getByText(MOCK_NOTICE)).toBeVisible()
    const afterFirst = JSON.parse((await readStored(page)) as string)
    expect(afterFirst.summaries).toHaveLength(3)

    // Compare, in the same page: a contradictory answer is refused and leaves nothing of the earlier report.
    const refused = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: CONTRADICTORY, headers: OPENAI_CURRENT })
    await decisionReport(page).getByRole('button', { name: 'Compare Another Outfit' }).click()
    await addGarmentPhotos(page, 'single', 1)
    await continueTo(page, STEP_HEADING.occasion)
    await chooseOccasion(page, 'Corporate Interview')
    await continueTo(page, STEP_HEADING.preferences)
    await continueTo(page, STEP_HEADING.review)
    await analyzeButton(page).click()
    await expectRefused(page, NOT_VERIFIED_TITLE, NOT_VERIFIED_TEXT)
    await expect(page.getByText(MOCK_NOTICE)).toHaveCount(0)
    await expect(page.getByText('Highly Recommended', { exact: true })).toHaveCount(0)
    expect(JSON.parse((await readStored(page)) as string)).toEqual(afterFirst)
    expect(refused.callCount).toBe(1)

    // The user asks again; this time the answer is verified, from the OpenAI branch.
    const retried = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: completeScenario('legacy-analysis-output-3').body, headers: OPENAI_CURRENT })
    await errorState(page, NOT_VERIFIED_TITLE).getByRole('button', { name: 'Try Again' }).click()
    await expect(page.getByRole('heading', { name: STEP_HEADING.review })).toBeVisible()
    expect(retried.callCount).toBe(0)
    await analyzeButton(page).click()

    const report = decisionReport(page)
    await expect(report.getByTestId('verdict-band')).toHaveText('Recommended')
    // Its own source: the earlier report's mock notice is not carried over.
    await expect(report.getByText(MOCK_NOTICE)).toHaveCount(0)
    await expect(report.getByTestId('save-summary')).toContainText('Saved automatically')
    const afterRetry = JSON.parse((await readStored(page)) as string)
    expect(afterRetry.summaries).toHaveLength(4)
    expect(afterRetry.summaries[0]).toMatchObject({ verdict: 'Recommended', score: 4, analysisMode: 'openai' })
    expect(afterFirst.summaries[0]).toMatchObject({ verdict: 'Highly Recommended', score: 4.9, analysisMode: 'mock' })
    expect(afterRetry.summaries.slice(1)).toEqual(afterFirst.summaries)
    expect(new Set(afterRetry.summaries.map((entry: { id: string }) => entry.id)).size).toBe(4)
    expect(retried.callCount).toBe(1)
  })

  test('nothing weighted could be rated: Consider Alternatives with score 0 is accepted, shown without a score and saved as null', async ({ page, api }) => {
    await seedStorage(page, { [AUTO_KEY]: 'true' })
    const unrated = { rating: 'Unable to Evaluate', reason: 'The garment is not visible enough to judge.', confidence: 'Low' }
    const dimensions = Object.fromEntries(Object.keys(VERIFIED.body.dimensions).map((key) => [key, key === 'style' ? { rating: 'Good', reason: 'The cut is consistent.', confidence: 'Low' } : unrated])) as unknown as Dimensions
    const verdict = computeVerdict(dimensions)
    expect(verdict).toEqual({ overall_recommendation: 'Consider Alternatives', verdict_score: 0 })
    const body: CompleteAnalysisResult = { ...VERIFIED.body, dimensions, ...verdict }
    api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: body, headers: OPENAI_CURRENT })
    await fillAnalysisForm(page, VERIFIED.request)
    await analyzeButton(page).click()

    const report = decisionReport(page)
    await expect(report.getByTestId('verdict-band')).toHaveText('Consider Alternatives')
    await expect(report.getByTestId('verdict-score')).toContainText('No score: nothing that counts towards the verdict could be evaluated.')
    await expect(report.getByTestId('save-summary')).toContainText('Saved automatically')
    const stored = JSON.parse((await readStored(page)) as string)
    expect(stored.summaries[0]).toMatchObject({ verdict: 'Consider Alternatives', score: null })
  })
})

test.describe('the refusal fits the screen', () => {
  for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
    test(`at ${viewport.width}px both refusal states stay inside the page`, async ({ page, api }) => {
      await page.setViewportSize(viewport)
      api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: CONTRADICTORY, headers: OPENAI_CURRENT })
      await fillAnalysisForm(page, VERIFIED.request)
      await analyzeButton(page).click()
      const notVerified = await expectRefused(page, NOT_VERIFIED_TITLE, NOT_VERIFIED_TEXT)
      await expect(notVerified.getByRole('button', { name: 'Try Again' })).toBeVisible()
      await expectNoHorizontalOverflow(page)

      api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: VERIFIED.body, headers: { 'X-Verdict-Scoring-Version': 'verdict-score/1' } })
      await notVerified.getByRole('button', { name: 'Try Again' }).click()
      await analyzeButton(page).click()
      const mismatch = await expectRefused(page, VERSION_TITLE, VERSION_TEXT)
      await expect(mismatch.getByRole('button', { name: 'Back to Review' })).toBeVisible()
      await expectNoHorizontalOverflow(page)
    })
  }
})
