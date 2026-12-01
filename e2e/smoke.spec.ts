import { expect, test } from './support/test'

/**
 * A. Application smoke test: the app opens, its main pages render, and the
 * important controls are there. Console errors and uncaught page errors fail
 * every test in this suite (see support/test.ts), so they are checked here too.
 */

test.describe('landing page', () => {
  test('opens and shows the product, its sections and the way into the app', async ({ page }) => {
    const response = await page.goto('/')
    expect(response?.status()).toBe(200)

    await expect(page).toHaveTitle('Verdict — Know Before You Buy')
    await expect(page.getByRole('heading', { level: 1, name: 'Know before you buy.' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Get Started' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'How it works' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Six dimensions. One calculated verdict.' })).toBeVisible()
  })

  test('leads to the dashboard and on to a new analysis', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('banner').getByRole('link', { name: 'Open Dashboard' }).click()

    await expect(page).toHaveURL('/dashboard')
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()

    await page.getByRole('link', { name: 'Start an analysis' }).click()
    await expect(page).toHaveURL('/dashboard/analysis')
    await expect(page.getByRole('heading', { name: 'Should you buy it?' })).toBeVisible()
  })
})

test.describe('dashboard', () => {
  test('shows the primary navigation with the current page marked', async ({ page }) => {
    await page.goto('/dashboard')

    const navigation = page.getByRole('navigation', { name: 'Primary' })
    for (const name of ['Dashboard', 'Style profile', 'New analysis', 'History', 'Settings']) {
      await expect(navigation.getByRole('link', { name, exact: true })).toBeVisible()
    }
    // Style profile comes before New analysis; it is optional and says so.
    await expect(navigation.getByRole('link')).toHaveText(['Dashboard', 'Style profileOptional', 'New analysis', 'History', 'Settings'])
    await expect(navigation.getByRole('link', { name: 'Dashboard', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('link', { name: 'Start an analysis' })).toBeVisible()
  })

  test('opens each page from the navigation', async ({ page }) => {
    await page.goto('/dashboard')
    const navigation = page.getByRole('navigation', { name: 'Primary' })

    await navigation.getByRole('link', { name: 'Style profile', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'What you like to wear' })).toBeVisible()

    await navigation.getByRole('link', { name: 'History', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'No saved analyses' })).toBeVisible()

    await navigation.getByRole('link', { name: 'Settings', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible()
  })
})

test.describe('new analysis page', () => {
  test('starts on the first step with the upload controls and a disabled Continue', async ({ page }) => {
    await page.goto('/dashboard/analysis')

    await expect(page.getByRole('heading', { name: 'Should you buy it?' })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Analysis steps' }).getByRole('listitem')).toHaveCount(6)
    await expect(page.getByRole('heading', { name: 'Start with a photo of you' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Choose from gallery' })).toBeVisible()
    await expect(page.getByLabel('Choose a photo for Current Photo')).toBeAttached()
    // Nothing can be sent before a photo is added.
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
  })
})
