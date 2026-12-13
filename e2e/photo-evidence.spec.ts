import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/test'
import { ANALYZE_ENDPOINT, analyzeButton, decisionReport, expectNoHorizontalOverflow, fillAnalysisForm } from './support/journey'
import { PHOTO_CHECKS_VERSION, type PhotoBrightness } from '@/lib/constants/photoChecks'
import { computeVerdict } from '@/lib/services/analysisService'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { NO_LOW_BRIGHTNESS, NO_PHOTO_LIMITATION, NO_REPORTED_LIMITATION, OBSERVATIONS_NOT_AVAILABLE, PHOTO_EVIDENCE_CAVEAT } from '@/lib/services/photoEvidence'
import { NEXT_STEP_SENTENCES, outfitBrightnessStep } from '@/lib/services/reportSummary'
import type { EndpointMock, NetworkGuard } from './support/network'
import { completeScenario, type ScenarioRequest } from './support/scenarios'
import type { CompleteAnalysisResult, ImageLimitation, Observations } from '@/types/schema'

/**
 * R1. Photo evidence: what is known about the garment photos is stated apart from the verdict.
 *
 * Mock only. Every body is built here by the server's own buildCompleteAnalysisResult from the blocks of a fixture
 * that fixture-contract.spec.ts proves valid, with the application-derived photo checks added. No request leaves the
 * browser, and each report is answered by exactly one analysis request. Each scenario runs on a desktop and on a
 * phone-sized viewport.
 *
 * The verdict, the score and the ratings are the ones the ratings calculate to in every case: a dark photo lowers
 * nothing.
 */

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'phone', width: 375, height: 812 },
] as const

const OLD_UNQUALIFIED = 'You can move forward with this purchase with confidence.'
const PLAIN_POSITIVE = [NEXT_STEP_SENTENCES.highly_recommended, NEXT_STEP_SENTENCES.recommended]
const MEASURED_LINE = 'The garment photo has low measured brightness, which may make colour and garment details harder to assess.'

const checks = (...brightness: PhotoBrightness[]) => ({ version: PHOTO_CHECKS_VERSION, garment_images: brightness.map((value, index) => ({ image: index + 1, brightness: value })) })

function nextStep(page: Page): Locator {
  return decisionReport(page).getByTestId('verdict-text').locator('p')
}

function photoEvidence(page: Page): Locator {
  return decisionReport(page).getByTestId('photo-evidence')
}

function considerations(page: Page): Locator {
  return decisionReport(page).getByRole('region', { name: 'Things to consider', exact: true }).getByRole('listitem')
}

/** A body the server would build from a fixture's blocks, with other ratings, observations or photo checks. */
function build(base: CompleteAnalysisResult, options: { rating?: 'Good'; observations?: Observations; photoChecks?: unknown } = {}): CompleteAnalysisResult {
  const dimensions = options.rating
    ? (Object.fromEntries(Object.entries(base.dimensions).map(([key, value]) => [key, { ...value, rating: options.rating }])) as CompleteAnalysisResult['dimensions'])
    : base.dimensions
  return buildCompleteAnalysisResult(dimensions, base.shopping_advisor, {
    ...(base.garment_mode && base.garment_mode !== 'single' ? { garmentMode: base.garment_mode, outfitComponents: base.outfit_components } : {}),
    observations: options.observations ?? base.observations,
    evidence: base.evidence,
    occasionContext: base.occasion_context,
    photoChecks: options.photoChecks,
  })
}

function withLimits(observations: Observations | undefined, limits: ImageLimitation[][]): Observations {
  if (!observations || observations.availability !== 'available') throw new Error('the fixture has no observations')
  return { ...observations, images: observations.images.map((entry, index) => ({ ...entry, limits: limits[index] ?? [] })) }
}

/** Two views of one garment that the model reports as clearly seen: no limit, colour and garment observed, the same garment. */
function cleanViews(observations: Observations | undefined): Observations {
  const base = withLimits(observations, [[], []])
  return { ...base, images: base.images.map((entry) => ({ ...entry, identification: 'observed', colour_status: 'observed' })), views: { same_garment: 'yes' } }
}

async function showReport(page: Page, api: NetworkGuard, viewport: { width: number; height: number }, request: ScenarioRequest, body: unknown): Promise<EndpointMock> {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize(viewport)
  const mock = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: body })
  await fillAnalysisForm(page, request)
  await analyzeButton(page).click()
  await expect(decisionReport(page).getByTestId('verdict-band')).toBeVisible()
  return mock
}

