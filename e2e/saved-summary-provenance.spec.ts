import type { Page } from '@playwright/test'
import { expect, test } from './support/test'
import {
  ANALYZE_ENDPOINT,
  addGarmentPhotos,
  analyzeButton,
  chooseOccasion,
  continueTo,
  decisionReport,
  expectNoHorizontalOverflow,
  runAnalysis,
  STEP_HEADING,
} from './support/journey'
import { completeScenario } from './support/scenarios'

/**
 * Saved-summary provenance (engineering backlog item A2): a saved summary keeps
 * where its analysis came from (`analysisMode`, storage version 2), a stored
 * version-1 document is still listed (as unknown) and is rewritten only by a
 * save or delete, and an unsupported version is never written over.
 *
 * Every analysis is answered by the fail-closed mock layer (support/network.ts).
 * The `openai` responses are browser fixtures with that header; no request reaches
 * the API route or a model. Stored documents are synthetic.
 */

const KEY = 'verdict_saved_summaries'
const AUTO_KEY = 'verdict_saved_summaries_auto'
const MOCK = { 'X-Verdict-Analysis-Mode': 'mock' }
const OPENAI = { 'X-Verdict-Analysis-Mode': 'openai' }
const ROUTE_COMPILE = { timeout: 45_000 }

const RATINGS = { occasion: 'Good', color: 'Good', formality: 'Excellent', seasonality: 'Fair', style: 'Good', style_preference_match: 'Unable to Evaluate' }
/** Two stored version-1 entries (PR #26 format: seven fields, no source), one of them without a score. */
const LEGACY = [
  { id: 'legacy-summary-0001', savedAt: '2026-11-20T09:00:00.000Z', occasion: 'Office Work', garmentMode: 'single', verdict: 'Recommended', score: 3.8, ratings: RATINGS },
  { id: 'legacy-summary-0002', savedAt: '2026-11-19T09:00:00.000Z', occasion: 'Wedding Guest', garmentMode: 'outfit_items', verdict: 'Consider Alternatives', score: null, ratings: RATINGS },
]

const readStored = (page: Page) => page.evaluate((key) => window.localStorage.getItem(key), KEY)

/** Stores a raw document for this origin, then reloads so the page reads it as a returning visitor would. */
async function seed(page: Page, path: string, raw: string, autoSave = false) {
  await page.goto(path)
  await page.evaluate(([key, value, autoKey, auto]) => {
    window.localStorage.setItem(key as string, value as string)
    if (auto) window.localStorage.setItem(autoKey as string, 'true')
  }, [KEY, raw, AUTO_KEY, autoSave])
  await page.reload()
}

const historyCards = (page: Page) => page.getByRole('region', { name: /^[0-9]+ saved summar/ }).getByRole('article')
const sourceOf = (page: Page, name: string) => page.getByRole('article', { name: new RegExp(name) }).getByTestId('summary-source')

async function openHistory(page: Page, count: number) {
  await page.goto('/dashboard/history')
  await expect(page.getByRole('heading', { name: count === 1 ? '1 saved summary' : `${count} saved summaries` })).toBeVisible(ROUTE_COMPILE)
}

/** From a report, "Compare Another Outfit" keeps the photo and the mode; this analyses a new garment. */
async function compareWith(page: Page, api: Parameters<typeof runAnalysis>[1], body: unknown, headers?: Record<string, string>) {
  await decisionReport(page).getByRole('button', { name: 'Compare Another Outfit' }).click()
  await addGarmentPhotos(page, 'single', 1)
  await continueTo(page, STEP_HEADING.occasion)
  await chooseOccasion(page, 'Corporate Interview')
  await continueTo(page, STEP_HEADING.preferences)
  await continueTo(page, STEP_HEADING.review)
  api.mock('POST', ANALYZE_ENDPOINT, { status: 200, json: body, headers })
  await analyzeButton(page).click()
  await expect(decisionReport(page)).toBeVisible()
}

