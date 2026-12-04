import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/test'
import { GARMENT_PHOTOS, PERSON_PHOTO } from './support/files'
import {
  ANALYZE_ENDPOINT,
  PERSONAL_PHOTO_LABEL,
  STEP_HEADING,
  addPhoto,
  analyzeButton,
  chooseGarmentMode,
  continueTo,
  decisionReport,
  errorState,
  expectNoHorizontalOverflow,
  fillAnalysisForm,
  occasionSelect,
  openAnalysis,
  photoSlot,
  runAnalysis,
} from './support/journey'
import { completeScenario, errorScenario } from './support/scenarios'

/**
 * G. Mobile layout, in Chromium emulating a phone: a 375 x 812 viewport, touch
 * input and a mobile user agent (the `mobile-chromium` project).
 *
 * This checks layout and touch interaction. It is not a physical device: the
 * camera, the system photo picker, HEIC conversion by the operating system and
 * real mobile browsers (Safari on iOS in particular) are not exercised here.
 * See "Known limitations" in e2e/README.md.
 */

const VIEWPORT_WIDTH = 375

/**
 * Elements inside `scope` that stick out past the left or right edge of the
 * screen. A container with `overflow: hidden` clips such an element without
 * making the page scrollable, so this catches what the page-level check cannot.
 * Decorative elements (`aria-hidden`) and screen-reader-only elements are ignored.
 */
async function elementsOutsideViewport(scope: Locator): Promise<string[]> {
  return scope.evaluate((root, width) => {
    const outside: string[] = []
    for (const element of root.querySelectorAll('*')) {
      if (element.closest('[aria-hidden="true"]')) continue
      const box = element.getBoundingClientRect()
      if (box.width <= 1 || box.height <= 1) continue
      if (box.left < -1 || box.right > width + 1) {
        outside.push(`${element.tagName.toLowerCase()} "${(element.textContent ?? '').trim().slice(0, 40)}" spans ${Math.round(box.left)} to ${Math.round(box.right)}px`)
      }
    }
    return outside
  }, VIEWPORT_WIDTH)
}

/** Retried until it holds: a step slides in from the side for a moment after it appears. */
async function expectFitsTheScreen(page: Page, scope: Locator): Promise<void> {
  await expect(async () => {
    expect(await elementsOutsideViewport(scope)).toEqual([])
  }).toPass()
  await expectNoHorizontalOverflow(page)
}

test('the phone layout is in use', async ({ page }) => {
  await openAnalysis(page)

  expect(page.viewportSize()).toEqual({ width: VIEWPORT_WIDTH, height: 812 })
  // The compact progress line replaces the six-step list, and the sidebar is behind a menu button.
  await expect(page.getByText('Step 1 of 6')).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'Analysis progress' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Analysis steps' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible()
  await expectFitsTheScreen(page, page.getByRole('main'))
})

test('upload controls are reachable by touch, including the camera button', async ({ page }) => {
  await openAnalysis(page)
  const slot = photoSlot(page, PERSONAL_PHOTO_LABEL)

  // On a touch device both ways in are offered. On a screen this short they start below the
  // fold, so they are scrolled to; then both fit on the screen completely, side by side or stacked.
  await page.getByRole('button', { name: 'Choose from gallery' }).scrollIntoViewIfNeeded()
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Choose from gallery' })).toBeInViewport({ ratio: 1 })
  // The camera input asks for the front camera.
  await expect(slot.cameraInput).toHaveAttribute('capture', 'user')
  await expect(page.getByText('or drag and drop a photo here')).toBeHidden()

  // "Take photo" opens the device's capture flow. Emulation has no camera, so a file stands in for the shot.
  const capture = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Take photo' }).tap()
  await (await capture).setFiles(PERSON_PHOTO)

  await expect(slot.preview).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retake' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Choose another' })).toBeVisible()
  await expect(slot.removeButton).toBeVisible()
  await expectFitsTheScreen(page, page.getByRole('main'))
})

test('an outfit of three items can be entered and submitted on a phone', async ({ page, api }) => {
  const scenario = completeScenario('outfit-items-contributions')
  const analyze = api.mock('POST', ANALYZE_ENDPOINT, { status: scenario.status, json: scenario.body })
  const main = page.getByRole('main')

  await openAnalysis(page, { styleDna: true })
  await addPhoto(page, PERSONAL_PHOTO_LABEL, PERSON_PHOTO)
  await expectFitsTheScreen(page, main)
  await continueTo(page, STEP_HEADING.mode)

  await expectFitsTheScreen(page, main)
  await chooseGarmentMode(page, 'outfit_items')
  await continueTo(page, 'Add the outfit items')

  // Three photo cards stacked in one column, each with its own controls.
  for (let index = 0; index < 3; index += 1) await addPhoto(page, `Outfit item ${index + 1}`, GARMENT_PHOTOS[index])
  await expect(page.getByText('3 of 3 photos added')).toBeVisible()
  await expectFitsTheScreen(page, main)
  await continueTo(page, STEP_HEADING.occasion)

  // The occasion list opens by touch, stays within the screen, and its options can be tapped.
  await occasionSelect(page).tap()
  const list = page.getByRole('listbox')
  await expect(list).toBeVisible()
  const listBox = await list.boundingBox()
  expect(listBox && listBox.x >= 0 && listBox.x + listBox.width <= VIEWPORT_WIDTH).toBe(true)
  await page.getByRole('option', { name: 'Office Work', exact: true }).tap()
  await expect(occasionSelect(page)).toHaveText('Office Work')
  await expectFitsTheScreen(page, main)
  // A common choice is a single tap too.
  await page.getByRole('group', { name: 'Common choices' }).getByRole('button', { name: 'Office Work', exact: true }).tap()
  await expect(occasionSelect(page)).toHaveText('Office Work')
  await continueTo(page, STEP_HEADING.preferences)

  await page.getByRole('group', { name: 'Styles you like' }).getByRole('button', { name: 'Classic', exact: true }).tap()
  await expectFitsTheScreen(page, main)
  await continueTo(page, STEP_HEADING.review)

  // The review step is the widest: a row of three thumbnails next to their summary.
  await expect(page.getByText('Items of one outfit · 3 photos')).toBeVisible()
  await expectFitsTheScreen(page, main)

  await analyzeButton(page).scrollIntoViewIfNeeded()
  await expect(analyzeButton(page)).toBeInViewport()
  await analyzeButton(page).tap()

  await expect(decisionReport(page).getByRole('heading', { level: 2, name: 'Recommended', exact: true })).toBeVisible()
  expect(analyze.callCount).toBe(1)
  expect(analyze.uploads[0].files).toHaveLength(4)
})

