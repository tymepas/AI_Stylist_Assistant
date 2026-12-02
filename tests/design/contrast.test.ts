/**
 * Colour contrast of the design tokens (app/globals.css), checked against
 * WCAG 2.2 AA: 4.5:1 for text, 3:1 for large text and non-text indicators.
 *
 * The tokens are read from the stylesheet itself, so a palette change that
 * makes body text, labels, verdict colours or button text hard to read fails
 * here instead of shipping.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'

const css = readFileSync(path.join(__dirname, '..', '..', 'app', 'globals.css'), 'utf8')

function token(name: string): [number, number, number] {
  const match = css.match(new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%;`))
  if (!match) throw new Error(`token --${name} not found`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function hslToRgb([h, s, l]: [number, number, number]): [number, number, number] {
  const saturation = s / 100
  const lightness = l / 100
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation
  const x = chroma * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = lightness - chroma / 2
  const [r, g, b] = h < 60 ? [chroma, x, 0] : h < 120 ? [x, chroma, 0] : h < 180 ? [0, chroma, x] : h < 240 ? [0, x, chroma] : h < 300 ? [x, 0, chroma] : [chroma, 0, x]
  return [r + m, g + m, b + m]
}

function luminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(foreground: string, background: string): number {
  const a = luminance(hslToRgb(token(foreground)))
  const b = luminance(hslToRgb(token(background)))
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const SURFACES = ['background', 'card', 'popover', 'secondary', 'accent']

describe('design token contrast (WCAG 2.2 AA)', () => {
  it.each(['foreground', 'muted-foreground', 'primary'])('%s text is readable on every surface (4.5:1)', (text) => {
    for (const surface of SURFACES) expect({ surface, ratio: contrast(text, surface) >= 4.5 }).toEqual({ surface, ratio: true })
  })

  it.each(['verdict-high', 'verdict-good', 'verdict-caution', 'verdict-low'])('the %s tone is readable as text on every surface (4.5:1)', (tone) => {
    for (const surface of SURFACES) expect({ surface, ratio: contrast(tone, surface) >= 4.5 }).toEqual({ surface, ratio: true })
  })

  it('button text is readable on the gold primary button (4.5:1)', () => {
    expect(contrast('primary-foreground', 'primary')).toBeGreaterThanOrEqual(4.5)
  })

  it('the focus ring and input borders stand out from the page (3:1 for the ring)', () => {
    expect(contrast('ring', 'background')).toBeGreaterThanOrEqual(3)
    expect(contrast('ring', 'card')).toBeGreaterThanOrEqual(3)
  })

  it('keeps the gold brand accent visibly different in hue from the caution and low verdict tones', () => {
    const hue = (name: string) => token(name)[0]
    const distance = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))
    expect(distance(hue('gold'), hue('verdict-caution'))).toBeGreaterThanOrEqual(10)
    expect(distance(hue('terracotta'), hue('verdict-low'))).toBeGreaterThanOrEqual(20)
    expect(distance(hue('gold'), hue('verdict-low'))).toBeGreaterThanOrEqual(40)
  })
})
