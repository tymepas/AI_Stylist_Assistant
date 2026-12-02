import type { Locator, Page } from '@playwright/test'
import { computeVerdict } from '@/lib/services/analysisService'
import type { Dimensions } from '@/types/schema'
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

type SummaryRatings = Record<keyof Dimensions, 'Excellent' | 'Good' | 'Fair' | 'Poor' | 'Unable to Evaluate'>

/**
 * A synthetic stored summary whose verdict and score are what the application's own computeVerdict
 * gives for its six ratings, as a real saved summary would hold. Fails loudly if the ratings do not
 * produce the verdict the test needs, so no test shows a combination the app cannot produce.
 */
function consistentSummary(index: number, occasion: string, ratings: SummaryRatings, expected: string) {
  const dimensions = Object.fromEntries(Object.entries(ratings).map(([key, rating]) => [key, { rating, reason: 'Synthetic.', confidence: 'High' }])) as unknown as Dimensions
  const { overall_recommendation: verdict, verdict_score: score } = computeVerdict(dimensions)
  if (verdict !== expected) throw new Error(`these ratings calculate to ${verdict} ${score}, not ${expected}`)
  return {
    id: `synthetic-summary-${index}`,
    savedAt: new Date(Date.UTC(2026, 10, 20, 9) - index * 3_600_000).toISOString(),
    occasion,
    garmentMode: 'same_garment_views',
    verdict,
    score,
    ratings,
  }
}

/** The longest verdict ("Consider Alternatives", 3.4) with the longest rating label ("Unable to Evaluate") on long dimension names. */
const LONG_LABEL_RATINGS: SummaryRatings = { occasion: 'Fair', color: 'Unable to Evaluate', formality: 'Good', seasonality: 'Fair', style: 'Unable to Evaluate', style_preference_match: 'Unable to Evaluate' }
const LONG_LABEL_SUMMARIES = ['Corporate Interview', 'Office Work', 'Wedding Guest'].map((occasion, index) => consistentSummary(index, occasion, LONG_LABEL_RATINGS, 'Consider Alternatives'))

async function openHistoryWith(page: Page, summaries: unknown[]) {
  await page.goto('/dashboard/history')
  await page.evaluate((entries) => window.localStorage.setItem('verdict_saved_summaries', JSON.stringify({ version: 1, summaries: entries })), summaries)
  await page.reload()
  await expect(page.getByRole('heading', { name: `${summaries.length} saved summaries` })).toBeVisible()
}

/** Waits for web fonts and for every animation on the element to finish, so boxes are measured at rest. */
async function settled(locator: Locator) {
  await locator.evaluate(async (element) => {
    await document.fonts.ready
    await Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)))
  })
}

