import { expect, type Locator, type Page } from '@playwright/test'
import type { GarmentMode } from '@/lib/constants/garmentModes'
import { MOCK_PROFILE_FULL } from '@/lib/constants/mockProfile'
import { STORAGE_KEY as STYLE_DNA_STORAGE_KEY } from '@/lib/services/aiStyleProfileService'
import type { StyleProfile } from '@/types/schema'
import { GARMENT_PHOTOS, PERSON_PHOTO, type InMemoryFile } from './files'
import type { EndpointMock, NetworkGuard } from './network'
import type { Scenario, ScenarioRequest } from './scenarios'

/**
 * The analysis journey as a user walks it: your photo, how many garment
 * photos, the garment photos, the occasion, optional preferences, review.
 *
 * Every helper waits for something the user can see (a heading, a preview, a
 * selected value) before it returns. Nothing here sleeps.
 */

export const ANALYSIS_PATH = '/dashboard/analysis'
export const ANALYZE_ENDPOINT = '/api/analyze'

export const PERSONAL_PHOTO_LABEL = 'Current Photo'

export const STEP_HEADING = {
  photo: 'Start with a photo of you',
  mode: 'How many garment photos do you have?',
  occasion: 'Where will you wear it?',
  preferences: 'Your style preferences',
  review: 'Review and analyze',
} as const

export const GARMENT_STEP_HEADING: Record<GarmentMode, string> = {
  single: 'Add the garment',
  same_garment_views: 'Add views of the garment',
  outfit_items: 'Add the outfit items',
}

const MODE_TITLE: Record<GarmentMode, string> = {
  single: 'One garment photo',
  same_garment_views: 'Views of one garment',
  outfit_items: 'Items of one outfit',
}

/** The name of a garment photo slot, as the page labels it. */
export function garmentSlotLabel(mode: GarmentMode, index: number): string {
  if (mode === 'single') return 'Clothing Image'
  return mode === 'same_garment_views' ? `Garment view ${index + 1}` : `Outfit item ${index + 1}`
}

/**
 * Stores a Style DNA profile in the browser before the page loads, as if the
 * user had generated one earlier. The profile is the application's own mock
 * profile (lib/constants/mockProfile.ts): it describes no real person.
 */
export async function seedStyleDna(page: Page): Promise<void> {
  const profile = { ...MOCK_PROFILE_FULL, generated_at_utc: '2026-11-01T10:00:00.000Z' }
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [STYLE_DNA_STORAGE_KEY, JSON.stringify(profile)])
}

/** Opens the analysis page and waits until it is interactive. */
export async function openAnalysis(page: Page, options: { styleDna?: boolean } = {}): Promise<void> {
  if (options.styleDna) await seedStyleDna(page)
  await page.goto(ANALYSIS_PATH)
  await expect(page.getByRole('heading', { name: STEP_HEADING.photo })).toBeVisible()
  // This line is rendered only after the page has read the browser's storage, which
  // happens once React is running. Before that a chosen file would be ignored.
  await expect(page.getByText(options.styleDna ? 'Personalization active' : 'Style DNA is optional. Adding it makes results more personal.')).toBeVisible()
}

/** The parts of one photo slot, found by the name the page gives it. */
export function photoSlot(page: Page, label: string) {
  return {
    galleryInput: page.getByLabel(`Choose a photo for ${label}`),
    cameraInput: page.getByLabel(`Take a photo for ${label}`),
    preview: page.getByRole('img', { name: `${label} preview` }),
    removeButton: page.getByRole('button', { name: `Remove ${label}` }),
  }
}

/** The message shown under a photo slot when a file is refused. */
export function uploadError(page: Page, message: string | RegExp): Locator {
  return page.getByRole('alert').filter({ hasText: message })
}

/** Chooses a file for a slot and waits until its preview is shown. */
export async function addPhoto(page: Page, label: string, file: string | InMemoryFile): Promise<void> {
  const slot = photoSlot(page, label)
  await slot.galleryInput.setInputFiles(file)
  await expect(slot.preview).toBeVisible()
}

/** Presses Continue and waits for the next step. */
export async function continueTo(page: Page, heading: string): Promise<void> {
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: heading })).toBeVisible()
}

