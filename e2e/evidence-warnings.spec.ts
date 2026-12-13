import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/test'
import { ANALYZE_ENDPOINT, analyzeButton, decisionReport, expectNoHorizontalOverflow, fillAnalysisForm } from './support/journey'
import { computeVerdict } from '@/lib/services/analysisService'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import type { CompleteAnalysisResult } from '@/types/schema'
import { completeScenario } from './support/scenarios'

/**
 * Stage 3B-4a: two advisory evidence warnings, shown beside the ratings they concern and in "Things to consider".
 *
 * Mock only. The body is a synthetic fixture that fixture-contract.spec.ts proves equal to what the server builds.
 * The warnings never change the band, the score, a rating or the next step; each is checked on a desktop and on a
 * phone-sized viewport.
 */

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'phone', width: 375, height: 812 },
] as const

const LIMIT_NOTE = 'It is rated Excellent although the garment photo is limited (blurred), so the details that decide it may not be fully visible. This is a possible evidence limitation, not a correction of the rating.'
const PHOTO_NOTE = 'It cites your personal photo where evidence from the garment photo is expected.'

function ratingRow(page: Page, label: string): Locator {
  return decisionReport(page).getByRole('region', { name: 'The six ratings', exact: true }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: label, exact: true }) })
}

for (const viewport of VIEWPORTS) {
  test.describe(`on a ${viewport.name} (${viewport.width}px)`, () => {
    test('an Excellent rating on a blurred photo, and evidence citing the personal photo, are flagged and change nothing else', async ({ page, api }) => {
      const { request, body } = completeScenario('single-garment-evidence-warnings')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.setViewportSize(viewport)
      api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: body })
      await fillAnalysisForm(page, request)
      await analyzeButton(page).click()
      const report = decisionReport(page)
      await expect(report.getByTestId('verdict-band')).toBeVisible()

      // The verdict is the one the ratings calculate to; the warnings did not touch it.
      const verdict = computeVerdict(body.dimensions)
      expect({ overall_recommendation: body.overall_recommendation, verdict_score: body.verdict_score }).toEqual(verdict)
      await expect(report.getByTestId('verdict-band')).toHaveText('Highly Recommended')
      await expect(report.getByRole('img', { name: `Calculated score ${verdict.verdict_score.toFixed(1)} out of 5, in the ${verdict.overall_recommendation} band` })).toBeVisible()
      // The positive band keeps the limited-evidence next step it already had; no confident wording is shown.
      await expect(report.getByTestId('verdict-text').locator('p')).toHaveText('The ratings are positive, but they rest on limited photo evidence; check the garment with clearer photos before purchasing.')
      await expect(report.getByText('The ratings indicate a strong fit for this occasion.')).toHaveCount(0)

      // Beside the ratings: one note per rating card, the rating itself shown as given.
      await expect(ratingRow(page, 'Occasion fit').getByRole('note')).toHaveText(`Check this explanation. ${LIMIT_NOTE} The rating itself is shown as given.`)
      await expect(ratingRow(page, 'Formality').getByRole('note')).toHaveText(`Check this explanation. ${LIMIT_NOTE} ${PHOTO_NOTE} The rating itself is shown as given.`)
      await expect(ratingRow(page, 'Occasion fit')).toContainText('Excellent')
      await expect(ratingRow(page, 'Formality')).toContainText('Excellent')
      // Colour harmony may use the personal photo: no note there.
      await expect(ratingRow(page, 'Color harmony').getByRole('note')).toHaveCount(0)
      await expect(report.getByRole('note').filter({ hasText: 'Check this explanation.' })).toHaveCount(2)
      await expect(ratingRow(page, 'Formality').getByRole('note')).toBeVisible()

      // In "Things to consider": the Excellent ratings join the photo-limits line, and one line names the personal-photo citation.
      await expect(report.getByRole('region', { name: 'Things to consider', exact: true }).getByRole('listitem')).toHaveText([
        'The garment photo limits this assessment: blurred. Ratings limited by this: seasonality. Ratings potentially affected: occasion fit and formality. A clearer, more complete photo would give a firmer answer.',
        'Formality: this assessment cites your personal photo where evidence from the garment photo is expected, so check it against the garment photo before relying on that rating.',
      ])
      await expectNoHorizontalOverflow(page)
    })

    for (const band of ['Highly Recommended', 'Recommended'] as const) {
      test(`a ${band} result whose formality evidence cites the personal photo gets a qualified next step and nothing else changes`, async ({ page, api }) => {
        const clean = completeScenario('single-garment-clean')
        // The clean fixture's own blocks, with only formality's evidence also citing the personal photo; built by the server's builder.
        const dimensions = band === 'Highly Recommended' ? clean.body.dimensions : ({ ...clean.body.dimensions, occasion: { ...clean.body.dimensions.occasion, rating: 'Good' }, style_preference_match: { ...clean.body.dimensions.style_preference_match, rating: 'Good' } } as CompleteAnalysisResult['dimensions'])
        const evidence = clean.body.evidence && clean.body.evidence.availability !== 'unavailable'
          ? { ...clean.body.evidence, dimensions: { ...clean.body.evidence.dimensions, formality: { ...clean.body.evidence.dimensions.formality!, sources: [...clean.body.evidence.dimensions.formality!.sources, 'person_photo' as const] } } }
          : clean.body.evidence
        const body = buildCompleteAnalysisResult(dimensions, clean.body.shopping_advisor, { observations: clean.body.observations, evidence, occasionContext: clean.body.occasion_context })
        expect(body.overall_recommendation).toBe(band)
        expect(body.consistency?.flags).toEqual([{ dimension: 'formality', code: 'person_photo_cited' }])

        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.setViewportSize(viewport)
        api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: body })
        await fillAnalysisForm(page, clean.request)
        await analyzeButton(page).click()
        const report = decisionReport(page)
        await expect(report.getByTestId('verdict-band')).toHaveText(band)
        const verdict = computeVerdict(dimensions)
        await expect(report.getByRole('img', { name: `Calculated score ${verdict.verdict_score.toFixed(1)} out of 5, in the ${verdict.overall_recommendation} band` })).toBeVisible()
        // The qualified next step replaces the unqualified positive one; it does not say the rating is wrong.
        await expect(report.getByTestId('verdict-text').locator('p')).toHaveText('Some assessments cite your personal photo where garment-specific evidence is expected; check them against the garment photo before deciding.')
        for (const sentence of ['The ratings indicate a strong fit for this occasion.', 'The ratings indicate a good fit for this occasion; review the considerations before deciding.']) await expect(report.getByText(sentence)).toHaveCount(0)
        await expect(report.getByRole('region', { name: 'Things to consider', exact: true }).getByRole('listitem')).toHaveText([
          'Formality: this assessment cites your personal photo where evidence from the garment photo is expected, so check it against the garment photo before relying on that rating.',
        ])
        await expect(ratingRow(page, 'Formality').getByRole('note')).toHaveText(`Check this explanation. ${PHOTO_NOTE} The rating itself is shown as given.`)
        await expect(ratingRow(page, 'Formality')).toContainText(dimensions.formality.rating)
        await expectNoHorizontalOverflow(page)
      })
    }
  })
}