test('1, 2. a stored version-1 document is listed with every summary as unknown, and opening History does not rewrite it', async ({ page }) => {
  const raw = JSON.stringify({ version: 1, summaries: LEGACY })
  await seed(page, '/dashboard/history', raw)
  await expect(page.getByRole('heading', { name: '2 saved summaries' })).toBeVisible(ROUTE_COMPILE)

  await expect(historyCards(page)).toHaveCount(2)
  for (const card of await historyCards(page).all()) {
    await expect(card.getByTestId('summary-source')).toHaveAttribute('data-analysis-mode', 'unknown')
    await expect(card.getByTestId('summary-source')).toContainText('Analysis source unknown')
  }
  await expect(page.getByRole('article', { name: /Consider Alternatives for Wedding Guest/ })).toContainText('No score')

  // Reading wrote nothing: History, a reload and the Dashboard all leave the stored text as it was.
  expect(await readStored(page)).toBe(raw)
  await page.reload()
  await expect(page.getByRole('heading', { name: '2 saved summaries' })).toBeVisible(ROUTE_COMPILE)
  await page.goto('/dashboard')
  await expect(page.getByRole('list', { name: 'Your saved summaries' })).toBeVisible(ROUTE_COMPILE)
  expect(await readStored(page)).toBe(raw)
})

for (const [label, headers, mode, text] of [
  ['a mock report', MOCK, 'mock', 'Mock exampleNo photo was analysed.'],
  ['an OpenAI-labelled report', OPENAI, 'openai', 'OpenAI analysis'],
  ['a report without the header', undefined, 'unknown', 'Analysis source unknownThe original execution mode is unavailable.'],
] as const) {
  test(`3-5, 8. ${label} saved by hand is stored as ${mode} and labelled in History and on the Dashboard, also after a reload`, async ({ page, api }) => {
    await runAnalysis(page, api, completeScenario('single-garment-full'), { headers })
    const panel = decisionReport(page).getByTestId('save-summary')
    await panel.getByRole('button', { name: 'Save summary' }).click()
    await expect(panel).toContainText('Summary saved on this device')

    const stored = JSON.parse((await readStored(page)) as string)
    expect(stored.version).toBe(2)
    expect(stored.summaries.map((entry: { analysisMode: string }) => entry.analysisMode)).toEqual([mode])

    await openHistory(page, 1)
    await expect(sourceOf(page, 'Highly Recommended for Corporate Interview')).toHaveText(text)
    await page.reload()
    await expect(sourceOf(page, 'Highly Recommended for Corporate Interview')).toHaveText(text)

    await page.goto('/dashboard')
    const dashboardCard = page.getByRole('list', { name: 'Your saved summaries' }).getByRole('article')
    await expect(dashboardCard).toHaveCount(1, ROUTE_COMPILE)
    await expect(dashboardCard.getByTestId('summary-source')).toHaveAttribute('data-analysis-mode', mode)
    await expect(dashboardCard).toContainText('4.9')
  })
}

test('6, 9. automatic saving keeps each report its own source: mock, then a compared openai report', async ({ page, api }) => {
  await page.goto('/dashboard/history')
  await page.evaluate((key) => window.localStorage.setItem(key, 'true'), AUTO_KEY)
  await runAnalysis(page, api, completeScenario('single-garment-full'), { headers: MOCK })
  await expect(decisionReport(page).getByTestId('save-summary')).toContainText('Saved automatically')

  await compareWith(page, api, completeScenario('legacy-analysis-output-3').body, OPENAI)
  await expect(decisionReport(page).getByTestId('save-summary')).toContainText('Saved automatically')

  const stored = JSON.parse((await readStored(page)) as string)
  expect(stored.version).toBe(2)
  // Newest first: the compared report, then the first one. Neither took the other's source.
  expect(stored.summaries.map((entry: { analysisMode: string; verdict: string }) => [entry.verdict, entry.analysisMode])).toEqual([
    ['Recommended', 'openai'],
    ['Highly Recommended', 'mock'],
  ])
})

test('7. saving a new summary stores version 2 and keeps every legacy summary exactly, marked unknown', async ({ page, api }) => {
  await seed(page, '/dashboard/history', JSON.stringify({ version: 1, summaries: LEGACY }))
  await expect(page.getByRole('heading', { name: '2 saved summaries' })).toBeVisible(ROUTE_COMPILE)

  await runAnalysis(page, api, completeScenario('single-garment-full'), { headers: MOCK })
  await decisionReport(page).getByTestId('save-summary').getByRole('button', { name: 'Save summary' }).click()
  await expect(decisionReport(page).getByTestId('save-summary')).toContainText('Summary saved on this device')

  const stored = JSON.parse((await readStored(page)) as string)
  expect(stored.version).toBe(2)
  expect(stored.summaries).toHaveLength(3)
  expect(stored.summaries[0]).toMatchObject({ verdict: 'Highly Recommended', analysisMode: 'mock' })
  expect(stored.summaries.slice(1)).toEqual(LEGACY.map((entry) => ({ ...entry, analysisMode: 'unknown' })))

  await openHistory(page, 3)
  await expect(sourceOf(page, 'Recommended for Office Work')).toHaveAttribute('data-analysis-mode', 'unknown')
  await expect(sourceOf(page, 'Highly Recommended for Corporate Interview')).toHaveAttribute('data-analysis-mode', 'mock')
})

