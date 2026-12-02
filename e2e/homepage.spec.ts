import { expect, test } from './support/test'
import { expectNoHorizontalOverflow } from './support/journey'

/**
 * K. Homepage: the hero stays a bounded composition at every width, and the
 * "See Verdict at work" example can be operated by keyboard, paused, and
 * does not advance on its own when reduced motion is requested.
 */

test.describe('hero', () => {
  for (const [width, height] of [[320, 740], [375, 812], [390, 844], [768, 1024], [1024, 768], [1440, 900], [1920, 1080], [2560, 1300]] as const) {
    test(`is a bounded composition at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      await expect(page.getByRole('heading', { level: 1, name: 'Know before you buy.' })).toBeVisible()
      const composition = await page.getByTestId('hero-composition').boundingBox()
      if (!composition) throw new Error('no hero composition')
      // The photographs never fill the screen: at most half its width beside the copy, and never taller than the viewport.
      if (width >= 1024) expect(composition.width).toBeLessThanOrEqual(width * 0.5)
      expect(composition.height).toBeLessThanOrEqual(Math.max(height, 640))
      expect(composition.x).toBeGreaterThanOrEqual(0)
      expect(composition.x + composition.width).toBeLessThanOrEqual(width)
      // The headline and the primary action stay visible in the first screen on a desktop.
      if (width >= 1024) await expect(page.getByRole('link', { name: 'Get Started' })).toBeInViewport()
      await expect(page.getByTestId('hero-composition').getByText('Example', { exact: true })).toBeVisible()
      // The example verdict fits inside its card: no word runs past the card's edge.
      await page.evaluate(() => document.fonts.ready)
      const card = page.getByTestId('hero-example')
      const cardBox = await card.boundingBox()
      if (!cardBox) throw new Error('no example card')
      for (const line of await card.locator('p').all()) {
        const text = await line.evaluate((element) => { const range = document.createRange(); range.selectNodeContents(element); const rect = range.getBoundingClientRect(); return { left: rect.left, right: rect.right } })
        expect(text.left).toBeGreaterThanOrEqual(cardBox.x)
        expect(text.right, 'the example verdict runs out of its card').toBeLessThanOrEqual(cardBox.x + cardBox.width)
      }
      // No word of the verdict is broken across lines (at 768px "Recommende" once wrapped its final "d").
      const verdict = page.getByTestId('hero-example-verdict')
      const brokenWords = await verdict.evaluate((element) => {
        const node = element.firstChild as Text
        const broken: string[] = []
        for (const match of node.data.matchAll(/\S+/g)) {
          const range = document.createRange()
          range.setStart(node, match.index)
          range.setEnd(node, match.index + match[0].length)
          const tops = new Set(Array.from(range.getClientRects()).filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top)))
          if (tops.size !== 1) broken.push(match[0])
        }
        return broken
      })
      expect(brokenWords, 'a word of the example verdict is split across lines').toEqual([])
      expect(await verdict.evaluate((element) => element.scrollWidth <= element.clientWidth), 'the example verdict is clipped').toBe(true)
      // Neither overlay covers the face. In public/images/verdict-hero.webp the face lies within
      // 56% to 72% of the width and 13% to 28% of the height (specs/design/IMAGE_PROVENANCE.md).
      const photo = await page.getByTestId('hero-image').boundingBox()
      const detail = await page.getByTestId('hero-composition').getByRole('img', { name: /Close-up/ }).locator('..').boundingBox()
      if (!photo || !detail) throw new Error('no hero photograph')
      const face = { x: photo.x + photo.width * 0.56, y: photo.y + photo.height * 0.13, width: photo.width * 0.16, height: photo.height * 0.15 }
      const overlaps = (a: typeof face, b: typeof face) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
      expect(overlaps(cardBox, face), 'the example card covers the face').toBe(false)
      expect(overlaps(detail, face), 'the detail inset covers the face').toBe(false)
      // The photograph is editorial; the caption says the example verdict is for a different garment.
      await expect(page.getByTestId('hero-caption')).toContainText('The example verdict is for a separate sample garment, a navy tailored blazer.')
      await expectNoHorizontalOverflow(page)
    })
  }
})

/** Playwright counts an element at opacity 0 as visible, so the hero's real opacity is read from the page. */
async function opacityOf(locator: import('@playwright/test').Locator): Promise<number> {
  return locator.evaluate((element) => Number(getComputedStyle(element).opacity))
}

test.describe('the hero does not depend on JavaScript to appear', () => {
  test.use({ javaScriptEnabled: false })

  test('the headline, the primary action and the photograph are painted without JavaScript', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    const heading = page.getByRole('heading', { level: 1, name: 'Know before you buy.' })
    const getStarted = page.getByRole('link', { name: 'Get Started' })
    // CSS entrances finish in under a second without any script.
    await expect.poll(() => opacityOf(heading)).toBe(1)
    await expect.poll(() => opacityOf(getStarted)).toBe(1)
    await expect.poll(() => opacityOf(page.getByTestId('hero-composition'))).toBe(1)
    await expect(getStarted).toBeInViewport()
    const image = page.getByTestId('hero-image')
    await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(1122)
  })
})

test.describe('the hero photograph', () => {
  test('is the local image, shown in its own colours, and keeps its frame while it loads', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    const image = page.getByTestId('hero-image')
    // With reduced motion the hero is at full opacity at once.
    expect(await opacityOf(page.getByRole('heading', { level: 1, name: 'Know before you buy.' }))).toBe(1)
    await expect(image).toHaveAttribute('src', /\/images\/verdict-hero\.webp$/)
    await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(1122)
    expect(await image.evaluate((element) => getComputedStyle(element).filter)).toBe('none')
    // The frame's size comes from its aspect ratio, not from the image, so nothing moves when the image arrives.
    const frame = await image.locator('..').boundingBox()
    if (!frame) throw new Error('no hero frame')
    expect(frame.height / frame.width).toBeCloseTo(1.25, 1)
  })
})

test.describe('the example analysis', () => {
  test('is labelled as an example and its steps are tabs that the keyboard can move through', async ({ page }) => {
    await page.goto('/')
    const demo = page.getByTestId('how-it-works-demo')
    await demo.scrollIntoViewIfNeeded()
    await expect(demo.getByText('Example, not a real analysis')).toBeVisible()
    const tabs = demo.getByRole('tab')
    await expect(tabs).toHaveCount(5)

    await tabs.nth(0).click()
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('ArrowDown')
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
    await expect(tabs.nth(1)).toBeFocused()
    await page.keyboard.press('End')
    await expect(tabs.nth(4)).toHaveAttribute('aria-selected', 'true')
    await expect(demo.getByRole('tabpanel')).toContainText('Shopping Advisor')

    await tabs.nth(3).click()
    // The example verdict is calculated by the application's own formula, and labelled as an example.
    await expect(demo.getByRole('tabpanel')).toContainText('Example verdict for Wedding Guest')
    await expect(demo.getByRole('tabpanel')).toContainText(/of 5/)
  })

  test('can be paused, and stops advancing once a step is chosen', async ({ page }) => {
    await page.goto('/')
    const demo = page.getByTestId('how-it-works-demo')
    await demo.scrollIntoViewIfNeeded()
    const pause = demo.getByRole('button', { name: 'Pause the example' })
    await expect(pause).toBeVisible()
    await pause.click()
    await expect(demo.getByRole('button', { name: 'Play the example' })).toBeVisible()
    const selected = await demo.getByRole('tab', { selected: true }).textContent()
    await page.waitForTimeout(4500)
    expect(await demo.getByRole('tab', { selected: true }).textContent()).toBe(selected)
  })

  test('does not advance on its own when reduced motion is requested', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    const demo = page.getByTestId('how-it-works-demo')
    await demo.scrollIntoViewIfNeeded()
    await expect(demo.getByText('Reduced motion is on: choose a step.')).toBeVisible()
    await expect(demo.getByRole('tab').nth(0)).toHaveAttribute('aria-selected', 'true')
    await page.waitForTimeout(4500)
    await expect(demo.getByRole('tab').nth(0)).toHaveAttribute('aria-selected', 'true')
    await demo.getByRole('tab').nth(2).click()
    await expect(demo.getByRole('tabpanel')).toContainText('Occasion fit')
  })
})
