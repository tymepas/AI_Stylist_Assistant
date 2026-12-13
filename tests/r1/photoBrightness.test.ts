/**
 * R1: the application's brightness measurement of a garment photo.
 *
 * Every image here is generated in the test with flat colours; no photograph is used. These are ENGINEERING fixtures:
 * they show what the measurement does, including where it is wrong on purpose (a dark garment on a dark background is
 * marked; a dim photo with a bright patch is not). They are not fashion-validation cases and say nothing about real
 * photographs.
 */

import { describe, expect, it, jest } from '@jest/globals'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

jest.mock('server-only', () => ({}), { virtual: true })

import { PHOTO_CHECKS_VERSION } from '@/lib/constants/photoChecks'
import { normalizeImage } from '@/lib/images/normalizeImage'
import {
  BRIGHTNESS_PERCENTILE,
  BRIGHTNESS_SAMPLE_PX,
  LOW_BRIGHTNESS_P99_MAX,
  classifyBrightness,
  lumaPercentile,
  measureBrightnessPercentile,
  measureGarmentBrightness,
  measureGarmentPhotos,
} from '@/lib/images/photoBrightness'

type Rgb = [number, number, number]
type Format = 'jpeg' | 'png' | 'webp'
const TYPE: Record<Format, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const W = 600
const H = 800

const flat = (rgb: Rgb, width = W, height = H) => sharp({ create: { width, height, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } })

/** A background with a centred "garment" rectangle covering `share` of the area, and optionally a small patch in a corner. */
async function scene({ background, garment, share = 0.45, patch, gain = 1, format = 'png' }: { background: Rgb; garment: Rgb; share?: number; patch?: { colour: Rgb; share: number }; gain?: number; format?: Format }): Promise<File> {
  const side = Math.sqrt(share)
  const gw = Math.round(W * side)
  const gh = Math.round(H * side)
  const layers = [{ input: await flat(garment, gw, gh).png().toBuffer(), left: Math.round((W - gw) / 2), top: Math.round((H - gh) / 2) }]
  if (patch) {
    const pside = Math.sqrt(patch.share)
    layers.push({ input: await flat(patch.colour, Math.max(1, Math.round(W * pside)), Math.max(1, Math.round(H * pside))).png().toBuffer(), left: 0, top: 0 })
  }
  const composed = await flat(background).composite(layers).png().toBuffer()
  // `gain` darkens the finished picture, as underexposure does: every value is multiplied.
  const bytes = await sharp(composed).linear(gain, 0).toFormat(format).toBuffer()
  return new File([new Uint8Array(bytes)], `fixture.${format}`, { type: TYPE[format] })
}

/** As the route does: normalise first, measure the normalised JPEG. */
async function measured(upload: File): Promise<{ p99: number | null; brightness: string }> {
  const normalised = (await normalizeImage(upload, 'garment.jpg')).file
  return { p99: await measureBrightnessPercentile(normalised), brightness: await measureGarmentBrightness(normalised) }
}

const NAVY: Rgb = [28, 36, 78]
const BLACK: Rgb = [16, 16, 20]
const WHITE: Rgb = [246, 246, 244]
const LIGHT_WALL: Rgb = [228, 226, 222]
const DARK_WALL: Rgb = [42, 40, 44]

