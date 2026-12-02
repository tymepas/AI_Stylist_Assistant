import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/test'
import { decisionReport, expectNoHorizontalOverflow, runAnalysis } from './support/journey'
import { completeScenario } from './support/scenarios'

/**
 * H. Layout.
 *
 * - Navigation order: Style profile comes before New analysis.
 * - Wide screens are used by grids and side-by-side panels, and no page can be
 *   scrolled sideways at any of the widths the redesign was checked at.
 * - The Shopping Advisor lays out one suggestion as a wide card and several as a grid.
 *
 * Every analysis here is answered by a fixture; the network policy blocks
 * anything else, so no test can reach a model.
 */

const WIDTHS = [320, 375, 390, 430, 768, 1024, 1280, 1440, 1536, 1920, 2560]

/**
 * The first client-side navigation to a route makes the dev server compile it, which can take
 * longer than the default assertion timeout while other workers run. Page loads already allow 60 s.
 */
const ROUTE_COMPILE = { timeout: 45_000 }

async function box(locator: Locator) {
  const value = await locator.boundingBox()
  if (!value) throw new Error('element has no layout box')
  return value
}

/** Sets the width and switches entrance animations off, so positions are measured at rest. */
/**
 * Fails when a grid's columns are wider than the grid itself. That happens when an implicit `auto`
 * column grows to a child's min-content width (for example a `truncate` row) instead of letting the
 * child shrink. The overflow may still fit inside the page padding, so the page-width check alone can
 * miss it on one platform and catch it on another where text renders a few pixels wider.
 */
async function expectNoOversizedGrids(page: Page) {
  const oversized = await page.evaluate(() => [...document.querySelectorAll('*')].flatMap((element) => {
    const style = getComputedStyle(element)
    if (style.display !== 'grid') return []
    const grid = element as HTMLElement
    const inner = grid.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    const tracks = style.gridTemplateColumns.split(' ').filter((value) => value.endsWith('px')).map(parseFloat)
    const used = tracks.reduce((sum, value) => sum + value, 0) + Math.max(0, tracks.length - 1) * (parseFloat(style.columnGap) || 0)
    return used > inner + 0.5 ? [`${grid.className.toString().slice(0, 80)}: columns ${Math.round(used)}px in ${Math.round(inner)}px`] : []
  }))
  expect(oversized, 'grids whose columns are wider than the grid').toEqual([])
}

async function atWidth(page: Page, width: number) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width, height: 1000 })
}

