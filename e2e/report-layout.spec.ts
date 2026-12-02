import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/test'
import { ANALYZE_ENDPOINT, analyzeButton, decisionReport, expectNoHorizontalOverflow, fillAnalysisForm } from './support/journey'
import { computeVerdict } from '@/lib/services/analysisService'
import { bandScenarioBody, VERDICT_BANDS } from './support/bandScenarios'
import { completeScenario } from './support/scenarios'

/**
 * J. Report layout under real geometry: the verdict heading against the
 * calculated score, and the parts of each rating card against each other.
 *
 * A page-wide overflow check cannot see one element running under another
 * inside a card, so these tests compare bounding boxes. Every band comes from
 * a consistent body (e2e/support/bandScenarios.ts): its band and score are what
 * computeVerdict gives for its ratings, as the server would send. No request
 * leaves the browser.
 */

type Box = { x: number; y: number; width: number; height: number }

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

function inside(inner: Box, outer: Box): boolean {
  return inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5
}

/** The box of the rendered text itself, not the block it sits in: a long word can run past its block. */
async function textBox(locator: Locator): Promise<Box> {
  return locator.evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const rect = range.getBoundingClientRect()
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  })
}

async function box(locator: Locator): Promise<Box> {
  const value = await locator.boundingBox()
  if (!value) throw new Error('element has no layout box')
  return value
}

async function runWith(page: Page, mock: (body: unknown) => void, width: number, body: object, request = completeScenario('single-garment-full').request) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width, height: 1000 })
  mock(body)
  await fillAnalysisForm(page, request)
  await analyzeButton(page).click()
  await expect(decisionReport(page).getByTestId('verdict-band')).toBeVisible()
}

async function expectVerdictClearOfScore(page: Page) {
  const report = decisionReport(page)
  const header = await box(report.locator('header'))
  const heading = await textBox(report.getByTestId('verdict-band'))
  const nextStep = await textBox(report.getByTestId('verdict-text').locator('p'))
  const score = await box(report.getByTestId('verdict-score'))
  expect(intersects(heading, score), `the verdict heading ${JSON.stringify(heading)} runs into the score ${JSON.stringify(score)}`).toBe(false)
  expect(intersects(nextStep, score), 'the next step runs into the score').toBe(false)
  expect(inside(heading, header), 'the verdict heading leaves its card').toBe(true)
  expect(inside(score, header), 'the score leaves its card').toBe(true)
}

test.describe('the verdict never runs into the calculated score', () => {
  const withContext = completeScenario('single-garment-full')
  const withoutContext = completeScenario('legacy-analysis-output-1')

  for (const width of [390, 1536, 2560]) {
    for (const band of VERDICT_BANDS) {
      test(`${band}, with occasion context, at ${width}px`, async ({ page, api }) => {
        const body = bandScenarioBody(withContext.body, band)
        const score = body.verdict_score
        await runWith(page, (json) => api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json }), width, body, withContext.request)
        await expect(decisionReport(page).getByRole('heading', { level: 2, name: band, exact: true })).toBeVisible()
        await expect(decisionReport(page).getByRole('img', { name: `Calculated score ${score.toFixed(1)} out of 5, in the ${band} band` })).toBeVisible()
        await expectVerdictClearOfScore(page)
        await expectNoHorizontalOverflow(page)
      })
    }
  }

  for (const width of [1280, 1920]) {
    for (const band of VERDICT_BANDS) {
      test(`${band}, without occasion context, at ${width}px`, async ({ page, api }) => {
        await runWith(page, (json) => api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json }), width, bandScenarioBody(withoutContext.body, band), withoutContext.request)
        await expect(decisionReport(page).getByTestId('occasion-context')).toHaveCount(0)
        await expectVerdictClearOfScore(page)
      })
    }
  }

  test('a long next step wraps beside or above the score without touching it', async ({ page, api }) => {
    const longStep = 'Compare this with a few alternatives before purchasing, paying particular attention to how the colour and the formality of the occasion work together on the day.'
    await runWith(page, (json) => api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json }), 1536, { ...bandScenarioBody(withContext.body, 'Consider Alternatives'), next_step: longStep }, withContext.request)
    await expect(decisionReport(page).getByText(longStep)).toBeVisible()
    await expectVerdictClearOfScore(page)
  })

  test('with nothing weighted rated, the no-score state takes the score panel and nothing overlaps', async ({ page, api }) => {
    const unrated = { rating: 'Unable to Evaluate', reason: 'The garment is not visible enough to judge.', confidence: 'Low' }
    const dimensions = Object.fromEntries(Object.keys(withContext.body.dimensions).map((key) => [key, unrated])) as unknown as typeof withContext.body.dimensions
    // The band and score are what the server sends when nothing weighted could be rated.
    const body = { ...withContext.body, dimensions, ...computeVerdict(dimensions) }
    await runWith(page, (json) => api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json }), 1536, body, withContext.request)
    const report = decisionReport(page)
    await expect(report.getByTestId('verdict-score')).toContainText('No score: nothing that counts towards the verdict could be evaluated.')
    await expect(report.getByRole('img', { name: /Calculated score/ })).toHaveCount(0)
    await expect(report.getByRole('note').filter({ hasText: 'Not enough to go on' })).toBeVisible()
    await expectVerdictClearOfScore(page)
  })
})