describe('the calculation (no image library)', () => {
  it('uses integer Rec. 601 luma of the 8-bit values', () => {
    expect(lumaPercentile(Uint8Array.from([255, 0, 0]), 3)).toBe(76) // floor((299*255 + 500) / 1000)
    expect(lumaPercentile(Uint8Array.from([0, 255, 0]), 3)).toBe(150)
    expect(lumaPercentile(Uint8Array.from([0, 0, 255]), 3)).toBe(29)
    expect(lumaPercentile(Uint8Array.from([255, 255, 255]), 3)).toBe(255)
    expect(lumaPercentile(Uint8Array.from([140, 140, 140]), 3)).toBe(140)
  })

  it('takes the 99th percentile by nearest rank: the smallest value with at least ceil(0.99 N) pixels at or below it', () => {
    const grey = (values: number[]) => lumaPercentile(Uint8Array.from(values), 1)
    expect(BRIGHTNESS_PERCENTILE).toBe(0.99)
    // 100 pixels: rank 99. One bright pixel is above the rank; two reach it.
    expect(grey([...Array(99).fill(100), 200])).toBe(100)
    expect(grey([...Array(98).fill(100), 200, 200])).toBe(200)
    // 1,000 pixels: rank 990. Ten bright pixels (exactly 1%) are still above it; eleven are not.
    expect(grey([...Array(990).fill(60), ...Array(10).fill(250)])).toBe(60)
    expect(grey([...Array(989).fill(60), ...Array(11).fill(250)])).toBe(250)
    // The order of the pixels does not matter.
    expect(grey([200, ...Array(99).fill(100)])).toBe(100)
  })

  it('ignores an alpha channel and reads grey images as they are', () => {
    expect(lumaPercentile(Uint8Array.from([90, 0, 90, 255]), 2)).toBe(90)
    expect(lumaPercentile(Uint8Array.from([10, 20, 30, 0, 10, 20, 30, 255]), 4)).toBe(lumaPercentile(Uint8Array.from([10, 20, 30]), 3))
  })

  it('returns null, never a number, when there is nothing to measure', () => {
    expect(lumaPercentile(new Uint8Array(0), 3)).toBeNull()
    expect(lumaPercentile(Uint8Array.from([1, 2]), 3)).toBeNull()
    expect(lumaPercentile(Uint8Array.from([1, 2, 3]), 0)).toBeNull()
    expect(lumaPercentile(Uint8Array.from([1, 2, 3]), 5)).toBeNull()
    expect(lumaPercentile(Uint8Array.from([1, 2, 3]), 3, 0)).toBeNull()
    expect(lumaPercentile(Uint8Array.from([1, 2, 3]), 3, 1.5)).toBeNull()
  })

  it('the threshold is 140: at or below is low, 141 and above is not', () => {
    expect(LOW_BRIGHTNESS_P99_MAX).toBe(140)
    expect(BRIGHTNESS_SAMPLE_PX).toBe(256)
    expect([0, 1, 139, 140].map(classifyBrightness)).toEqual(['low', 'low', 'low', 'low'])
    expect([141, 142, 200, 255].map(classifyBrightness)).toEqual(['not_low', 'not_low', 'not_low', 'not_low'])
    // A flat picture exactly at the boundary, as pixels.
    expect(classifyBrightness(lumaPercentile(new Uint8Array(300).fill(140), 3) as number)).toBe('low')
    expect(classifyBrightness(lumaPercentile(new Uint8Array(300).fill(141), 3) as number)).toBe('not_low')
  })
})

