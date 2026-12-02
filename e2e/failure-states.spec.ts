import { expect, test } from './support/test'
import { GARMENT_PHOTOS, PERSON_PHOTO } from './support/files'
import {
  ANALYZE_ENDPOINT,
  PERSONAL_PHOTO_LABEL,
  STEP_HEADING,
  addPhoto,
  analyzeButton,
  chooseGarmentMode,
  chooseOccasion,
  continueTo,
  decisionReport,
  errorState,
  fillAnalysisForm,
  occasionSelect,
  openAnalysis,
  runAnalysis,
} from './support/journey'
import { completeScenario, errorScenario, unableToAnalyzeScenario, type ErrorScenarioName } from './support/scenarios'

/**
 * F. Failure and validation: what the user sees when something is missing,
 * when the API refuses or fails, and when a response is not what it should be.
 *
 * Chromium logs a console error for every failed request. Tests that cause one
 * on purpose say so with `consoleErrors.expect`.
 */

const FAILED_REQUEST = /Failed to load resource/
const REQUEST = completeScenario('single-garment-limited-flagged').request

test.describe('the form does not let an incomplete analysis be sent', () => {
  test('each step waits for its input before Continue is enabled', async ({ page }) => {
    const continueButton = page.getByRole('button', { name: 'Continue' })
    await openAnalysis(page)

    // Missing personal photo.
    await expect(continueButton).toBeDisabled()
    await addPhoto(page, PERSONAL_PHOTO_LABEL, PERSON_PHOTO)
    await continueTo(page, STEP_HEADING.mode)

    // No garment mode chosen: it is never guessed.
    await expect(continueButton).toBeDisabled()
    await chooseGarmentMode(page, 'single')
    await continueTo(page, 'Add the garment')

    // Missing garment photo.
    await expect(continueButton).toBeDisabled()
    await addPhoto(page, 'Clothing Image', GARMENT_PHOTOS[0])
    await continueTo(page, STEP_HEADING.occasion)

    // Missing occasion.
    await expect(occasionSelect(page)).toHaveText('Select an occasion')
    await expect(continueButton).toBeDisabled()
    await chooseOccasion(page, 'Office Work')
    await expect(continueButton).toBeEnabled()
  })

  test('only the occasions the application offers can be chosen', async ({ page }) => {
    await openAnalysis(page)
    await addPhoto(page, PERSONAL_PHOTO_LABEL, PERSON_PHOTO)
    await continueTo(page, STEP_HEADING.mode)
    await chooseGarmentMode(page, 'single')
    await continueTo(page, 'Add the garment')
    await addPhoto(page, 'Clothing Image', GARMENT_PHOTOS[0])
    await continueTo(page, STEP_HEADING.occasion)

    // A closed list in five groups: the search narrows it, but there is no free-text occasion to get wrong.
    await occasionSelect(page).click()
    const list = page.getByRole('listbox')
    await expect(list.getByRole('group')).toHaveCount(5)
    await expect(list.getByRole('option')).toHaveCount(32)
    await list.getByRole('option', { name: 'Black Tie Event', exact: true }).scrollIntoViewIfNeeded()
    await expect(list.getByRole('option', { name: 'Black Tie Event', exact: true })).toBeVisible()

    // A search with no match offers nothing to pick, and pressing Enter selects nothing.
    await page.getByRole('combobox', { name: 'Search occasions' }).fill('my own event')
    await expect(list.getByRole('option')).toHaveCount(0)
    await expect(page.getByText('No occasion matches')).toBeVisible()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await expect(occasionSelect(page)).toHaveText('Select an occasion')
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
  })

  test('the occasion can be found by search and chosen with the keyboard alone', async ({ page, api }) => {
    const scenario = completeScenario('single-garment-limited-flagged')
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: scenario.status, json: scenario.body })
    await openAnalysis(page)
    await addPhoto(page, PERSONAL_PHOTO_LABEL, PERSON_PHOTO)
    await continueTo(page, STEP_HEADING.mode)
    await chooseGarmentMode(page, 'single')
    await continueTo(page, 'Add the garment')
    await addPhoto(page, 'Clothing Image', GARMENT_PHOTOS[0])
    await continueTo(page, STEP_HEADING.occasion)

    await occasionSelect(page).focus()
    await page.keyboard.press('Enter')
    const search = page.getByRole('combobox', { name: 'Search occasions' })
    await expect(search).toBeFocused()
    await page.keyboard.type('shaadi')
    await expect(page.getByRole('listbox').getByRole('option')).toHaveText(['Wedding Guest', 'Wedding Reception'])
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(occasionSelect(page)).toHaveText('Wedding Reception')
    await expect(page.getByRole('listbox')).toBeHidden()

    // An event without its own profile is named as such, not mapped onto a nearby occasion.
    await occasionSelect(page).click()
    await search.fill('sangeet')
    await expect(page.getByTestId('occasion-unsupported')).toContainText('Sangeet does not have its own occasion profile yet')
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(occasionSelect(page)).toHaveText('Wedding Reception')

    // A common choice is one tap, and the value sent is the canonical label.
    await page.getByRole('group', { name: 'Common choices' }).getByRole('button', { name: 'College', exact: true }).click()
    await expect(occasionSelect(page)).toHaveText('College')
    await continueTo(page, STEP_HEADING.preferences)
    await continueTo(page, STEP_HEADING.review)
    await analyzeButton(page).click()
    await expect(decisionReport(page)).toBeVisible()
    expect(analyze.uploads[0].fields.occasion).toBe('College')
  })

  test('removing the garment photo from the review step closes the way forward again', async ({ page, api }) => {
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: completeScenario('single-garment-limited-flagged').body })
    await fillAnalysisForm(page, REQUEST)

    await page.getByRole('button', { name: 'Change the garment photos' }).click()
    await page.getByRole('button', { name: 'Remove Clothing Image' }).click()
    // Continue is disabled again, so the review step and its Analyze button cannot be reached without a garment photo.
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
    await expect(analyzeButton(page)).toBeHidden()
    expect(analyze.callCount).toBe(0)
  })
})

