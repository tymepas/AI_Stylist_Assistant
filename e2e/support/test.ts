import { test as base, expect, type Page } from '@playwright/test'
import { NetworkGuard } from './network'

/**
 * The `test` every spec imports instead of the one from `@playwright/test`.
 *
 * It adds two checks that apply to every browser test without being asked for:
 *
 * - `api`: the fail-closed network policy (./network.ts). It is installed on
 *   the browser context before any page exists, so a test cannot open a page
 *   without it. A request that nothing allowed fails the test at the end.
 * - `consoleErrors`: browser console errors and uncaught page errors. Any that
 *   a test did not explicitly expect fail the test at the end.
 */

export class ConsoleErrors {
  private readonly seen: string[] = []
  private readonly expected: RegExp[] = []

  /** Declares console errors this test causes on purpose, for example by returning HTTP 500. */
  expect(...patterns: RegExp[]): void {
    this.expected.push(...patterns)
  }

  watch(page: Page): void {
    page.on('console', (message) => {
      if (message.type() === 'error') this.seen.push(`console.error: ${message.text()}`)
    })
    page.on('pageerror', (error) => this.seen.push(`uncaught: ${error.message}`))
  }

  unexpected(): string[] {
    return this.seen.filter((entry) => !this.expected.some((pattern) => pattern.test(entry)))
  }
}

interface Fixtures {
  api: NetworkGuard
  consoleErrors: ConsoleErrors
}

export const test = base.extend<Fixtures>({
  api: async ({ baseURL }, use) => {
    if (!baseURL) throw new Error('playwright.config.ts must set use.baseURL')
    const guard = new NetworkGuard(baseURL)
    await use(guard)
    expect(guard.blocked, 'requests blocked by the network policy (an API call without a mock, or an external host)').toEqual([])
  },

  // Every context gets the network policy, so every page does.
  context: async ({ context, api }, use) => {
    await api.install(context)
    await use(context)
  },

  consoleErrors: async ({}, use) => {
    const errors = new ConsoleErrors()
    await use(errors)
    expect(errors.unexpected(), 'unexpected browser console errors or uncaught page errors').toEqual([])
  },

  page: async ({ page, consoleErrors }, use) => {
    consoleErrors.watch(page)
    await use(page)
  },
})

export { expect }
