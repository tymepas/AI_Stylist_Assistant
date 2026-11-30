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

    // A closed list in five groups: there is no free-text occasion to get wrong.
    await occasionSelect(page).click()
    const list = page.getByRole('listbox')
    await expect(list.getByRole('group')).toHaveCount(5)
    await expect(list.getByRole('option')).toHaveCount(32)
    await expect(list.getByRole('option', { name: 'Black Tie Event', exact: true })).toBeVisible()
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
   * KNOWN ISSUE, recorded here as it behaves today. It is not the behaviour the app should keep.
   *
   * The page checks only the `status` of a response. A body that says "complete" but is not a
   * complete result is handed to the report, which throws while rendering. The dashboard's
   * error page catches that, so nothing false is shown and the page is not blank. But the
   * message is the generic one, and "Try Again" starts the form again without the photos and
   * choices, unlike every other failure in this file.
   *
   * The API cannot send such a body itself: it validates and assembles every complete result
   * (see fixture-contract.spec.ts). It would take a proxy, a version mismatch during a
   * deployment, or a future bug.
   *
   * When the page validates the result before showing it, this test must change to expect the
   * "unexpected response" message with the form kept, and the console error allowance below
   * must be removed. It is the only place in the suite that accepts an application error.
   */
  test('a "complete" result without its ratings reaches the error page and the form starts over (known issue)', async ({ page, api, consoleErrors }) => {
    test.info().annotations.push({
      type: 'known issue',
      description: 'A malformed "complete" response is not validated by the page: the report throws, the dashboard error page catches it, and the form is reset.',
    })
    // The one application error this suite accepts: React reporting that the error page caught the report's failure.
    consoleErrors.expect(/The above error occurred in the <DecisionReport> component\. It was handled by the <ErrorBoundaryHandler> error boundary/)
    api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: { status: 'complete' } })
    await fillAnalysisForm(page, REQUEST)
    await analyzeButton(page).click()

    // Safe: no verdict is shown, the page is not blank, and the navigation still works.
    const error = errorState(page, 'Something went wrong')
    await expect(error).toContainText('This page could not be shown. Try again. If it keeps happening, reload the page.')
    await expect(decisionReport(page)).toBeHidden()
    await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Dashboard', exact: true })).toBeVisible()

    // Recoverable, but at a cost: the form starts again from the first step and the photo is gone.
    await error.getByRole('button', { name: 'Try Again' }).click()
    await expect(page.getByRole('heading', { name: STEP_HEADING.photo })).toBeVisible()
    await expect(page.getByRole('img', { name: 'Current Photo preview' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
  })
})