describe('synthetic photographs, through normalisation as the route does', () => {
  it('1. a clearly darkened photograph is marked low', async () => {
    const result = await measured(await scene({ background: LIGHT_WALL, garment: NAVY, gain: 0.5 }))
    expect(result.brightness).toBe('low')
    expect(result.p99).toBeLessThanOrEqual(120)
  })

  it('2. the same photograph, normally lit, is not marked', async () => {
    const result = await measured(await scene({ background: LIGHT_WALL, garment: NAVY }))
    expect(result.brightness).toBe('not_low')
    expect(result.p99).toBeGreaterThanOrEqual(215)
  })

  it('3. KNOWN FALSE ALARM: a dark garment on a dark background is marked low although nothing is wrong with the lighting', async () => {
    const result = await measured(await scene({ background: DARK_WALL, garment: BLACK }))
    expect(result.brightness).toBe('low')
    // So is a close-up in which a dark garment fills the frame. The measurement reads the image, not the exposure.
    expect((await measured(await scene({ background: NAVY, garment: NAVY, share: 0.9 }))).brightness).toBe('low')
  })

  it('4. a dark garment on a bright background is not marked', async () => {
    const result = await measured(await scene({ background: LIGHT_WALL, garment: BLACK, share: 0.7 }))
    expect(result.brightness).toBe('not_low')
  })

  it('5. a light garment under poor illumination is marked low', async () => {
    const result = await measured(await scene({ background: LIGHT_WALL, garment: WHITE, gain: 0.4 }))
    expect(result.brightness).toBe('low')
    expect(result.p99).toBeLessThanOrEqual(105)
  })

  it('6. a small bright region does not hide a dark photo; KNOWN MISS: a larger one does', async () => {
    // 0.3% of the picture is a bright patch (a glint, a small label): still low.
    expect((await measured(await scene({ background: DARK_WALL, garment: BLACK, patch: { colour: [255, 255, 255], share: 0.003 } }))).brightness).toBe('low')
    // 4% of the picture is bright (a lamp, a window): the photo is as dark as before and is NOT marked.
    expect((await measured(await scene({ background: DARK_WALL, garment: BLACK, patch: { colour: [255, 255, 255], share: 0.04 } }))).brightness).toBe('not_low')
  })

  it('7. transparency is measured as it looks on white, because normalisation flattens it', async () => {
    const garment = await flat(BLACK, 300, 400).png().toBuffer()
    // A dark garment on a fully transparent background: reads as a dark garment on white. KNOWN MISS.
    const cutout = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: garment, left: 150, top: 200 }]).png().toBuffer()
    expect((await measured(new File([new Uint8Array(cutout)], 'cutout.png', { type: 'image/png' }))).brightness).toBe('not_low')
    // A wholly dark picture that is 90% opaque: about 10% white shows through, and it is still dark.
    const veil = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 16, g: 16, b: 20, alpha: 0.9 } } }).png().toBuffer()
    const veiled = await measured(new File([new Uint8Array(veil)], 'veil.png', { type: 'image/png' }))
    expect(veiled.brightness).toBe('low')
    expect(veiled.p99).toBeGreaterThan(16)
    // A wholly dark picture that is 25% opaque: mostly white shows through.
    const faint = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 16, g: 16, b: 20, alpha: 0.25 } } }).png().toBuffer()
    expect((await measured(new File([new Uint8Array(faint)], 'faint.png', { type: 'image/png' }))).brightness).toBe('not_low')
  })

  it('8. flat pictures either side of the boundary, after JPEG encoding', async () => {
    const flatPicture = async (value: number) => measured(new File([new Uint8Array(await flat([value, value, value]).png().toBuffer())], 'flat.png', { type: 'image/png' }))
    const below = await flatPicture(138)
    const above = await flatPicture(143)
    expect(below.brightness).toBe('low')
    expect(above.brightness).toBe('not_low')
    // JPEG keeps a flat grey within one step, so the exact boundary is tested on pixels above, not here.
    expect(Math.abs((below.p99 as number) - 138)).toBeLessThanOrEqual(1)
    expect(Math.abs((above.p99 as number) - 143)).toBeLessThanOrEqual(1)
  })

  it.each(['jpeg', 'png', 'webp'] as const)('9. the result is the same for a %s upload', async (format) => {
    expect((await measured(await scene({ background: LIGHT_WALL, garment: NAVY, format }))).brightness).toBe('not_low')
    expect((await measured(await scene({ background: LIGHT_WALL, garment: NAVY, gain: 0.5, format }))).brightness).toBe('low')
  })

  it('is deterministic: the same photo gives the same number every time', async () => {
    const normalised = (await normalizeImage(await scene({ background: LIGHT_WALL, garment: NAVY, gain: 0.5 }), 'garment.jpg')).file
    const values = [await measureBrightnessPercentile(normalised), await measureBrightnessPercentile(normalised), await measureBrightnessPercentile(normalised)]
    expect(new Set(values).size).toBe(1)
  })

  it('the committed synthetic e2e garment images are not marked', async () => {
    const dir = path.resolve(__dirname, '../../e2e/fixtures/images')
    for (const [name, type] of [['garment-jacket.png', 'image/png'], ['garment-shirt.webp', 'image/webp'], ['garment-trousers.jpg', 'image/jpeg']] as const) {
      expect((await measured(new File([new Uint8Array(fs.readFileSync(path.join(dir, name)))], name, { type }))).brightness).toBe('not_low')
    }
  })
})