test.describe('the calculated score stays on one line', () => {
  for (const width of [320, 375, 390]) {
    test(`"2.3 of 5" does not wrap at ${width}px`, async ({ page, api }) => {
      const scenario = completeScenario('single-garment-full')
      const body = bandScenarioBody(scenario.body, 'Not Recommended')
      await runWith(page, (json) => api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json }), width, body, scenario.request)
      const value = decisionReport(page).getByTestId('score-value')
      // Measured in the display font: the narrower fallback font can hide the wrap.
      await page.evaluate(() => document.fonts.ready)
      await expect(value).toHaveText(`${body.verdict_score.toFixed(1)} of 5`)
      // The suffix (" of " and "5") stays on the number's line: all its fragments share one top and sit to the right of the number.
      const suffix = await value.evaluate((element) => {
        const number = element.firstElementChild as HTMLElement
        const range = document.createRange()
        range.setStartAfter(number)
        range.setEndAfter(element.lastChild as Node)
        const fragments = Array.from(range.getClientRects()).filter((rect) => rect.width > 0)
        const right = number.getBoundingClientRect().right
        return { lines: new Set(fragments.map((rect) => Math.round(rect.top))).size, besideNumber: fragments.every((rect) => rect.left >= right - 1) }
      })
      expect(suffix, 'the "of 5" suffix wrapped away from the score').toEqual({ lines: 1, besideNumber: true })
      // The accessible description is unchanged.
      await expect(decisionReport(page).getByRole('img', { name: `Calculated score ${body.verdict_score.toFixed(1)} out of 5, in the Not Recommended band` })).toBeVisible()
      expect(inside(await box(value), await box(decisionReport(page).getByTestId('verdict-score')))).toBe(true)
    })
  }
})

test.describe('rating cards keep their parts apart', () => {
  const scenario = completeScenario('single-garment-limited-flagged')

  for (const width of [375, 1440]) {
    test(`at ${width}px, with long explanations and evidence opened`, async ({ page, api }) => {
      const longReason = 'This explanation is deliberately long so that it has to wrap across several lines inside the card, and it mentions a fairly long, unbroken phrase such as wedding-guest-appropriate-tailoring to test wrapping.'
      const dimensions = Object.fromEntries(Object.entries(scenario.body.dimensions).map(([key, value]) => [key, { ...value, reason: longReason }]))
      await runWith(page, (json) => api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json }), width, { ...scenario.body, dimensions }, scenario.request)
      const cards = decisionReport(page).getByRole('region', { name: 'The six ratings' }).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 4 }) })
      await expect(cards).toHaveCount(6)

      for (let index = 0; index < 6; index += 1) {
        const card = cards.nth(index)
        const evidence = card.getByText('Why this rating')
        if (await evidence.count()) await evidence.click()
        const cardBox = await box(card)
        const rating = await box(card.getByText('Rating', { exact: true }).locator('..'))
        const confidence = await box(card.getByText('Model confidence', { exact: true }).locator('..'))
        const heading = await textBox(card.getByRole('heading', { level: 4 }))
        const reason = await box(card.getByText(longReason))
        expect(intersects(rating, confidence), `rating and confidence collide in card ${index + 1}`).toBe(false)
        for (const [name, part] of [['heading', heading], ['rating', rating], ['confidence', confidence], ['explanation', reason]] as const) {
          expect(inside(part, cardBox), `the ${name} of card ${index + 1} leaves its card`).toBe(true)
        }
        const opened = card.getByTestId('dimension-evidence')
        if (await opened.count()) expect(inside(await box(opened), cardBox), `the evidence of card ${index + 1} leaves its card`).toBe(true)
      }
      await expectNoHorizontalOverflow(page)
    })
  }
})
