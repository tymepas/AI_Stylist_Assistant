import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/test'
import { ANALYZE_ENDPOINT, analyzeButton, decisionReport, expectNoHorizontalOverflow, fillAnalysisForm } from './support/journey'
import { computeVerdict, verdictCap } from '@/lib/services/analysisService'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { describeVerdictCap } from '@/lib/services/evidenceSummary'
import type { NetworkGuard } from './support/network'
import { completeScenario, type ScenarioRequest } from './support/scenarios'
import type { CompleteAnalysisResult } from '@/types/schema'

/**
 * K. Honest summaries (Stage 3B-2): the next step and "Things to consider"
 * state what limits a verdict, and never contradict the band or the score.
 *
 * Mock only. Every body is a fixture that fixture-contract.spec.ts proves equal
 * to what the server builds, or is built here by the server's own
 * buildCompleteAnalysisResult. No request leaves the browser. Each scenario is
 * checked on a desktop and on a phone-sized viewport.
 */

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'phone', width: 375, height: 812 },
] as const

const CLEAN_POSITIVE = ['The ratings indicate a strong fit for this occasion.', 'The ratings indicate a good fit for this occasion; review the considerations before deciding.']

function nextStep(page: Page): Locator {
  return decisionReport(page).getByTestId('verdict-text').locator('p')
}

function considerations(page: Page): Locator {
  return decisionReport(page).getByRole('region', { name: 'Things to consider', exact: true }).getByRole('listitem')
}

async function showReport(page: Page, api: NetworkGuard, viewport: { width: number; height: number }, request: ScenarioRequest, body: CompleteAnalysisResult) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize(viewport)
  api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: body })
  await fillAnalysisForm(page, request)
  await analyzeButton(page).click()
  await expect(decisionReport(page).getByTestId('verdict-band')).toBeVisible()
}

/** The band and score shown are the ones the ratings calculate to: the summary changed neither. */
async function expectVerdictAsCalculated(page: Page, body: CompleteAnalysisResult) {
  const verdict = computeVerdict(body.dimensions)
  expect({ overall_recommendation: body.overall_recommendation, verdict_score: body.verdict_score }).toEqual(verdict)
  const report = decisionReport(page)
  await expect(report.getByTestId('verdict-band')).toHaveText(verdict.overall_recommendation)
  await expect(report.getByRole('img', { name: `Calculated score ${verdict.verdict_score.toFixed(1)} out of 5, in the ${verdict.overall_recommendation} band` })).toBeVisible()
}

/** The warning is on screen with the verdict: inside the verdict card, in view without scrolling past it, and not clipped. */
async function expectNextStepWithVerdict(page: Page) {
  const step = nextStep(page)
  await expect(step).toBeVisible()
  await expect(step).toBeInViewport()
  const header = await decisionReport(page).locator('header').boundingBox()
  const box = await step.boundingBox()
  if (!header || !box) throw new Error('the verdict card or the next step has no layout box')
  expect(box.x).toBeGreaterThanOrEqual(header.x - 0.5)
  expect(box.x + box.width).toBeLessThanOrEqual(header.x + header.width + 0.5)
  expect(box.y + box.height).toBeLessThanOrEqual(header.y + header.height + 0.5)
  await expectNoHorizontalOverflow(page)
}