/** The band and score shown are the ones the ratings calculate to: the photo evidence changed neither. */
async function expectVerdictAsCalculated(page: Page, body: CompleteAnalysisResult) {
  const verdict = computeVerdict(body.dimensions)
  expect({ overall_recommendation: body.overall_recommendation, verdict_score: body.verdict_score }).toEqual(verdict)
  const report = decisionReport(page)
  await expect(report.getByTestId('verdict-band')).toHaveText(verdict.overall_recommendation)
  await expect(report.getByRole('img', { name: `Calculated score ${verdict.verdict_score.toFixed(1)} out of 5, in the ${verdict.overall_recommendation} band` })).toBeVisible()
}

/** The note sits inside the verdict card, is fully visible there, and widens nothing. */
async function expectNoteInsideVerdictCard(page: Page) {
  const note = photoEvidence(page)
  await expect(note).toBeVisible()
  await expect(note.getByText('Photo evidence', { exact: true })).toBeVisible()
  await expect(note.getByText(PHOTO_EVIDENCE_CAVEAT)).toBeVisible()
  const header = await decisionReport(page).locator('header').boundingBox()
  const box = await note.boundingBox()
  if (!header || !box) throw new Error('the verdict card or the photo-evidence note has no layout box')
  expect(box.x).toBeGreaterThanOrEqual(header.x - 0.5)
  expect(box.x + box.width).toBeLessThanOrEqual(header.x + header.width + 0.5)
  expect(box.y).toBeGreaterThanOrEqual(header.y - 0.5)
  expect(box.y + box.height).toBeLessThanOrEqual(header.y + header.height + 0.5)
  // Nothing in the note is cut off.
  expect(await note.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  await expectNoHorizontalOverflow(page)
}

for (const viewport of VIEWPORTS) {
  test.describe(`on a ${viewport.name} (${viewport.width}px)`, () => {
    test('Highly Recommended with a low measured brightness: the verdict stands and the next step is qualified', async ({ page, api }) => {
      const { request, body: base } = completeScenario('single-garment-clean')
      const body = build(base, { photoChecks: checks('low') })
      const mock = await showReport(page, api, viewport, request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(decisionReport(page).getByTestId('verdict-band')).toHaveText('Highly Recommended')
      await expect(nextStep(page)).toHaveText(NEXT_STEP_SENTENCES.low_measured_brightness)
      await expectNoteInsideVerdictCard(page)
      await expect(photoEvidence(page)).toHaveAttribute('data-basis', 'measured')
      await expect(photoEvidence(page).getByText('Measured by the application: the garment photo has low brightness.')).toBeVisible()
      await expect(considerations(page)).toHaveText([MEASURED_LINE])
      for (const sentence of [OLD_UNQUALIFIED, ...PLAIN_POSITIVE, 'No significant concerns were identified in the available assessment.']) await expect(decisionReport(page).getByText(sentence)).toHaveCount(0)
      // The model reported no limit, so the model's own limitations section stays out: the measurement is not shown as its observation.
      await expect(decisionReport(page).getByTestId('limitations-summary')).toHaveCount(0)
      // One analysis request, no retry and no second analysis.
      expect(mock.callCount).toBe(1)
    })

    test('Recommended with a low measured brightness is qualified in the same way', async ({ page, api }) => {
      const { request, body: base } = completeScenario('single-garment-clean')
      const body = build(base, { rating: 'Good', photoChecks: checks('low') })
      await showReport(page, api, viewport, request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(decisionReport(page).getByTestId('verdict-band')).toHaveText('Recommended')
      await expect(nextStep(page)).toHaveText(NEXT_STEP_SENTENCES.low_measured_brightness)
      await expectNoteInsideVerdictCard(page)
      await expect(considerations(page)).toContainText([MEASURED_LINE])
    })

    test('measured without a warning and nothing reported: the note says both, and claims no more', async ({ page, api }) => {
      const { request, body: base } = completeScenario('single-garment-clean')
      const body = build(base, { photoChecks: checks('not_low') })
      const mock = await showReport(page, api, viewport, request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(nextStep(page)).toHaveText(NEXT_STEP_SENTENCES.highly_recommended)
      await expectNoteInsideVerdictCard(page)
      await expect(photoEvidence(page)).toHaveAttribute('data-basis', 'none')
      await expect(photoEvidence(page).getByText('No low-brightness warning was triggered, and the model reported no photo limitations.')).toBeVisible()
      await expect(photoEvidence(page).getByText('The application measures brightness only; other limits are reported by the model. Neither is a check of overall photo quality, and neither changes the ratings or the verdict.')).toBeVisible()
      await expect(photoEvidence(page)).not.toContainText(/verified|high quality|good photo|No specific photo limitation/i)
      await expect(considerations(page)).toHaveText(['No significant concerns were identified in the available assessment.'])
      await expect(decisionReport(page).getByText(OLD_UNQUALIFIED)).toHaveCount(0)
      expect(mock.callCount).toBe(1)
    })

    test('a limit the model reported is stated as reported, and the measurement is not claimed', async ({ page, api }) => {
      const { request, body: base } = completeScenario('single-garment-limited-flagged')
      const body = build(base, { photoChecks: checks('not_low') })
      await showReport(page, api, viewport, request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(nextStep(page)).toHaveText(NEXT_STEP_SENTENCES.limited_photo_evidence)
      await expectNoteInsideVerdictCard(page)
      await expect(photoEvidence(page)).toHaveAttribute('data-basis', 'reported')
      await expect(photoEvidence(page)).toContainText('Reported by the model: strong shadows; partly out of frame; blurred')
      await expect(photoEvidence(page)).not.toContainText('Measured by the application')
      // The existing sections are as they were.
      await expect(decisionReport(page).getByTestId('limitations-summary')).toHaveCount(1)
    })

    test('measured and reported together: two sources in the note, one line in the considerations', async ({ page, api }) => {
      const { request, body: base } = completeScenario('single-garment-clean')
      const body = build(base, { observations: withLimits(base.observations, [['lighting']]), photoChecks: checks('low') })
      await showReport(page, api, viewport, request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(nextStep(page)).toHaveText(NEXT_STEP_SENTENCES.limited_photo_evidence)
      await expectNoteInsideVerdictCard(page)
      await expect(photoEvidence(page)).toHaveAttribute('data-basis', 'both')
      await expect(photoEvidence(page).getByText('Measured by the application: the garment photo has low brightness.')).toBeVisible()
      await expect(photoEvidence(page).getByText('Reported by the model: lighting may affect the colours.')).toBeVisible()
      await expect(considerations(page).filter({ hasText: 'The garment photo limits this assessment: lighting may affect the colours.' })).toHaveCount(1)
      await expect(decisionReport(page).getByText(MEASURED_LINE)).toHaveCount(0)
    })

    test('measurement unavailable: the report says so and is otherwise the unqualified positive one', async ({ page, api }) => {
      const { request, body: base } = completeScenario('single-garment-clean')
      const body = build(base, { photoChecks: checks('unavailable') })
      await showReport(page, api, viewport, request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(nextStep(page)).toHaveText(NEXT_STEP_SENTENCES.highly_recommended)
      await expectNoteInsideVerdictCard(page)
      await expect(photoEvidence(page).getByText('Brightness could not be measured for the garment photo.')).toBeVisible()
      await expect(photoEvidence(page).getByText(NO_REPORTED_LIMITATION)).toBeVisible()
      // A measurement that failed is not shown as a check that passed.
      await expect(photoEvidence(page).getByText(NO_PHOTO_LIMITATION)).toHaveCount(0)
      await expect(photoEvidence(page)).not.toContainText('No low-brightness warning')
    })

    test('model observations unavailable: the measurement is stated and nothing is claimed for the model', async ({ page, api }) => {
      const { request, body: base } = completeScenario('single-garment-clean')
      const body = build(base, { observations: { availability: 'unavailable', images: [] } as unknown as Observations, photoChecks: checks('not_low') })
      await showReport(page, api, viewport, request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(nextStep(page)).toHaveText(NEXT_STEP_SENTENCES.details_unavailable)
      await expectNoteInsideVerdictCard(page)
      await expect(photoEvidence(page).getByText(NO_LOW_BRIGHTNESS, { exact: true })).toBeVisible()
      await expect(photoEvidence(page).getByText(OBSERVATIONS_NOT_AVAILABLE)).toBeVisible()
      await expect(photoEvidence(page)).not.toContainText('model reported no')
    })

    test('several views with one dark view: that view is named and the others are not implied', async ({ page, api }) => {
      const views = completeScenario('garment-views-differences')
      const clean = completeScenario('single-garment-clean')
      const twoViews = cleanViews(views.body.observations)
      const body = buildCompleteAnalysisResult(clean.body.dimensions, clean.body.shopping_advisor, { garmentMode: 'same_garment_views', observations: twoViews, evidence: clean.body.evidence, occasionContext: clean.body.occasion_context, photoChecks: checks('not_low', 'low') })
      await showReport(page, api, viewport, views.request, body)

      await expectVerdictAsCalculated(page, body)
      // One dark view among usable views does not qualify the next step.
      await expect(nextStep(page)).toHaveText(NEXT_STEP_SENTENCES.highly_recommended)
      await expectNoteInsideVerdictCard(page)
      await expect(photoEvidence(page).getByText('Measured by the application: view 2 has low brightness.')).toBeVisible()
      await expect(photoEvidence(page)).not.toContainText(/view 1|views 1/)
      await expect(considerations(page)).toHaveText(['View 2 has low measured brightness, which may make colour and garment details harder to assess.'])
    })

    test('every view dark: the positive next step is qualified', async ({ page, api }) => {
      const views = completeScenario('garment-views-differences')
      const clean = completeScenario('single-garment-clean')
      const twoViews = cleanViews(views.body.observations)
      const body = buildCompleteAnalysisResult(clean.body.dimensions, clean.body.shopping_advisor, { garmentMode: 'same_garment_views', observations: twoViews, evidence: clean.body.evidence, occasionContext: clean.body.occasion_context, photoChecks: checks('low', 'low') })
      const mock = await showReport(page, api, viewport, views.request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(nextStep(page)).toHaveText(NEXT_STEP_SENTENCES.low_measured_brightness)
      await expectNoteInsideVerdictCard(page)
      await expect(photoEvidence(page).getByText('Measured by the application: views 1 and 2 have low brightness.')).toBeVisible()
      await expect(considerations(page)).toHaveText(['Views 1 and 2 have low measured brightness, which may make colour and garment details harder to assess.'])
      expect(mock.callCount).toBe(1)
    })

    test('every view dark with a conflict between the views: the conflict keeps precedence', async ({ page, api }) => {
      const views = completeScenario('garment-views-different-items')
      const body = build(views.body, { photoChecks: checks('low', 'low') })
      await showReport(page, api, viewport, views.request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(nextStep(page)).toHaveText(NEXT_STEP_SENTENCES.views_different)
      await expectNoteInsideVerdictCard(page)
      await expect(photoEvidence(page).getByText('Measured by the application: views 1 and 2 have low brightness.')).toBeVisible()
      await expect(considerations(page).first()).toContainText('The photos appear to show different garments')
      await expect(considerations(page).filter({ hasText: 'Views 1 and 2 have low measured brightness' })).toHaveCount(1)
    })

    test('an outfit with one dark item: the item is named beside the limit the model reported for another', async ({ page, api }) => {
      const outfit = completeScenario('outfit-items-contributions')
      const body = build(outfit.body, { photoChecks: checks('not_low', 'low', 'not_low') })
      await showReport(page, api, viewport, outfit.request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(decisionReport(page).getByTestId('verdict-band')).toHaveText('Recommended')
      // An outfit item has no other photo: the next step advises checking that item, and names no other.
      await expect(nextStep(page)).toHaveText('The ratings are positive, but low brightness was measured for Item 2; check that item with a clearer photo before purchasing.')
      await expectNoteInsideVerdictCard(page)
      await expect(photoEvidence(page)).toHaveAttribute('data-basis', 'both')
      await expect(photoEvidence(page).getByText('Measured by the application: item 2 has low brightness.')).toBeVisible()
      await expect(photoEvidence(page).getByText('Reported by the model: partly out of frame (item 3).')).toBeVisible()
      await expect(considerations(page).filter({ hasText: 'Item 2 has low measured brightness, which may make colour and garment details harder to assess.' })).toHaveCount(1)
      await expect(decisionReport(page).getByText(/Items? 1 (has|and)/)).toHaveCount(0)
    })

    for (const [label, brightness, items, noteText] of [
      ['several items dark', ['low', 'not_low', 'low'], [1, 3], 'Measured by the application: items 1 and 3 have low brightness.'],
      ['every item dark', ['low', 'low', 'low'], [1, 2, 3], 'Measured by the application: items 1, 2 and 3 have low brightness.'],
    ] as const) {
      test(`an outfit with ${label}: each is named in the next step and in the note`, async ({ page, api }) => {
        const outfit = completeScenario('outfit-items-contributions')
        const body = build(outfit.body, { observations: withLimits(outfit.body.observations, [[], [], []]), photoChecks: checks(...brightness) })
        const mock = await showReport(page, api, viewport, outfit.request, body)

        await expectVerdictAsCalculated(page, body)
        await expect(nextStep(page)).toHaveText(outfitBrightnessStep(items))
        await expectNoteInsideVerdictCard(page)
        await expect(photoEvidence(page).getByText(noteText)).toBeVisible()
        expect(mock.callCount).toBe(1)
      })
    }

    test('an outfit with a dark item under Consider Alternatives keeps the band\'s own next step', async ({ page, api }) => {
      const outfit = completeScenario('outfit-items-contributions')
      const dimensions = { ...outfit.body.dimensions, formality: { ...outfit.body.dimensions.formality, rating: 'Poor' } } as CompleteAnalysisResult['dimensions']
      const withFormalityPoor = { ...outfit.body, dimensions }
      const body = build(withFormalityPoor, { photoChecks: checks('not_low', 'low', 'not_low') })
      await showReport(page, api, viewport, outfit.request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(decisionReport(page).getByTestId('verdict-band')).toHaveText('Consider Alternatives')
      await expect(nextStep(page)).toHaveText('Formality is rated Poor. Compare this with a few alternatives before purchasing.')
      await expect(nextStep(page)).not.toContainText('brightness')
      await expect(photoEvidence(page).getByText('Measured by the application: item 2 has low brightness.')).toBeVisible()
    })

    test('a Not Recommended result keeps its own next step with a dark photo', async ({ page, api }) => {
      const { request, body: base } = completeScenario('single-garment-clean')
      const dimensions = { ...base.dimensions, occasion: { ...base.dimensions.occasion, rating: 'Poor' }, formality: { ...base.dimensions.formality, rating: 'Poor' } } as CompleteAnalysisResult['dimensions']
      const body = buildCompleteAnalysisResult(dimensions, base.shopping_advisor, { observations: base.observations, evidence: base.evidence, occasionContext: base.occasion_context, photoChecks: checks('low') })
      await showReport(page, api, viewport, request, body)

      await expectVerdictAsCalculated(page, body)
      await expect(decisionReport(page).getByTestId('verdict-band')).toHaveText('Not Recommended')
      await expect(nextStep(page)).toHaveText(NEXT_STEP_SENTENCES.not_recommended)
      await expectNoteInsideVerdictCard(page)
      await expect(photoEvidence(page)).toHaveAttribute('data-basis', 'measured')
    })

    for (const legacy of ['legacy-analysis-output-1', 'legacy-analysis-output-3', 'single-garment-full'] as const) {
      test(`a response without photo checks (${legacy}) shows no photo-evidence note and renders as before`, async ({ page, api }) => {
        const { request, body } = completeScenario(legacy)
        await showReport(page, api, viewport, request, body)

        await expectVerdictAsCalculated(page, body)
        await expect(photoEvidence(page)).toHaveCount(0)
        await expect(nextStep(page)).toHaveText(body.next_step)
        await expectNoHorizontalOverflow(page)
      })
    }

    for (const [label, malformed] of [
      ['an unknown version', { version: 'photo-checks/9', garment_images: [{ image: 1, brightness: 'low' }] }],
      ['an unknown value', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'pitch black' }] }],
      ['a string', 'low'],
      ['null', null],
      ['two entries for one garment photo', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'low' }, { image: 2, brightness: 'low' }] }],
      ['a photo numbered from 2', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 2, brightness: 'low' }] }],
    ] as const) {
      test(`malformed photo checks (${label}) are left out: the report is shown, without the note`, async ({ page, api }) => {
        const { request, body: base } = completeScenario('single-garment-clean')
        const mock = await showReport(page, api, viewport, request, { ...base, photo_checks: malformed })

        await expectVerdictAsCalculated(page, base)
        await expect(photoEvidence(page)).toHaveCount(0)
        await expect(nextStep(page)).toHaveText(base.next_step)
        await expect(considerations(page)).toHaveText(base.things_to_consider)
        expect(mock.callCount).toBe(1)
      })
    }
  })
}
