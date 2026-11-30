import type { Page } from '@playwright/test'
import { expect, test } from './support/test'
import { decisionReport, runAnalysis } from './support/journey'
import { completeScenario } from './support/scenarios'

/**
 * E. Shopping Advisor: the advisory section under the verdict.
 *
 * Retailer links are checked as links only. No test follows one: the network
 * policy blocks every external host, so a request to a retailer would fail
 * the test that caused it.
 */

const advisor = (page: Page) => decisionReport(page).getByRole('region', { name: 'Shopping Advisor', exact: true })

test.describe('when suggestions are available', () => {
  test('shows each suggestion with its match level, reasoning and expected outcome', async ({ page, api }) => {
    await runAnalysis(page, api, completeScenario('single-garment-full'))
    const section = advisor(page)

    await expect(section).toContainText('Advice, separate from your verdict')
    await expect(section).toContainText('These are advisory suggestions, not predicted verdicts: they do not change the verdict above, and no score is given for them.')
    await expect(section.getByRole('article')).toHaveCount(3)
    await expect(section.getByRole('heading', { level: 4 })).toHaveText(['Tailored charcoal trousers', 'Crisp white shirt', 'Dark oxford shoes'])

    const trousers = section.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Tailored charcoal trousers' }) })
    await expect(trousers).toContainText('Bottom')
    await expect(trousers.getByLabel('Match level: Excellent match')).toBeVisible()
    await expect(trousers).toContainText('Charcoal or mid grey · Straight leg with a clean front')
    await expect(trousers).toContainText('A matching tailored bottom completes the interview look without adding contrast.')
    await expect(trousers.getByRole('listitem')).toHaveText(['Better Occasion Fit', 'More Appropriate Formality'])
    await expect(trousers).toContainText('A direction to explore, not a guaranteed result.')

    const shoes = section.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Dark oxford shoes' }) })
    await expect(shoes).toContainText('Footwear')
    await expect(shoes.getByLabel('Match level: Good match')).toBeVisible()

    // The verdict above is unchanged by the advice under it.
    await expect(decisionReport(page).getByRole('heading', { level: 2, name: 'Highly Recommended' })).toBeVisible()
  })

  test('retailer links are searches on the three retailers, built from the suggestion and the occasion', async ({ page, api }) => {
    await runAnalysis(page, api, completeScenario('single-garment-full'))
    const section = advisor(page)

    // colour direction + style direction + title + occasion, URL-encoded.
    const query = 'Charcoal%20or%20mid%20grey%20Straight%20leg%20with%20a%20clean%20front%20Tailored%20charcoal%20trousers%20Corporate%20Interview'
    const expected = [
      { name: 'View on Myntra for Tailored charcoal trousers', href: `https://www.myntra.com/${query}` },
      { name: 'View on Amazon for Tailored charcoal trousers', href: `https://www.amazon.in/s?k=${query}` },
      { name: 'View on Ajio for Tailored charcoal trousers', href: `https://www.ajio.com/search/?text=${query}` },
    ]
    for (const { name, href } of expected) {
      const link = section.getByRole('link', { name, exact: true })
      await expect(link).toHaveAttribute('href', href)
      // Opens in a new tab, without handing the retailer a reference to this page.
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    }

    // Three retailers for each of the three suggestions, and nothing else.
    const hosts = await section.getByRole('link').evaluateAll((links) => links.map((link) => new URL((link as HTMLAnchorElement).href).host))
    expect(hosts).toHaveLength(9)
    expect([...new Set(hosts)].sort()).toEqual(['www.ajio.com', 'www.amazon.in', 'www.myntra.com'])

    await expect(section).toContainText("Retailer buttons open a search on that retailer's site. Verdict does not check price, stock or product details, and earns nothing from these links.")
  })
})

test.describe('when suggestions are not available', () => {
  test('without Style DNA the section invites the user to add one, and the verdict is complete', async ({ page, api }) => {
    await runAnalysis(page, api, completeScenario('single-garment-limited-flagged'))
    const section = advisor(page)

    await expect(section).toContainText('Optional')
    await expect(section).toContainText('Build your Style DNA to unlock personalized alternatives that reflect your long-term style and coloring. Your verdict does not depend on it.')
    await expect(section.getByRole('article')).toHaveCount(0)
    await expect(decisionReport(page).getByRole('heading', { level: 2, name: 'Recommended', exact: true })).toBeVisible()

    await section.getByRole('link', { name: 'Build Style DNA' }).click()
    await expect(page).toHaveURL('/dashboard/profile')
    await expect(page.getByRole('heading', { name: 'What you like to wear' })).toBeVisible()
  })

  test('a failed Shopping Advisor does not invalidate the verdict', async ({ page, api }) => {
    const scenario = completeScenario('outfit-items-optional-blocks-unavailable')
    expect(scenario.body.shopping_advisor).toEqual({ availability: 'unavailable', recommendations: [] })
    await runAnalysis(page, api, scenario)
    const report = decisionReport(page)
    const section = advisor(page)

    await expect(section).toContainText('No alternatives are available for this analysis. Your verdict and the six ratings above do not depend on them.')
    await expect(section.getByRole('article')).toHaveCount(0)
    await expect(section.getByRole('link')).toHaveCount(0)

    // The core result is complete and is presented as a normal verdict, not as an error.
    await expect(report.getByRole('heading', { level: 2, name: 'Recommended', exact: true })).toBeVisible()
    await expect(report.getByRole('img', { name: 'Calculated score 3.8 out of 5, in the Recommended band' })).toBeVisible()
    await expect(report.getByRole('region', { name: 'The six ratings' }).getByRole('heading', { level: 4 })).toHaveCount(6)
    await expect(page.getByRole('alert').filter({ hasText: 'Something Went Wrong' })).toHaveCount(0)
  })
})