test.describe('the API refuses or fails', () => {
  const CASES: Array<{ fixture: ErrorScenarioName; title: string; message?: string }> = [
    { fixture: 'error-missing-image', title: 'Missing Information' },
    { fixture: 'error-invalid-occasion', title: 'Invalid Upload' },
    { fixture: 'error-rate-limited', title: 'Please Wait' },
    { fixture: 'error-service-unavailable', title: 'Service Unavailable' },
    { fixture: 'error-model-invalid-response', title: 'Something Went Wrong' },
    { fixture: 'error-timeout', title: 'Taking Too Long' },
    // This response carries no message of its own, so the page uses its own wording.
    { fixture: 'error-internal', title: 'Something Went Wrong', message: 'Something went wrong on our side. Please try again.' },
  ]

  for (const { fixture, title, message } of CASES) {
    const scenario = errorScenario(fixture)

    test(`HTTP ${scenario.status} (${fixture}) is explained and nothing is retried`, async ({ page, api, consoleErrors }) => {
      consoleErrors.expect(FAILED_REQUEST)
      const analyze = await runAnalysis(page, api, scenario)

      const error = errorState(page, title)
      await expect(error).toBeVisible()
      await expect(error).toContainText(message ?? scenario.body.message ?? '')
      await expect(error).toContainText('Your photos and choices are still here.')
      await expect(decisionReport(page)).toBeHidden()

      // "Try Again" goes back to the review step with everything in place. It does not send anything itself.
      await error.getByRole('button', { name: 'Try Again' }).click()
      await expect(page.getByRole('heading', { name: STEP_HEADING.review })).toBeVisible()
      await expect(page.getByRole('img', { name: 'Your photo, as it will be sent' })).toBeVisible()
      await expect(page.getByRole('img', { name: 'Garment, as it will be sent' })).toBeVisible()
      await expect(analyzeButton(page)).toBeEnabled()
      // One attempt only: every attempt can be billable, so the user decides whether to make another.
      expect(analyze.callCount).toBe(1)
    })
  }

  test('a request rejected by the hosting platform as too large (HTTP 413) is explained without showing its body', async ({ page, api, consoleErrors }) => {
    consoleErrors.expect(FAILED_REQUEST)
    api.mock('POST', ANALYZE_ENDPOINT, { status: 413, text: 'Request Entity Too Large\n\nFUNCTION_PAYLOAD_TOO_LARGE', contentType: 'text/plain' })
    await fillAnalysisForm(page, REQUEST)
    await analyzeButton(page).click()

    const error = errorState(page, 'Photos Too Large')
    await expect(error).toContainText('Your photos are too large to send. Please choose smaller photos and try again.')
    await expect(page.getByText('FUNCTION_PAYLOAD_TOO_LARGE')).toHaveCount(0)
  })

  test('a dropped connection is explained', async ({ page, api, consoleErrors }) => {
    consoleErrors.expect(FAILED_REQUEST)
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { abort: true })
    await fillAnalysisForm(page, REQUEST)
    await analyzeButton(page).click()

    await expect(errorState(page, 'Connection Problem')).toContainText('We could not reach the analysis service. Please check your connection and try again.')
    expect(analyze.callCount).toBe(1)
  })

  test('being offline is noticed before anything is sent', async ({ page, api, context }) => {
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: completeScenario('single-garment-limited-flagged').body })
    await fillAnalysisForm(page, REQUEST)

    await context.setOffline(true)
    await analyzeButton(page).click()

    await expect(errorState(page, 'You Are Offline')).toContainText('You appear to be offline. Check your connection and try again.')
    expect(analyze.callCount).toBe(0)
  })

  test('an analysis can succeed on a second attempt', async ({ page, api, consoleErrors }) => {
    consoleErrors.expect(FAILED_REQUEST)
    const failed = await runAnalysis(page, api, errorScenario('error-model-invalid-response'))
    await errorState(page, 'Something Went Wrong').getByRole('button', { name: 'Try Again' }).click()
    await expect(page.getByRole('heading', { name: STEP_HEADING.review })).toBeVisible()

    const scenario = completeScenario('single-garment-limited-flagged')
    const succeeded = api.mock('POST', ANALYZE_ENDPOINT, { status: scenario.status, json: scenario.body })
    await analyzeButton(page).click()

    await expect(decisionReport(page).getByRole('heading', { level: 2, name: 'Recommended', exact: true })).toBeVisible()
    expect(failed.callCount).toBe(1)
    expect(succeeded.callCount).toBe(1)
  })
})

