import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/test'
import { ANALYZE_ENDPOINT, analyzeButton, decisionReport, expectNoHorizontalOverflow, fillAnalysisForm } from './support/journey'
import { occasionContextOf } from '@/lib/constants/occasionProfiles'
import { computeVerdict } from '@/lib/services/analysisService'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { buildVisualEvidence } from '@/lib/services/visualEvidenceService'
import type { NetworkGuard } from './support/network'
import { completeScenario } from './support/scenarios'
import type { CompleteAnalysisResult } from '@/types/schema'

/**
 * Stage 3C-1: a photo of several items keeps its advice when the observations were refused.
 *
 * Mock only. Each body is built here by the server's own buildVisualEvidence and
 * buildCompleteAnalysisResult from a synthetic observation block, exactly as the route builds it. No request
 * leaves the browser. The refused block is never shown: the report says the photo details are unavailable and,
 * as a possibility, that the photo may contain several items. Validated observations keep the existing wording.
 */

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'phone', width: 375, height: 812 },
] as const

const SEVERAL_LINE = 'The garment photo shows several items, so the ratings may describe only one of them. To rate items together, use "Items of one outfit" with one photo per item.'
const RECOVERED_LINE = 'The garment photo may contain several items, so the ratings may not describe every item shown. To rate items together, use "Items of one outfit" with one photo per item.'
const UNAVAILABLE_LINE = 'The photo observations and the evidence behind the ratings are not available for this result. The ratings stand as given, but they could not be checked against what was seen in the photos.'
const REFUSED_NAME = 'Shirt and trousers'

const { request, body: fixture } = completeScenario('single-garment-limited-flagged')

/** One photo of a shirt and trousers. `consistent: false` is the description the validator refuses. */
function rawObservations(consistent: boolean) {
  return {
    images: [{
      image: 1,
      garment: consistent ? 'Shirt' : REFUSED_NAME,
      category: consistent ? 'top' : 'unclear',
      identification: 'observed',
      colours: { dominant: ['blue', 'beige'], secondary: [] },
      colour_status: 'observed',
      pattern: 'solid',
      details: ['Button-down collar', 'Long sleeves'],
      limits: ['several_items'],
    }],
  }
}

function build(consistent: boolean): CompleteAnalysisResult {
  const visual = buildVisualEvidence({ rawObservations: rawObservations(consistent), rawEvidence: undefined, dimensions: fixture.dimensions, garmentMode: 'single', garmentCount: 1, hasStyleDna: request.styleDna, styleProfile: request.stylePreferences })
  return buildCompleteAnalysisResult(fixture.dimensions, undefined, { observations: visual.observations, evidence: visual.evidence, severalItemsDeclaredIn: visual.severalItemsDeclaredIn, occasionContext: occasionContextOf(request.occasion) })
}

function considerations(page: Page): Locator {
  return decisionReport(page).getByRole('region', { name: 'Things to consider', exact: true }).getByRole('listitem')
}

async function showReport(page: Page, api: NetworkGuard, viewport: { width: number; height: number }, body: CompleteAnalysisResult) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize(viewport)
  api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: body })
  await fillAnalysisForm(page, request)
  await analyzeButton(page).click()
  await expect(decisionReport(page).getByTestId('verdict-band')).toBeVisible()
}

for (const viewport of VIEWPORTS) {
  test.describe(`on a ${viewport.name} (${viewport.width}px)`, () => {
    test('refused observations say the photo may contain several items, and show nothing from the refused block', async ({ page, api }) => {
      const body = build(false)
      // What the server built: the observations are refused and empty, and the signal is not part of the result.
      expect(body.observations).toEqual({ availability: 'unavailable', images: [] })
      expect(JSON.stringify(body)).not.toContain(REFUSED_NAME)
      expect(JSON.stringify(body)).not.toContain('severalItemsDeclaredIn')
      // The ratings and the verdict are those of the same result built without the signal.
      const plain = buildCompleteAnalysisResult(fixture.dimensions, undefined, { observations: body.observations, evidence: body.evidence, occasionContext: occasionContextOf(request.occasion) })
      expect({ ...body, things_to_consider: [] }).toEqual({ ...plain, things_to_consider: [] })
      expect(body.things_to_consider.filter((line) => line !== RECOVERED_LINE)).toEqual(plain.things_to_consider)
      expect(body.things_to_consider).not.toContain(SEVERAL_LINE)

      await showReport(page, api, viewport, body)
      const verdict = computeVerdict(body.dimensions)
      await expect(decisionReport(page).getByTestId('verdict-band')).toHaveText(verdict.overall_recommendation)
      await expect(considerations(page).filter({ hasText: 'may contain several items' })).toHaveText([RECOVERED_LINE])
      await expect(considerations(page).filter({ hasText: 'shows several items' })).toHaveCount(0)
      await expect(considerations(page).filter({ hasText: 'are not available for this result' })).toHaveText([UNAVAILABLE_LINE])
      await expect(decisionReport(page).getByText(REFUSED_NAME)).toHaveCount(0)
      await expect(decisionReport(page).getByText('Button-down collar')).toHaveCount(0)
      await expectNoHorizontalOverflow(page)
    })

    test('valid several-items observations keep their line exactly as before', async ({ page, api }) => {
      const body = build(true)
      expect(body.observations?.availability).toBe('available')
      expect(body.things_to_consider.filter((line) => line === SEVERAL_LINE)).toHaveLength(1)
      expect(body.things_to_consider).not.toContain(UNAVAILABLE_LINE)

      await showReport(page, api, viewport, body)
      await expect(considerations(page).filter({ hasText: 'shows several items' })).toHaveText([SEVERAL_LINE])
      await expect(considerations(page).filter({ hasText: 'may contain several items' })).toHaveCount(0)
      await expect(considerations(page).filter({ hasText: 'are not available for this result' })).toHaveCount(0)
      await expectNoHorizontalOverflow(page)
    })
  })
}