export function garmentModeOption(page: Page, mode: GarmentMode): Locator {
  return page.getByRole('radio', { name: new RegExp(`^${MODE_TITLE[mode]}`) })
}

export async function chooseGarmentMode(page: Page, mode: GarmentMode): Promise<void> {
  await garmentModeOption(page, mode).click()
  await expect(garmentModeOption(page, mode)).toBeChecked()
}

/** The occasion field: a button whose name is "Choose the occasion" followed by the current choice. */
export function occasionSelect(page: Page): Locator {
  return page.getByRole('button', { name: /^Choose the occasion/ })
}

export async function chooseOccasion(page: Page, occasion: string): Promise<void> {
  await occasionSelect(page).click()
  await page.getByRole('option', { name: occasion, exact: true }).click()
  await expect(occasionSelect(page)).toHaveText(occasion)
}

export async function chooseStylePreferences(page: Page, preferences: StyleProfile): Promise<void> {
  const styles = page.getByRole('group', { name: 'Styles you like' })
  for (const style of preferences.preferredStyles) {
    await styles.getByRole('button', { name: style, exact: true }).click()
    await expect(styles.getByRole('button', { name: style, exact: true })).toHaveAttribute('aria-pressed', 'true')
  }
  const colours = page.getByRole('group', { name: 'Colors you like' })
  for (const colour of preferences.favoriteColors) {
    await colours.getByRole('button', { name: colour, exact: true }).click()
    await expect(colours.getByRole('button', { name: colour, exact: true })).toHaveAttribute('aria-pressed', 'true')
  }
}

/** Adds the garment photos of a request, one slot after the other. */
export async function addGarmentPhotos(page: Page, mode: GarmentMode, count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await addPhoto(page, garmentSlotLabel(mode, index), GARMENT_PHOTOS[index])
  }
}

/** Walks the form from the first step to the review step, entering what the request says. */
export async function fillAnalysisForm(page: Page, request: ScenarioRequest): Promise<void> {
  await openAnalysis(page, { styleDna: request.styleDna })

  await addPhoto(page, PERSONAL_PHOTO_LABEL, PERSON_PHOTO)
  await continueTo(page, STEP_HEADING.mode)

  await chooseGarmentMode(page, request.garmentMode)
  await continueTo(page, GARMENT_STEP_HEADING[request.garmentMode])

  await addGarmentPhotos(page, request.garmentMode, request.garmentCount)
  await continueTo(page, STEP_HEADING.occasion)

  await chooseOccasion(page, request.occasion)
  await continueTo(page, STEP_HEADING.preferences)

  await chooseStylePreferences(page, request.stylePreferences)
  await continueTo(page, STEP_HEADING.review)
}

export function analyzeButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Analyze' })
}

/**
 * Fills in the form for a scenario, answers the analysis request with the
 * scenario's response, and presses Analyze. Returns the mock, which records
 * what the browser sent.
 *
 * `headers` are response headers sent with the scenario's body, kept separate
 * from the fixture file (for example `X-Verdict-Analysis-Mode`). Without them
 * the response carries none, like one from a deployment before they existed.
 */
export async function runAnalysis(page: Page, api: NetworkGuard, scenario: Scenario, options: { hold?: boolean; headers?: Record<string, string> } = {}): Promise<EndpointMock> {
  const { headers, ...mockOptions } = options
  const mock = api.mock('POST', ANALYZE_ENDPOINT, { status: scenario.status, json: scenario.body, headers }, mockOptions)
  await fillAnalysisForm(page, scenario.request)
  await analyzeButton(page).click()
  return mock
}

export function decisionReport(page: Page): Locator {
  return page.getByRole('article', { name: 'Decision report' })
}

/** The full-page message shown when an analysis fails or cannot be done. */
export function errorState(page: Page, title: string): Locator {
  return page.getByRole('alert').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
}

export function loadingState(page: Page): Locator {
  return page.getByRole('status').filter({ has: page.getByRole('heading', { name: 'Analyzing your decision' }) })
}

/** Fails when the page can be scrolled sideways, which on a phone means something is wider than the screen. */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(scrollWidth, `the page is ${scrollWidth}px wide in a ${clientWidth}px viewport`).toBeLessThanOrEqual(clientWidth)
}
