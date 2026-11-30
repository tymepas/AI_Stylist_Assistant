import { expect, test } from './support/test'
import {
  ANALYZE_ENDPOINT,
  STEP_HEADING,
  analyzeButton,
  decisionReport,
  errorState,
  fillAnalysisForm,
  loadingState,
  occasionSelect,
  runAnalysis,
} from './support/journey'
import { completeScenario } from './support/scenarios'

/**
 * C. Analysis flow: the complete journey from the first photo to the verdict,
 * with the analysis request answered from a fixture.
 */

test.describe('a successful analysis', () => {
  test('shows the loading state while the request is in flight, then the verdict', async ({ page, api }) => {
    const scenario = completeScenario('single-garment-full')
    // The response is held back, so the loading state can be looked at without sleeping.
    const analyze = await runAnalysis(page, api, scenario, { hold: true })

    await expect(loadingState(page)).toBeVisible()
    await expect(loadingState(page).getByText('Your photos were sent once.')).toBeVisible()
    await expect(loadingState(page).getByRole('listitem')).toHaveText([
      'Reading your photos',
      'Rating occasion and formality',
      'Rating color and season',
      'Checking your style preferences',
      'Calculating your verdict',
    ])
    await expect(decisionReport(page)).toBeHidden()

    analyze.release()

    await expect(decisionReport(page).getByRole('heading', { level: 2, name: 'Highly Recommended' })).toBeVisible()
    await expect(decisionReport(page).getByText('Your verdict for Corporate Interview')).toBeVisible()
    await expect(loadingState(page)).toBeHidden()
    expect(analyze.callCount).toBe(1)
  })

  test('sends one request with the prepared photos, the occasion, the mode and the saved context', async ({ page, api }) => {
    const scenario = completeScenario('single-garment-full')
    const analyze = await runAnalysis(page, api, scenario)
    await expect(decisionReport(page)).toBeVisible()

    expect(analyze.callCount).toBe(1)
    const [upload] = analyze.uploads

    expect(upload.fields.occasion).toBe('Corporate Interview')
    expect(upload.fields.garmentMode).toBe('single')
    // Picked on the preferences step; Style DNA was stored in the browser beforehand.
    expect(JSON.parse(upload.fields.styleProfile)).toEqual({ preferredStyles: ['Classic', 'Minimalist'], favoriteColors: ['Navy'], occasionPreferences: [] })
    expect(JSON.parse(upload.fields.aiStyleProfile)).toMatchObject({ schema_version: '1.0', status: 'complete' })

    // The files are the browser-prepared JPEGs under generic names, never the originals:
    // the garment was chosen as a PNG called garment-jacket.png.
    expect(upload.files.map(({ field, filename, contentType }) => ({ field, filename, contentType }))).toEqual([
      { field: 'photo', filename: 'photo.jpg', contentType: 'image/jpeg' },
      { field: 'garment', filename: 'garment.jpg', contentType: 'image/jpeg' },
    ])
    for (const file of upload.files) {
      expect([...file.bytes.subarray(0, 3)], `${file.field} starts with the JPEG signature`).toEqual([0xff, 0xd8, 0xff])
    }
  })

  test('sends every garment photo of a multi-photo analysis, in order', async ({ page, api }) => {
    const scenario = completeScenario('outfit-items-contributions')
    const analyze = await runAnalysis(page, api, scenario)
    await expect(decisionReport(page)).toBeVisible()

    const [upload] = analyze.uploads
    expect(upload.fields.garmentMode).toBe('outfit_items')
    expect(upload.files.map((file) => `${file.field}:${file.filename}`)).toEqual([
      'photo:photo.jpg',
      'garment:garment-1.jpg',
      'garment:garment-2.jpg',
      'garment:garment-3.jpg',
    ])
  })
})

test.describe('the review step', () => {
  test('summarises what will be sent and sends nothing until Analyze is pressed', async ({ page, api }) => {
    const scenario = completeScenario('garment-views-differences')
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: scenario.status, json: scenario.body })
    await fillAnalysisForm(page, scenario.request)

    await expect(page.getByText('Nothing has been sent yet.')).toBeVisible()
    await expect(page.getByRole('img', { name: 'Your photo, as it will be sent' })).toBeVisible()
    await expect(page.getByRole('img', { name: 'Garment view 1, as it will be sent' })).toBeVisible()
    await expect(page.getByRole('img', { name: 'Garment view 2, as it will be sent' })).toBeVisible()
    await expect(page.getByText('Views of one garment · 2 photos')).toBeVisible()
    await expect(page.getByText('Dinner Date', { exact: true })).toBeVisible()
    await expect(page.getByText('None added. The style preference dimension will say so.')).toBeVisible()
    await expect(page.getByText('Style DNA: not added (optional)')).toBeVisible()
    expect(analyze.callCount).toBe(0)

    await analyzeButton(page).click()
    await expect(decisionReport(page)).toBeVisible()
    expect(analyze.callCount).toBe(1)
  })

  test('lets the occasion be changed before sending', async ({ page, api }) => {
    const scenario = completeScenario('single-garment-limited-flagged')
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: scenario.status, json: scenario.body })
    await fillAnalysisForm(page, { ...scenario.request, occasion: 'Coffee Date' })

    await page.getByRole('button', { name: 'Change the occasion' }).click()
    await expect(page.getByRole('heading', { name: STEP_HEADING.occasion })).toBeVisible()
    await expect(occasionSelect(page)).toHaveText('Coffee Date')

    await occasionSelect(page).click()
    await page.getByRole('option', { name: 'Wedding Guest', exact: true }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('heading', { name: STEP_HEADING.review })).toBeVisible()

    await analyzeButton(page).click()
    await expect(decisionReport(page)).toBeVisible()
    expect(analyze.uploads[0].fields.occasion).toBe('Wedding Guest')
  })
})

test.describe('after the verdict', () => {
  test('"Compare Another Outfit" keeps the personal photo and asks for a new garment and occasion', async ({ page, api }) => {
    await runAnalysis(page, api, completeScenario('single-garment-full'))
    await decisionReport(page).getByRole('button', { name: 'Compare Another Outfit' }).click()

    await expect(page.getByRole('heading', { name: 'Add the garment' })).toBeVisible()
    await expect(page.getByRole('img', { name: 'Clothing Image preview' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()

    await page.getByRole('button', { name: 'Back' }).click()
    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page.getByRole('img', { name: 'Current Photo preview' })).toBeVisible()
  })

  test('"Start New Analysis" clears everything', async ({ page, api }) => {
    await runAnalysis(page, api, completeScenario('single-garment-full'))
    await decisionReport(page).getByRole('button', { name: 'Start New Analysis' }).click()

    await expect(page.getByRole('heading', { name: STEP_HEADING.photo })).toBeVisible()
    await expect(page.getByRole('img', { name: 'Current Photo preview' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
    await expect(errorState(page, 'Missing Information')).toBeHidden()
  })
})