test.describe('the analysis could not be done', () => {
  test('an "unable to analyze" answer is shown with its reason and what to do next', async ({ page, api }) => {
    const scenario = unableToAnalyzeScenario()
    const analyze = await runAnalysis(page, api, scenario)

    const error = errorState(page, 'Unable to Analyze')
    await expect(error).toContainText(scenario.body.reason)
    await expect(error).toContainText(scenario.body.next_step)
    await expect(decisionReport(page)).toBeHidden()
    expect(analyze.callCount).toBe(1)
  })
})

test.describe('a response that is not what it should be', () => {
  const UNEXPECTED = 'We received an unexpected response. Please try again.'

  const MALFORMED: Array<{ title: string; reply: { status: number; json: unknown } | { status: number; text: string; contentType: string } }> = [
    { title: 'a body that is not JSON', reply: { status: 200, text: '<html><body>Bad gateway</body></html>', contentType: 'text/html' } },
    { title: 'an empty object', reply: { status: 200, json: {} } },
    { title: 'null', reply: { status: 200, json: null } },
    { title: 'an unknown status', reply: { status: 200, json: { status: 'pending', dimensions: {} } } },
    { title: 'a list instead of an object', reply: { status: 200, json: [completeScenario('single-garment-full').body] } },
  ]

  for (const { title, reply } of MALFORMED) {
    test(`${title} is reported as an unexpected response, never shown as a verdict`, async ({ page, api }) => {
      const analyze = api.mock('POST', ANALYZE_ENDPOINT, reply)
      await fillAnalysisForm(page, REQUEST)
      await analyzeButton(page).click()

      await expect(errorState(page, 'Something Went Wrong')).toContainText(UNEXPECTED)
      await expect(decisionReport(page)).toBeHidden()
      expect(analyze.callCount).toBe(1)
    })
  }

  /**
   * Regression: a body that says "complete" (or "unable_to_analyze") but is not a valid result.
   *
   * The page used to check only the `status`, so `{"status": "complete"}` reached the report, which
   * threw while rendering; the dashboard error page caught it and "Try Again" restarted the form
   * without the photos. The page now validates the whole result before showing it
   * (lib/services/analysisResponseValidation.ts). Such a body is an unexpected response like any
   * other: nothing false is shown, the inputs are kept, and nothing is sent again on its own.
   *
   * The API cannot send such a body itself (see fixture-contract.spec.ts); it would take a proxy, a
   * version mismatch during a deployment, or a future bug.
   */
  const complete = completeScenario('single-garment-limited-flagged').body as unknown as Record<string, unknown>
  const withoutRatings = { ...complete, dimensions: { ...(complete.dimensions as Record<string, unknown>), formality: undefined } }
  const MALFORMED_RESULTS: Array<{ title: string; json: unknown }> = [
    { title: 'a "complete" result with nothing else', json: { status: 'complete' } },
    { title: 'a "complete" result missing one of its six ratings', json: withoutRatings },
    { title: 'a "complete" result whose score is not a number', json: { ...complete, verdict_score: 'high' } },
    { title: 'an "unable to analyze" answer without its reason', json: { status: 'unable_to_analyze', confidence: 'Low', next_step: 'Try a clearer photo.' } },
  ]

  for (const { title, json } of MALFORMED_RESULTS) {
    test(`${title} is reported as unexpected, keeps every input and is not retried`, async ({ page, api }) => {
      const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json })
      await fillAnalysisForm(page, REQUEST)
      await analyzeButton(page).click()

      const error = errorState(page, 'Something Went Wrong')
      await expect(error).toContainText(UNEXPECTED)
      await expect(error).toContainText('Your photos and choices are still here.')
      await expect(decisionReport(page)).toBeHidden()
      // The dashboard error page is not involved: the page handled the response itself.
      await expect(errorState(page, 'Something went wrong')).toBeHidden()

      // "Try Again" returns to the review step with the photos, the garment and the occasion in place.
      await error.getByRole('button', { name: 'Try Again' }).click()
      await expect(page.getByRole('heading', { name: STEP_HEADING.review })).toBeVisible()
      await expect(page.getByRole('img', { name: 'Your photo, as it will be sent' })).toBeVisible()
      await expect(page.getByRole('img', { name: 'Garment, as it will be sent' })).toBeVisible()
      await expect(page.getByText(REQUEST.occasion, { exact: true })).toBeVisible()
      await expect(analyzeButton(page)).toBeEnabled()

      // No second request was made on the user's behalf. A short wait gives one the chance to appear: there is no event to wait for when nothing happens.
      await page.waitForTimeout(300)
      expect(analyze.callCount).toBe(1)
    })
  }

  test('a "complete" result with a malformed optional block is shown, with that block stated as unavailable', async ({ page, api }) => {
    const scenario = completeScenario('single-garment-full')
    const body = { ...scenario.body, observations: { availability: 'available', images: [{ image: 1, garment: 'blazer' }] }, shopping_advisor: { availability: 'available', recommendations: 'three' } }
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: body })
    await fillAnalysisForm(page, scenario.request)
    await analyzeButton(page).click()

    const report = decisionReport(page)
    await expect(report.getByRole('heading', { level: 2, name: 'Highly Recommended' })).toBeVisible()
    await expect(report.getByRole('img', { name: 'Calculated score 4.9 out of 5, in the Highly Recommended band' })).toBeVisible()
    await expect(report.getByTestId('observations-unavailable')).toBeVisible()
    await expect(report.getByTestId('shopping-advisor-unavailable')).toBeVisible()
    await expect(report.getByTestId('report-section-failed')).toHaveCount(0)
    expect(analyze.callCount).toBe(1)
  })
})