test.describe('navigation', () => {
  test('lists Style profile before New analysis, and both lead to their pages', async ({ page }) => {
    await page.goto('/dashboard')
    // The profile summary is rendered once React runs; links navigate client-side from then on.
    await expect(page.getByText('0 of 4 sections added')).toBeVisible()
    const navigation = page.getByRole('navigation', { name: 'Primary' })
    await expect(navigation.getByRole('link')).toHaveText(['Dashboard', /^Style profile/, 'New analysis', 'History', 'Settings'])

    await navigation.getByRole('link', { name: 'Style profile', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'What you like to wear' })).toBeVisible(ROUTE_COMPILE)
    await expect(navigation.getByRole('link', { name: 'Style profile', exact: true })).toHaveAttribute('aria-current', 'page')

    // The profile is optional: New analysis opens straight away without one.
    await navigation.getByRole('link', { name: 'New analysis', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Should you buy it?' })).toBeVisible(ROUTE_COMPILE)
    await expect(page.getByRole('button', { name: 'Choose from gallery' })).toBeVisible()
  })

  test('can be used with the keyboard alone', async ({ page }) => {
    await page.goto('/dashboard')
    await expect(page.getByText('0 of 4 sections added')).toBeVisible()
    const navigation = page.getByRole('navigation', { name: 'Primary' })
    await navigation.getByRole('link', { name: 'Dashboard', exact: true }).focus()
    await page.keyboard.press('Tab')
    await expect(navigation.getByRole('link', { name: 'Style profile', exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(navigation.getByRole('link', { name: 'New analysis', exact: true })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/dashboard/analysis', ROUTE_COMPILE)
  })
})

test.describe('no page scrolls sideways', () => {
  for (const width of WIDTHS) {
    test(`at ${width}px`, async ({ page }) => {
      await atWidth(page, width)
      for (const path of ['/', '/dashboard', '/dashboard/profile', '/dashboard/history', '/dashboard/settings', '/dashboard/analysis']) {
        await page.goto(path)
        await expect(page.getByRole('heading').first()).toBeVisible()
        await expectNoHorizontalOverflow(page)
        await expectNoOversizedGrids(page)
      }
    })
  }
})

test.describe('the decision report uses the width it has', () => {
  test('on a wide screen the verdict sits beside the occasion, and ratings form a grid', async ({ page, api }) => {
    await atWidth(page, 1440)
    await runAnalysis(page, api, completeScenario('single-garment-full'))
    const report = decisionReport(page)
    await expect(report.getByRole('heading', { level: 2, name: 'Highly Recommended' })).toBeVisible()

    const verdict = await box(report.getByTestId('verdict-band'))
    const occasion = await box(report.getByTestId('occasion-context'))
    expect(occasion.x).toBeGreaterThan(verdict.x + verdict.width)
    expect(Math.abs(occasion.y - verdict.y)).toBeLessThan(200)

    const cards = report.getByRole('region', { name: 'The six ratings' }).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 4 }) })
    const [first, second] = [await box(cards.nth(0)), await box(cards.nth(1))]
    expect(second.y).toBe(first.y)
    expect(second.x).toBeGreaterThan(first.x)

    // The report spans most of the content area instead of a narrow centre column.
    const main = await box(page.getByRole('main'))
    const article = await box(report)
    expect(article.width / main.width).toBeGreaterThan(0.85)
    await expectNoHorizontalOverflow(page)
  })

  test('at 1920px and above the six ratings sit three to a row, and an ultrawide screen does not stretch them', async ({ page, api }) => {
    await atWidth(page, 1920)
    await runAnalysis(page, api, completeScenario('single-garment-full'))
    const report = decisionReport(page)
    const cards = report.getByRole('region', { name: 'The six ratings' }).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 4 }) })
    const tops = await Promise.all([0, 1, 2, 3].map(async (index) => (await box(cards.nth(index))).y))
    expect(tops[1]).toBe(tops[0])
    expect(tops[2]).toBe(tops[0])
    expect(tops[3]).toBeGreaterThan(tops[0])

    await atWidth(page, 2560)
    const article = await box(report)
    expect(article.width).toBeLessThanOrEqual(1640)
    await expectNoHorizontalOverflow(page)
  })

  test('on a phone every section is one column and nothing overflows', async ({ page, api }) => {
    await atWidth(page, 390)
    await runAnalysis(page, api, completeScenario('single-garment-limited-flagged'))
    const report = decisionReport(page)
    await expect(report.getByRole('heading', { level: 2, name: 'Recommended', exact: true })).toBeVisible()
    const cards = report.getByRole('region', { name: 'The six ratings' }).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 4 }) })
    expect((await box(cards.nth(1))).y).toBeGreaterThan((await box(cards.nth(0))).y)
    await expectNoHorizontalOverflow(page)
  })
})

test.describe('Shopping Advisor layout', () => {
  test('one suggestion is a single wide card, not a narrow column', async ({ page, api }) => {
    await atWidth(page, 1440)
    await runAnalysis(page, api, completeScenario('legacy-analysis-output-1'))
    const advisor = decisionReport(page).getByRole('region', { name: 'Shopping Advisor', exact: true })
    const card = advisor.getByRole('article')
    await expect(card).toHaveCount(1)
    expect((await box(card)).width / (await box(advisor)).width).toBeGreaterThan(0.95)
    await expect(card.getByRole('link')).toHaveCount(3)
    await expect(advisor).toContainText("Retailer buttons open a search on that retailer's site.")
  })

  test('three suggestions sit side by side on a wide screen', async ({ page, api }) => {
    await atWidth(page, 1440)
    await runAnalysis(page, api, completeScenario('single-garment-full'))
    const cards = decisionReport(page).getByRole('region', { name: 'Shopping Advisor', exact: true }).getByRole('article')
    await expect(cards).toHaveCount(3)
    const tops = await Promise.all([0, 1, 2].map(async (index) => (await box(cards.nth(index))).y))
    expect(new Set(tops).size).toBe(1)
  })
})
