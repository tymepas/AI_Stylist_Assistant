import { expect, test } from './support/test'
import { ANALYZE_ENDPOINT, analyzeButton, decisionReport, expectNoHorizontalOverflow, fillAnalysisForm, runAnalysis } from './support/journey'
import { completeScenario } from './support/scenarios'

/**
 * I. Saved summaries: opt-in, local to this browser, listed in History, and
 * deletable one at a time or all at once. A summary keeps fixed fields only.
 *
 * Every analysis here is answered by a fixture; the network policy blocks
 * anything else, so no test can reach a model.
 */

/**
 * The first client-side navigation to a route makes the dev server compile it, which can take
 * longer than the default assertion timeout while other workers run. Page loads already allow 60 s.
 */
const ROUTE_COMPILE = { timeout: 45_000 }

test.describe('saved summaries', () => {
  test('are off by default: a report offers to save, and History lists what was saved', async ({ page, api }) => {
    await runAnalysis(page, api, completeScenario('single-garment-full'))
    const panel = decisionReport(page).getByTestId('save-summary')
    await expect(panel).toContainText('Keep a summary of this decision?')
    expect(await page.evaluate(() => window.localStorage.getItem('verdict_saved_summaries'))).toBeNull()

    await panel.getByRole('button', { name: 'Save summary' }).click()
    await expect(panel).toContainText('Summary saved on this device')

    // Only fixed fields are stored: no photo data, no report text.
    const stored = (await page.evaluate(() => window.localStorage.getItem('verdict_saved_summaries'))) as string
    expect(stored).toContain('"verdict":"Highly Recommended"')
    expect(stored).not.toMatch(/data:image|blob:|base64|notched lapel|structured blazer/i)

    await panel.getByRole('link', { name: 'View saved summaries' }).click()
    await expect(page.getByRole('heading', { level: 2, name: 'Saved summaries' })).toBeVisible(ROUTE_COMPILE)
    const card = page.getByRole('article', { name: 'Saved summary: Highly Recommended for Corporate Interview' })
    await expect(card).toContainText('4.9')
    await expect(card.getByRole('list', { name: 'The six ratings' }).getByRole('listitem')).toHaveCount(6)

    // The dashboard shows it instead of the examples.
    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Dashboard', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Your recent decisions' })).toBeVisible(ROUTE_COMPILE)
    await expect(page.getByRole('list', { name: 'Example reports, not your data' })).toHaveCount(0)
  })

  test('save automatically once turned on, and can be deleted one at a time or all at once', async ({ page, api }) => {
    await page.goto('/dashboard/history')
    await expect(page.getByRole('heading', { level: 2, name: 'No saved analyses' })).toBeVisible()
    const toggle = page.getByRole('switch', { name: 'Save summaries automatically' })
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')

    for (const name of ['single-garment-full', 'outfit-items-contributions'] as const) {
      // Style preferences picked in one analysis are remembered; start each one without them.
      await page.evaluate(() => window.localStorage.removeItem('verdict_style_profile'))
      await runAnalysis(page, api, completeScenario(name))
      await expect(decisionReport(page).getByTestId('save-summary')).toContainText('Saved automatically because you turned on saved summaries.')
    }

    await page.goto('/dashboard/history')
    await expect(page.getByRole('heading', { name: '2 saved summaries' })).toBeVisible()
    await page.getByRole('button', { name: /^Delete the summary for Office Work, saved / }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete summary' }).click()
    await expect(page.getByRole('heading', { name: '1 saved summary' })).toBeVisible()

    await page.getByRole('button', { name: 'Delete all' }).click()
    await expect(page.getByRole('alertdialog', { name: 'Delete all saved summaries?' })).toBeVisible()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete all' }).click()
    await expect(page.getByRole('heading', { level: 2, name: 'No saved analyses' })).toBeVisible()

    // Turning automatic saving off keeps the choice for the next analysis.
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await page.evaluate(() => window.localStorage.removeItem('verdict_style_profile'))
    await runAnalysis(page, api, completeScenario('single-garment-full'))
    await expect(decisionReport(page).getByTestId('save-summary')).toContainText('Keep a summary of this decision?')
  })

  test('a failed analysis saves nothing, even with automatic saving on', async ({ page, api }) => {
    await page.goto('/dashboard/history')
    await page.getByRole('switch', { name: 'Save summaries automatically' }).click()
    const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: { status: 'complete' } })
    await fillAnalysisForm(page, completeScenario('single-garment-full').request)
    await analyzeButton(page).click()
    await expect(page.getByRole('alert').filter({ hasText: 'We received an unexpected response.' })).toBeVisible()
    expect(await page.evaluate(() => window.localStorage.getItem('verdict_saved_summaries'))).toBeNull()
    expect(analyze.callCount).toBe(1)
  })
})

test.describe('saved summary cards fit their space', () => {
  /**
   * Regression: at 1024 px History shows two cards per row in a narrow column, and each card split
   * its six ratings into two columns. A row such as "Style preference match … Unable to Evaluate"
   * could not shrink, so the rating stuck out of its card and the page scrolled sideways by 18 px.
   * The stored summaries are synthetic and use the longest verdict and rating labels.
   */
  const RATINGS = { occasion: 'Excellent', color: 'Unable to Evaluate', formality: 'Good', seasonality: 'Fair', style: 'Excellent', style_preference_match: 'Unable to Evaluate' }
  const SUMMARIES = ['Corporate Interview', 'Office Work', 'Wedding Guest'].map((occasion, index) => ({
    id: `regression-card-${index}`,
    savedAt: new Date(Date.UTC(2026, 10, 20, 9) - index * 3_600_000).toISOString(),
    occasion,
    garmentMode: 'same_garment_views',
    verdict: 'Consider Alternatives',
    score: 2.8,
    ratings: RATINGS,
  }))

  for (const width of [320, 1024, 1280]) {
    test(`at ${width}px, History cards and their rating rows stay inside the page and the card`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/dashboard/history')
      await page.evaluate((summaries) => window.localStorage.setItem('verdict_saved_summaries', JSON.stringify({ version: 1, summaries })), SUMMARIES)
      await page.reload()
      await expect(page.getByRole('heading', { name: '3 saved summaries' })).toBeVisible()
      await expectNoHorizontalOverflow(page)

      const outside = await page.evaluate(() => [...document.querySelectorAll('article[aria-label^="Saved summary"]')].flatMap((card) => {
        const box = card.getBoundingClientRect()
        return [...card.querySelectorAll('li, li *')].filter((element) => {
          const inner = element.getBoundingClientRect()
          return inner.width > 0 && (inner.left < box.left - 0.5 || inner.right > box.right + 0.5)
        }).map((element) => (element.textContent ?? '').trim().slice(0, 40))
      }))
      expect(outside, 'rating rows that stick out of their saved-summary card').toEqual([])
    })
  }
})