for (const viewport of VIEWPORTS) {
  test.describe(`on a ${viewport.name} (${viewport.width}px)`, () => {
    test('a positive verdict with a different-garment conflict states the conflict first', async ({ page, api }) => {
      const { request, body } = completeScenario('garment-views-different-items')
      await showReport(page, api, viewport, request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(decisionReport(page).getByTestId('verdict-band')).toHaveText('Recommended')
      await expect(nextStep(page)).toHaveText('These photos appear to show different garments, so this verdict may not describe the one you intend to buy. Upload views of one garment, or use "Items of one outfit".')
      await expectNextStepWithVerdict(page)
      // Nothing in the summary calls it a strong option or says the garment is confirmed.
      for (const sentence of CLEAN_POSITIVE) await expect(decisionReport(page).getByText(sentence)).toHaveCount(0)
      await expect(considerations(page).first()).toHaveText('The photos appear to show different garments, so the ratings may not describe the garment you intend to buy. Upload views of one garment, or use "Items of one outfit" to rate several pieces together.')
      await expect(decisionReport(page).getByText('No significant concerns were identified in the available assessment.')).toHaveCount(0)
      // The existing limitations section still says it once; no second warning panel was added.
      await expect(decisionReport(page).getByTestId('limitations-summary')).toHaveCount(1)
      await expect(decisionReport(page).getByTestId('limitations-summary')).toContainText('The views may not all show the same garment.')
      // The mode the user chose is still the one shown; it was not switched.
      await expect(decisionReport(page).getByText('Views of one garment', { exact: false }).first()).toBeVisible()
    })

    test('a positive verdict with significant image and evidence limits is qualified', async ({ page, api }) => {
      const { request, body } = completeScenario('single-garment-limited-flagged')
      await showReport(page, api, viewport, request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(decisionReport(page).getByTestId('verdict-band')).toHaveText('Recommended')
      await expect(nextStep(page)).toHaveText('The ratings are positive, but they rest on limited photo evidence; check the garment with clearer photos before purchasing.')
      await expectNextStepWithVerdict(page)
      for (const sentence of CLEAN_POSITIVE) await expect(decisionReport(page).getByText(sentence)).toHaveCount(0)
      await expect(considerations(page)).toHaveText([
        'Occasion compatibility: A tailored piece like this would be right at a job interview.',
        'Seasonality: The photo does not show enough of the garment to judge the season.',
        'Style preference match: No style preferences were given, so there is nothing to compare with.',
        'The garment photo limits this assessment: strong shadows; partly out of frame; blurred; garment not clearly identified; colour uncertain. Ratings limited by this: color harmony and formality. A clearer, more complete photo would give a firmer answer.',
        'Occasion fit: the explanation may refer to a different occasion from the one you chose, so check it before relying on that rating.',
        "Formality: rated with high model confidence although its evidence is only partial. Model confidence is the model's own statement, not an independent check.",
        'The evidence behind style preference match is not available, so that rating is shown without supporting detail.',
      ])
      // The ratings are shown as given: the limits lowered none of them.
      await expect(decisionReport(page).getByRole('region', { name: 'The six ratings', exact: true }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Formality', exact: true }) })).toContainText('Excellent')
      await expect(decisionReport(page).getByTestId('limitations-summary')).toHaveCount(1)
    })

    test('a capped Not Recommended result has a next step that agrees with the cap', async ({ page, api }) => {
      const base = completeScenario('single-garment-clean')
      // Occasion fit and formality Poor, every other rating as favourable as the fixture has it: the weighted
      // ratings alone give Consider Alternatives; the cap makes it Not Recommended.
      const dimensions = { ...base.body.dimensions, occasion: { ...base.body.dimensions.occasion, rating: 'Poor' }, formality: { ...base.body.dimensions.formality, rating: 'Poor' } } as CompleteAnalysisResult['dimensions']
      const body = buildCompleteAnalysisResult(dimensions, base.body.shopping_advisor, { observations: base.body.observations, evidence: base.body.evidence, occasionContext: base.body.occasion_context })
      const cap = verdictCap(dimensions)
      expect(cap).toMatchObject({ limit: 2.4, reasons: ['occasion_and_formality_poor'] })
      expect(cap && cap.uncapped_score).toBeGreaterThanOrEqual(2.5)
      expect({ band: body.overall_recommendation, score: body.verdict_score }).toEqual({ band: 'Not Recommended', score: 2.4 })
      await showReport(page, api, viewport, base.request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(nextStep(page)).toHaveText('Consider choosing a different garment for this occasion.')
      await expectNextStepWithVerdict(page)
      const note = decisionReport(page).getByTestId('verdict-cap-note')
      await expect(note).toBeVisible()
      await expect(note).toContainText('Score capped')
      // The released explanation, unchanged: the reason, the cap and the score before it, named as such.
      for (const sentence of describeVerdictCap(cap)) await expect(note).toContainText(sentence)
      await expect(note).toContainText('Occasion fit and formality are both rated Poor, so this garment is not recommended for the occasion, whatever its other ratings.')
      // Nothing positive is said, and the band before the cap is not shown as the verdict.
      for (const sentence of [...CLEAN_POSITIVE, 'Works for this occasion with care; check the considerations first.', 'No significant concerns were identified in the available assessment.']) {
        await expect(decisionReport(page).getByText(sentence)).toHaveCount(0)
      }
      await expect(decisionReport(page).getByTestId('verdict-band')).not.toHaveText('Consider Alternatives')
      await expect(considerations(page)).toHaveCount(2)
    })

    test('Consider Alternatives names the rating that calls for caution, in agreement with the cap', async ({ page, api }) => {
      const base = completeScenario('single-garment-clean')
      // Formality Poor, every other rating as the fixture has it: the cap makes it Consider Alternatives.
      const dimensions = { ...base.body.dimensions, formality: { ...base.body.dimensions.formality, rating: 'Poor' } } as CompleteAnalysisResult['dimensions']
      const body = buildCompleteAnalysisResult(dimensions, base.body.shopping_advisor, { observations: base.body.observations, evidence: base.body.evidence, occasionContext: base.body.occasion_context })
      const cap = verdictCap(dimensions)
      expect(cap).toMatchObject({ limit: 3.4, reasons: ['formality_poor'] })
      expect({ band: body.overall_recommendation, score: body.verdict_score }).toEqual({ band: 'Consider Alternatives', score: 3.4 })
      await showReport(page, api, viewport, base.request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(nextStep(page)).toHaveText('Formality is rated Poor. Compare this with a few alternatives before purchasing.')
      await expectNextStepWithVerdict(page)
      const note = decisionReport(page).getByTestId('verdict-cap-note')
      await expect(note).toContainText('Formality is rated Poor, so the verdict can be no better than Consider Alternatives.')
      for (const sentence of describeVerdictCap(cap)) await expect(note).toContainText(sentence)
      // The reason is the rating as given; nothing positive is said and no cause is invented for it.
      for (const sentence of [...CLEAN_POSITIVE, 'Works for this occasion with care; check the considerations first.']) {
        await expect(decisionReport(page).getByText(sentence)).toHaveCount(0)
      }
      await expect(decisionReport(page).getByRole('region', { name: 'The six ratings', exact: true }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Formality', exact: true }) })).toContainText('Poor')
      await expect(considerations(page)).toHaveCount(1)
    })

    test('a clean positive result carries no warning', async ({ page, api }) => {
      const { request, body } = completeScenario('single-garment-clean')
      await showReport(page, api, viewport, request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(decisionReport(page).getByTestId('verdict-band')).toHaveText('Highly Recommended')
      await expect(nextStep(page)).toHaveText('The ratings indicate a strong fit for this occasion.')
      await expectNextStepWithVerdict(page)
      await expect(considerations(page)).toHaveText(['No significant concerns were identified in the available assessment.'])
      await expect(decisionReport(page).getByTestId('limitations-summary')).toHaveCount(0)
      await expect(decisionReport(page).getByTestId('verdict-cap-note')).toHaveCount(0)
      await expect(decisionReport(page).getByTestId('evidence-note')).toHaveCount(0)
      await expect(decisionReport(page).getByRole('note').filter({ hasText: 'Check this explanation.' })).toHaveCount(0)
    })
  })
}