describe('10. failure: unavailable, never a guess and never an exception', () => {
  const notAnImage = new File([new TextEncoder().encode('this is not an image')], 'garment.jpg', { type: 'image/jpeg' })

  it('bytes that are not an image', async () => {
    await expect(measureBrightnessPercentile(notAnImage)).resolves.toBeNull()
    await expect(measureGarmentBrightness(notAnImage)).resolves.toBe('unavailable')
  })

  it('an empty file and a truncated JPEG', async () => {
    await expect(measureGarmentBrightness(new File([], 'garment.jpg', { type: 'image/jpeg' }))).resolves.toBe('unavailable')
    const whole = Buffer.from(await (await normalizeImage(await scene({ background: LIGHT_WALL, garment: NAVY }), 'garment.jpg')).file.arrayBuffer())
    const truncated = new File([new Uint8Array(whole.subarray(0, Math.floor(whole.length / 3)))], 'garment.jpg', { type: 'image/jpeg' })
    await expect(measureGarmentBrightness(truncated)).resolves.toBe('unavailable')
  })

  it('a file whose bytes cannot be read', async () => {
    const unreadable = { arrayBuffer: async () => { throw new Error('read failed') } } as unknown as File
    await expect(measureGarmentBrightness(unreadable)).resolves.toBe('unavailable')
    await expect(measureGarmentPhotos([unreadable])).resolves.toEqual({ version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'unavailable' }] })
  })

  it('one photo that fails does not affect the others, and the order is kept', async () => {
    const good = (await normalizeImage(await scene({ background: LIGHT_WALL, garment: NAVY }), 'garment-1.jpg')).file
    const dark = (await normalizeImage(await scene({ background: LIGHT_WALL, garment: NAVY, gain: 0.5 }), 'garment-3.jpg')).file
    await expect(measureGarmentPhotos([good, notAnImage, dark])).resolves.toEqual({
      version: PHOTO_CHECKS_VERSION,
      garment_images: [{ image: 1, brightness: 'not_low' }, { image: 2, brightness: 'unavailable' }, { image: 3, brightness: 'low' }],
    })
  })

  it('nothing is written to a log, whatever happens', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => jest.spyOn(console, method).mockImplementation(() => undefined))
    await measureGarmentPhotos([notAnImage, (await normalizeImage(await scene({ background: LIGHT_WALL, garment: NAVY, gain: 0.5 }), 'garment.jpg')).file])
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
    for (const spy of spies) spy.mockRestore()
  })
})

describe('11 and 12. several garment photos: each is measured on its own', () => {
  it('one dark photo among several is reported as that photo only', async () => {
    const lit = async (name: string) => (await normalizeImage(await scene({ background: LIGHT_WALL, garment: NAVY }), name)).file
    const dark = (await normalizeImage(await scene({ background: LIGHT_WALL, garment: NAVY, gain: 0.5 }), 'garment-2.jpg')).file
    const checks = await measureGarmentPhotos([await lit('garment-1.jpg'), dark, await lit('garment-3.jpg')])
    expect(checks.garment_images.map((entry) => entry.brightness)).toEqual(['not_low', 'low', 'not_low'])
    expect(checks.garment_images.map((entry) => entry.image)).toEqual([1, 2, 3])
  })

  it('no photo, no entry', async () => {
    await expect(measureGarmentPhotos([])).resolves.toEqual({ version: PHOTO_CHECKS_VERSION, garment_images: [] })
  })
})
