import 'server-only'
import sharp from 'sharp'
import { MAX_IMAGE_PIXELS } from '@/lib/images/normalizeImage'
import { PHOTO_CHECKS_VERSION, type PhotoBrightness, type PhotoChecks } from '@/lib/constants/photoChecks'

/**
 * Brightness of a garment photo, measured by the application (R1).
 *
 * EXPERIMENTAL AND ADVISORY. This is one number about one photo. It is not a validated exposure classifier, it says
 * nothing about blur, crop, focus or colour cast, and it says nothing about the garment. It never changes a rating,
 * a confidence, the score or the band: nothing here is read by `computeVerdict`.
 *
 * WHAT IS MEASURED
 * - The image: the NORMALISED JPEG (lib/images/normalizeImage.ts), the same bytes that are sent to the model.
 *   Transparency was already flattened onto white there, so a transparent upload is measured as it looks on white.
 * - Downsampling: decoded and scaled to fit inside BRIGHTNESS_SAMPLE_PX x BRIGHTNESS_SAMPLE_PX (aspect ratio kept,
 *   never enlarged, the library's default kernel), as 8-bit sRGB. Averaging dilutes a few isolated bright pixels.
 * - Luminance, per pixel: integer Rec. 601 luma of the gamma-encoded values,
 *   Y = floor((299 R + 587 G + 114 B + 500) / 1000). A one-channel image uses its value.
 * - Statistic: the 99th percentile of Y by nearest rank: the smallest v with at least ceil(0.99 N) pixels at or below v.
 * - Rule: `low` when that percentile is at most LOW_BRIGHTNESS_P99_MAX, otherwise `not_low`.
 *
 * WHY THE 99TH PERCENTILE: a dark garment on a light background has a low mean and a high 99th percentile, so it is
 * not marked; a photo with everything dark has both low.
 *
 * THE THRESHOLD was fixed once, before the expanded validation, from 21 synthetic studio-style images: the one
 * half-brightness photo measured about 121 and every other at least 203. 140 sits nearer the dark sample, to avoid
 * marking ordinary photos at the price of missing moderately dim ones. It is unverified on real photographs.
 *
 * KNOWN LIMITS: a dim photo with about 1% of bright pixels (a window, a lamp, a white label) is not marked; a dark
 * garment on a dark background with nothing bright in frame is marked although the photo may be fine.
 *
 * FAILURE: any error or timeout gives `unavailable`. It never throws, never blocks an analysis and never invents a
 * result. Nothing is logged or kept: no pixel, histogram, percentile, file name or size leaves this module.
 */

/** The longest side, in pixels, of the copy that is measured. */
export const BRIGHTNESS_SAMPLE_PX = 256
export const BRIGHTNESS_PERCENTILE = 0.99
/** `low` when the 99th-percentile luma is at most this; 141 and above is `not_low`. */
export const LOW_BRIGHTNESS_P99_MAX = 140
/** A measurement that takes longer than this is abandoned and reported as unavailable. */
export const BRIGHTNESS_TIMEOUT_SECONDS = 5

/**
 * The nearest-rank percentile of Rec. 601 luma over interleaved 8-bit pixels. Pure: no image library.
 * `channels` is 1 (grey), 2 (grey and alpha), 3 (RGB) or 4 (RGB and alpha); alpha is ignored. Returns null when
 * there is no whole pixel to measure.
 */
export function lumaPercentile(pixels: Uint8Array, channels: number, percentile: number = BRIGHTNESS_PERCENTILE): number | null {
  if (!Number.isInteger(channels) || channels < 1 || channels > 4) return null
  const count = Math.floor(pixels.length / channels)
  if (count === 0 || !(percentile > 0 && percentile <= 1)) return null
  const histogram = new Uint32Array(256)
  const colour = channels >= 3
  for (let index = 0; index < count; index += 1) {
    const at = index * channels
    const luma = colour ? Math.floor((299 * pixels[at] + 587 * pixels[at + 1] + 114 * pixels[at + 2] + 500) / 1000) : pixels[at]
    histogram[luma] += 1
  }
  const rank = Math.ceil(percentile * count)
  let seen = 0
  for (let value = 0; value < 256; value += 1) {
    seen += histogram[value]
    if (seen >= rank) return value
  }
  return 255
}

/** `low` at or below the threshold, `not_low` above it. */
export function classifyBrightness(p99: number): Exclude<PhotoBrightness, 'unavailable'> {
  return p99 <= LOW_BRIGHTNESS_P99_MAX ? 'low' : 'not_low'
}

/** The measured percentile of one normalised photo, or null when it could not be measured. Never throws. */
export async function measureBrightnessPercentile(file: File): Promise<number | null> {
  try {
    const input = Buffer.from(await file.arrayBuffer())
    const { data, info } = await sharp(input, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'error', sequentialRead: true, animated: false })
      .resize({ width: BRIGHTNESS_SAMPLE_PX, height: BRIGHTNESS_SAMPLE_PX, fit: 'inside', withoutEnlargement: true })
      .toColourspace('srgb')
      .raw()
      .timeout({ seconds: BRIGHTNESS_TIMEOUT_SECONDS })
      .toBuffer({ resolveWithObject: true })
    return lumaPercentile(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), info.channels)
  } catch {
    // Deliberately silent: nothing about the photo is logged, and the caller reports the measurement as unavailable.
    return null
  }
}

/** One garment photo: `low`, `not_low`, or `unavailable` when it could not be measured. Never throws. */
export async function measureGarmentBrightness(file: File): Promise<PhotoBrightness> {
  const p99 = await measureBrightnessPercentile(file)
  return p99 === null ? 'unavailable' : classifyBrightness(p99)
}

/**
 * The photo checks of a request: one entry per garment photo, in order. Pass the NORMALISED garment photos only;
 * the personal photo is never measured. Never throws: a photo that cannot be measured is `unavailable`.
 */
export async function measureGarmentPhotos(garments: readonly File[]): Promise<PhotoChecks> {
  const garment_images = []
  for (let index = 0; index < garments.length; index += 1) {
    let brightness: PhotoBrightness = 'unavailable'
    try {
      brightness = await measureGarmentBrightness(garments[index])
    } catch {
      brightness = 'unavailable'
    }
    garment_images.push({ image: index + 1, brightness })
  }
  return { version: PHOTO_CHECKS_VERSION, garment_images }
}