async function box(locator: Locator) {
  const value = await locator.boundingBox()
  if (!value) throw new Error('element has no layout box')
  return value
}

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
  // Internally consistent: the verdict and score are calculated from the ratings (see consistentSummary).
  for (const width of [320, 1024, 1280]) {
    test(`at ${width}px, History cards and their rating rows stay inside the page and the card`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.setViewportSize({ width, height: 900 })
      await openHistoryWith(page, LONG_LABEL_SUMMARIES)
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

test.describe('deletion dialogs fit the screen', () => {
  /**
   * Regression: the dialog was centred with translate(-50%, -50%), but its entrance animation also sets
   * `transform` and keeps its last frame, so once the animation ended the dialog's top-left corner sat at
   * the middle of the screen. On a 375 px phone half the dialog, and half of each button, was off-screen.
   * Fixed-position elements do not widen the page, so the page-width checks did not see it.
   *
   * Measured after fonts load and the entrance animation finishes, with motion on (the real animation)
   * and, at 375 px, with reduced motion.
   */
  const CASES = [
    { width: 320, height: 640, motion: 'no-preference' },
    { width: 375, height: 812, motion: 'no-preference' },
    { width: 375, height: 812, motion: 'reduce' },
    { width: 390, height: 844, motion: 'no-preference' },
    { width: 1440, height: 900, motion: 'no-preference' },
  ] as const
  const DIALOGS = [
    { kind: 'one summary', trigger: /^Delete the summary for Office Work, saved /, name: 'Delete this summary?', confirm: 'Delete summary' },
    { kind: 'all summaries', trigger: /^Delete all$/, name: 'Delete all saved summaries?', confirm: 'Delete all' },
  ] as const

  for (const { width, height, motion } of CASES) {
    for (const dialogCase of DIALOGS) {
      test(`deleting ${dialogCase.kind} at ${width} x ${height}px (motion: ${motion})`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: motion })
        await page.setViewportSize({ width, height })
        await openHistoryWith(page, LONG_LABEL_SUMMARIES)
        const trigger = page.getByRole('button', { name: dialogCase.trigger })

        // Opened twice: closing with Escape must leave it working, with focus back on the button that opened it.
        for (const round of [1, 2]) {
          await trigger.click()
          const dialog = page.getByRole('alertdialog', { name: dialogCase.name })
          await expect(dialog).toBeVisible()
          await settled(dialog)

          const frame = await box(dialog)
          const margin = Math.min(16, width * 0.04)
          expect(frame.x, 'left margin').toBeGreaterThanOrEqual(margin - 0.5)
          expect(frame.x + frame.width, 'right edge').toBeLessThanOrEqual(width - margin + 0.5)
          expect(frame.y, 'top edge').toBeGreaterThanOrEqual(0)
          expect(frame.y + frame.height, 'bottom edge').toBeLessThanOrEqual(height)
          // Centred: equal space on both sides.
          expect(Math.abs(frame.x - (width - frame.x - frame.width)), 'horizontal centring').toBeLessThanOrEqual(1)

          const cancel = dialog.getByRole('button', { name: 'Cancel' })
          const confirm = dialog.getByRole('button', { name: dialogCase.confirm, exact: true })
          await expect(cancel).toBeFocused()
          for (const button of [cancel, confirm]) {
            const area = await box(button)
            expect(area.x, 'button inside the dialog').toBeGreaterThanOrEqual(frame.x - 0.5)
            expect(area.x + area.width, 'button inside the dialog').toBeLessThanOrEqual(frame.x + frame.width + 0.5)
            expect(area.x + area.width, 'button inside the screen').toBeLessThanOrEqual(width)
            expect(area.y + area.height, 'button inside the screen').toBeLessThanOrEqual(height)
          }
          await expectNoHorizontalOverflow(page)

          // Keyboard: Tab stays inside the dialog, moving between its two buttons.
          await page.keyboard.press('Tab')
          await expect(confirm).toBeFocused()
          await page.keyboard.press('Tab')
          await expect(cancel).toBeFocused()

          await page.keyboard.press('Escape')
          await expect(dialog).toHaveCount(0)
          await expect(trigger, `focus returns to the opening button (round ${round})`).toBeFocused()
        }
        // Opening and cancelling deleted nothing.
        await expect(page.getByRole('heading', { name: '3 saved summaries' })).toBeVisible()
      })
    }
  }

  test('on a short screen the dialog stays inside it and both buttons can be reached', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 300 })
    await openHistoryWith(page, LONG_LABEL_SUMMARIES)
    await page.getByRole('button', { name: 'Delete all' }).click()
    const dialog = page.getByRole('alertdialog', { name: 'Delete all saved summaries?' })
    await settled(dialog)
    const frame = await box(dialog)
    expect(frame.y).toBeGreaterThanOrEqual(0)
    expect(frame.y + frame.height).toBeLessThanOrEqual(300)
    for (const name of ['Cancel', 'Delete all']) {
      const button = dialog.getByRole('button', { name, exact: true })
      await button.scrollIntoViewIfNeeded()
      const area = await box(button)
      expect(area.y).toBeGreaterThanOrEqual(frame.y - 0.5)
      expect(area.y + area.height).toBeLessThanOrEqual(frame.y + frame.height + 0.5)
    }
  })
})

test('the Settings "Manage saved summaries" button stays inside its card at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/dashboard/settings')
  const card = page.getByRole('region', { name: 'Saved summaries' })
  const link = card.getByRole('link', { name: /Manage saved summaries/ })
  await expect(link).toBeVisible()
  await settled(card)
  const outer = await box(card)
  const padding = await card.evaluate((element) => parseFloat(getComputedStyle(element).paddingRight))
  const inner = await box(link)
  expect(inner.x).toBeGreaterThanOrEqual(outer.x)
  expect(inner.x + inner.width, 'the button ends inside the card padding').toBeLessThanOrEqual(outer.x + outer.width - padding + 0.5)
  await expectNoHorizontalOverflow(page)
})