test('10, 11. turning automatic saving off keeps earlier summaries; deleting one and then all still asks first', async ({ page }) => {
  const raw = JSON.stringify({ version: 2, summaries: [
    { ...LEGACY[0], id: 'v2-mock-0001', analysisMode: 'mock' },
    { ...LEGACY[1], id: 'v2-openai-0001', analysisMode: 'openai' },
  ] })
  await seed(page, '/dashboard/history', raw, true)
  await expect(page.getByRole('heading', { name: '2 saved summaries' })).toBeVisible(ROUTE_COMPILE)

  await page.getByRole('switch', { name: 'Save summaries automatically' }).click()
  await expect(page.getByRole('switch', { name: 'Save summaries automatically' })).toHaveAttribute('aria-checked', 'false')
  expect(await readStored(page)).toBe(raw)

  await page.getByRole('button', { name: /^Delete the summary for Office Work, saved / }).click()
  await page.getByRole('alertdialog', { name: 'Delete this summary?' }).getByRole('button', { name: 'Delete summary' }).click()
  await expect(page.getByRole('heading', { name: '1 saved summary' })).toBeVisible()
  const afterDelete = JSON.parse((await readStored(page)) as string)
  expect(afterDelete.summaries.map((entry: { id: string; analysisMode: string }) => [entry.id, entry.analysisMode])).toEqual([['v2-openai-0001', 'openai']])

  await page.getByRole('button', { name: 'Delete all' }).click()
  await page.getByRole('alertdialog', { name: 'Delete all saved summaries?' }).getByRole('button', { name: 'Delete all' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'No saved analyses' })).toBeVisible()
  expect(await readStored(page)).toBeNull()
})

test('12. a document of a newer, unsupported version is never written over', async ({ page, api }) => {
  const raw = JSON.stringify({ version: 3, summaries: [{ id: 'future-0001', anything: 'from a newer build' }] })
  await seed(page, '/dashboard/history', raw, true)
  await expect(page.getByTestId('history-unreadable')).toBeVisible(ROUTE_COMPILE)

  await runAnalysis(page, api, completeScenario('single-garment-full'), { headers: MOCK })
  await expect(decisionReport(page).getByTestId('save-summary')).toContainText('could not be read, so nothing was changed')
  expect(await readStored(page)).toBe(raw)
})

for (const [width, height] of [[320, 740], [375, 812], [1440, 900]] as const) {
  test(`13, 14. at ${width} x ${height}px every source label fits its card on History and the Dashboard, with no sideways scrolling`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const raw = JSON.stringify({ version: 2, summaries: [
      { ...LEGACY[0], id: 'layout-mock-0001', analysisMode: 'mock' },
      { ...LEGACY[1], id: 'layout-unknown-0001', analysisMode: 'unknown' },
      { ...LEGACY[0], id: 'layout-openai-0001', savedAt: '2026-11-18T09:00:00.000Z', analysisMode: 'openai' },
    ] })
    await seed(page, '/dashboard/history', raw)
    await expect(page.getByRole('heading', { name: '3 saved summaries' })).toBeVisible(ROUTE_COMPILE)

    for (const path of ['/dashboard/history', '/dashboard']) {
      if (path === '/dashboard') await page.goto(path)
      const cards = path === '/dashboard' ? page.getByRole('list', { name: 'Your saved summaries' }).getByRole('article') : historyCards(page)
      await expect(cards.first()).toBeVisible(ROUTE_COMPILE)
      for (const card of await cards.all()) {
        const [cardBox, labelBox] = [await card.boundingBox(), await card.getByTestId('summary-source').boundingBox()]
        expect(cardBox && labelBox).toBeTruthy()
        expect(labelBox!.x).toBeGreaterThanOrEqual(cardBox!.x)
        expect(labelBox!.x + labelBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 0.5)
        const clipped = await card.getByTestId('summary-source').evaluate((element) => [element, ...element.querySelectorAll('*')].some((child) => child.scrollWidth > child.clientWidth + 1))
        expect(clipped, `the source label is cut off on ${path}`).toBe(false)
      }
      await expectNoHorizontalOverflow(page)
    }
  })
}
