import { test as base, expect as baseExpect, type Page } from '@playwright/test'
import { NetworkGuard } from './support/network'
import { expect, test } from './support/test'

/**
 * The network policy, tested on its own (support/network.ts).
 *
 * Every other spec relies on it to keep the browser away from the real API and
 * from the internet. These tests check that it actually does: a request that
 * nothing allowed is aborted before it leaves the browser and is recorded, and
 * a test that causes one fails.
 */

const PAGE = '/dashboard/history'

/** Runs a fetch in the page and reports whether it got a response. */
async function tryFetch(page: Page, url: string, method = 'GET'): Promise<'answered' | 'failed'> {
  return page.evaluate(
    async ([target, verb]) => {
      try {
        await fetch(target, { method: verb })
        return 'answered' as const
      } catch {
        return 'failed' as const
      }
    },
    [url, method] as const
  )
}

/** Loads an image in the page: its width when it loads, or -1 when it does not. */
async function tryImage(page: Page, source: string): Promise<number> {
  return page.evaluate(
    (url) =>
      new Promise<number>((resolve) => {
        const image = new Image()
        image.onload = () => resolve(image.naturalWidth)
        image.onerror = () => resolve(-1)
        image.src = url
      }),
    source
  )
}

base.describe('the policy itself', () => {
  // The guard is used directly here, without the fixture that fails a test for a blocked
  // request, so that what it blocked can be looked at.
  let guard: NetworkGuard
  let page: Page

  base.beforeEach(async ({ browser, baseURL }) => {
    guard = new NetworkGuard(baseURL!)
    const context = await browser.newContext({ baseURL })
    await guard.install(context)
    page = await context.newPage()
    await page.goto(PAGE)
  })

  base.afterEach(async () => {
    await page.context().close()
  })

  base('the pages of the app load and nothing is blocked', async () => {
    await baseExpect(page.getByRole('heading', { name: 'No saved analyses' })).toBeVisible()
    baseExpect(guard.blocked).toEqual([])
  })

  base('an API request without a mock never reaches the server', async () => {
    baseExpect(await tryFetch(page, '/api/analyze', 'POST')).toBe('failed')
    baseExpect(await tryFetch(page, '/api/generate-profile', 'POST')).toBe('failed')
    baseExpect(await tryFetch(page, '/api/root')).toBe('failed')

    baseExpect(guard.blocked).toEqual([
      'POST /api/analyze (no mock registered)',
      'POST /api/generate-profile (no mock registered)',
      'GET /api/root (no mock registered)',
    ])
  })

  base('a mock answers only the method and path it was registered for', async () => {
    const analyze = guard.mock('POST', '/api/analyze', { status: 200, json: { status: 'unable_to_analyze' } })

    baseExpect(await tryFetch(page, '/api/analyze', 'POST')).toBe('answered')
    baseExpect(await tryFetch(page, '/api/analyze', 'GET')).toBe('failed')
    baseExpect(await tryFetch(page, '/api/analyze/extra', 'POST')).toBe('failed')

    baseExpect(analyze.callCount).toBe(1)
    baseExpect(guard.blocked).toEqual(['GET /api/analyze (no mock registered)', 'POST /api/analyze/extra (no mock registered)'])
  })

  base('requests to other hosts are aborted, the model provider included', async () => {
    baseExpect(await tryFetch(page, 'https://api.openai.com/v1/responses', 'POST')).toBe('failed')
    baseExpect(await tryFetch(page, 'https://www.myntra.com/navy-blazer')).toBe('failed')
    baseExpect(await tryFetch(page, 'http://localhost:3000/api/analyze', 'POST')).toBe('failed')

    baseExpect(guard.blocked).toEqual([
      'POST https://api.openai.com/v1/responses (external host)',
      'GET https://www.myntra.com/navy-blazer (external host)',
      // Another port is another origin: a dev server running next to the tests is out of reach too.
      'POST http://localhost:3000/api/analyze (external host)',
    ])
  })

  base('only images from the listed host get the local placeholder', async () => {
    baseExpect(await tryImage(page, 'https://images.unsplash.com/photo-anything')).toBe(1)
    baseExpect(guard.blocked).toEqual([])

    // The same host is not opened up for anything but images, and other image hosts are not stubbed.
    baseExpect(await tryFetch(page, 'https://images.unsplash.com/photo-anything')).toBe('failed')
    baseExpect(await tryImage(page, 'https://example.com/photo.png')).toBe(-1)
    baseExpect(guard.blocked).toEqual([
      'GET https://images.unsplash.com/photo-anything (external host)',
      'GET https://example.com/photo.png (external host)',
    ])
  })

  base('a WebSocket to another host is closed', async () => {
    const outcome = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const socket = new WebSocket('wss://example.com/socket')
          socket.onopen = () => resolve('open')
          socket.onclose = (event) => resolve(`closed ${event.code}`)
        })
    )
    baseExpect(outcome).toBe('closed 1008')
    baseExpect(guard.blocked).toEqual(['WEBSOCKET wss://example.com/socket (external host)'])
  })

  base('leaving the app for another site is stopped', async () => {
    await baseExpect(page.goto('https://example.com/')).rejects.toThrow()
    baseExpect(guard.blocked).toEqual(['GET https://example.com/ (external host)'])
  })
})

test.describe('the checks every test gets', () => {
  // `test.fail()` means: this test is correct only if it fails. Each one does something the
  // suite forbids, so each passes only while the corresponding check is working.

  test('a test that causes an API request without a mock fails', async ({ page, consoleErrors }) => {
    test.fail()
    consoleErrors.expect(/Failed to load resource/)
    await page.goto(PAGE)
    await tryFetch(page, '/api/analyze', 'POST')
  })

  test('a test that causes a request to another host fails', async ({ page, consoleErrors }) => {
    test.fail()
    consoleErrors.expect(/Failed to load resource/)
    await page.goto(PAGE)
    await tryFetch(page, 'https://api.openai.com/v1/responses', 'POST')
  })

  test('a test that causes a browser console error fails', async ({ page }) => {
    test.fail()
    await page.goto(PAGE)
    await page.evaluate(() => console.error('an error nobody expected'))
  })

  test('a test that causes an uncaught page error fails', async ({ page }) => {
    test.fail()
    await page.goto(PAGE)
    const reported = page.waitForEvent('pageerror')
    await page.evaluate(() => {
      setTimeout(() => {
        throw new Error('an uncaught error nobody expected')
      }, 0)
    })
    await reported
  })

  test('nothing is blocked or logged on an ordinary page', async ({ page, api }) => {
    await page.goto(PAGE)
    await expect(page.getByRole('heading', { name: 'No saved analyses' })).toBeVisible()
    expect(api.blocked).toEqual([])
  })
})