test('the report of an outfit is readable on a phone', async ({ page, api }) => {
  await runAnalysis(page, api, completeScenario('outfit-items-contributions'))
  const report = decisionReport(page)
  await expect(report.getByRole('heading', { level: 2, name: 'Recommended', exact: true })).toBeVisible()

  await expectFitsTheScreen(page, report)

  // Each section can be scrolled to and is laid out within the screen, in the report's reading order.
  for (const heading of ['Office Work', 'The six ratings', 'The pieces of the outfit', 'What Verdict AI observed', 'What limited this assessment', 'Things to consider', 'What this is based on', 'Shopping Advisor']) {
    // The heading is what is scrolled to: a section taller than the screen is centred by
    // scrollIntoViewIfNeeded, which can leave its own heading above the viewport.
    const sectionHeading = report.getByRole('region', { name: heading, exact: true }).getByRole('heading', { name: heading, exact: true })
    await sectionHeading.scrollIntoViewIfNeeded()
    await expect(sectionHeading).toBeInViewport()
  }

  // Opening the evidence behind a rating does not widen the page.
  const colour = report.getByRole('region', { name: 'The six ratings' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Color harmony' }) })
  await colour.getByText('Why this rating').tap()
  await expect(colour.getByText('Enough visible evidence')).toBeVisible()
  await expectFitsTheScreen(page, report)

  // The two actions at the end are full-width buttons that can be tapped.
  const compare = report.getByRole('button', { name: 'Compare Another Outfit' })
  await compare.scrollIntoViewIfNeeded()
  await expect(compare).toBeInViewport()
  await expect(report.getByRole('button', { name: 'Start New Analysis' })).toBeInViewport()
})

test('the Shopping Advisor does not break the layout on a phone', async ({ page, api }) => {
  await runAnalysis(page, api, completeScenario('single-garment-full'))
  const advisor = decisionReport(page).getByRole('region', { name: 'Shopping Advisor', exact: true })
  await advisor.scrollIntoViewIfNeeded()

  // Three suggestions in one column, each with three retailer buttons that wrap instead of overflowing.
  await expect(advisor.getByRole('article')).toHaveCount(3)
  await expect(advisor.getByRole('link')).toHaveCount(9)
  await expectFitsTheScreen(page, advisor)
  for (const link of await advisor.getByRole('link').all()) {
    await link.scrollIntoViewIfNeeded()
    await expect(link).toBeInViewport({ ratio: 1 })
  }
  await expectFitsTheScreen(page, decisionReport(page))
})

test('an error message fits the screen and offers its way forward', async ({ page, api, consoleErrors }) => {
  consoleErrors.expect(/Failed to load resource/)
  const scenario = errorScenario('error-service-unavailable')
  api.mock('POST', ANALYZE_ENDPOINT, { status: scenario.status, json: scenario.body })
  await fillAnalysisForm(page, scenario.request)
  await analyzeButton(page).tap()

  const error = errorState(page, 'Service Unavailable')
  await expect(error).toContainText('Verdict has reached its analysis limit for today. Please try again tomorrow.')
  await expect(error.getByRole('button', { name: 'Try Again' })).toBeInViewport()
  await expectFitsTheScreen(page, page.getByRole('main'))
})

test('the navigation opens from the menu button and leads to other pages', async ({ page }) => {
  await page.goto('/dashboard')
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  // The profile summary counts four sections only once the page has read the browser's storage,
  // which is when the menu button starts to respond.
  await expect(page.getByText('0 of 4 sections added')).toBeVisible()
  await expectFitsTheScreen(page, page.getByRole('main'))

  const menu = page.getByRole('dialog', { name: 'Navigation' })
  await page.getByRole('button', { name: 'Open navigation' }).tap()
  await expect(menu).toBeVisible()
  // The same order as on a wide screen: Style profile before New analysis.
  await expect(menu.getByRole('navigation', { name: 'Primary' }).getByRole('link')).toHaveText(['Dashboard', 'Style profileOptional', 'New analysis', 'History', 'Settings'])

  await menu.getByRole('link', { name: 'History', exact: true }).tap()
  await expect(page).toHaveURL('/dashboard/history')
  await expect(page.getByRole('heading', { name: 'No saved analyses' })).toBeVisible()
  await expect(menu).toBeHidden()
  await expectFitsTheScreen(page, page.getByRole('main'))
})
