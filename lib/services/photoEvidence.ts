import { z } from 'zod'
import { MAX_GARMENT_IMAGES, garmentCountProblem, type GarmentMode } from '@/lib/constants/garmentModes'
import { PHOTO_BRIGHTNESS, PHOTO_CHECKS_VERSION, type PhotoChecks } from '@/lib/constants/photoChecks'
import { LIMIT_LABELS, capitalise, photoName } from '@/lib/services/visualEvidenceDisplay'
import type { ImageLimitation, Observations } from '@/types/schema'

/**
 * Photo evidence: how the report states what is known about the garment photos (R1).
 *
 * ADVISORY ONLY, and kept apart from the garment's suitability. The verdict, the score, the band and the six ratings
 * are what `computeVerdict` and the model gave; nothing here reads or changes them. A dark photo never lowers a
 * rating, a score or a band.
 *
 * Two different sources are worded differently and never merged:
 * - MEASURED BY THE APPLICATION: the brightness of each garment photo (`photo_checks`, lib/images/photoBrightness.ts);
 * - REPORTED BY THE MODEL: the image limits in the validated observations.
 * A measured value is never presented as something the model observed, and never written into the observations.
 *
 * What it does not say: that a photo is good, or that the application checked its quality. The application measures
 * brightness and nothing else. "No low-brightness warning was triggered, and the model reported no photo
 * limitations" is written only when both halves are supported: every garment photo was measured and none was low,
 * and the model's observations are available and list no limit. A measurement that failed is never worded as a
 * check that passed, and missing observations are never worded as the model finding nothing.
 *
 * Every sentence is fixed text. Used by the server (summary text) and by the browser (the report section).
 */

const photoCheckSchema = z.object({
  image: z.number().int().min(1).max(MAX_GARMENT_IMAGES),
  brightness: z.enum(PHOTO_BRIGHTNESS),
})

const photoChecksSchema = z.object({
  version: z.literal(PHOTO_CHECKS_VERSION),
  garment_images: z.array(photoCheckSchema).min(1).max(MAX_GARMENT_IMAGES),
})

/** What the photo checks must agree with: the garment mode of the result and, when available, its observations. */
export interface PhotoChecksContext {
  garmentMode?: GarmentMode
  observations?: Observations
}

/**
 * The photo checks as the report may use them, or undefined. Anything that is not exactly the known shape is dropped
 * whole: an unknown version, an unknown value, an extra key, a photo numbered out of order or twice. With a `context`
 * the block must also fit the result it belongs to: as many photos as the garment mode allows (one for a single
 * garment, two or three for views or an outfit) and, when the observations are available, exactly as many as they
 * describe. A dropped block leaves the result as it was before the field existed; it never invalidates the verdict
 * and nothing is filled in.
 */
export function sanitizePhotoChecks(value: unknown, context?: PhotoChecksContext): PhotoChecks | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  if (Object.keys(value).some((key) => key !== 'version' && key !== 'garment_images')) return undefined
  const parsed = photoChecksSchema.safeParse(value)
  if (!parsed.success) return undefined
  const entries = (value as { garment_images: unknown[] }).garment_images
  if (entries.some((entry) => typeof entry !== 'object' || entry === null || Object.keys(entry).some((key) => key !== 'image' && key !== 'brightness'))) return undefined
  // One entry per garment photo, numbered 1, 2, 3 in order.
  if (parsed.data.garment_images.some((entry, index) => entry.image !== index + 1)) return undefined
  if (context) {
    const count = parsed.data.garment_images.length
    // A result without a garment mode is a single-garment result, as everywhere else.
    if (garmentCountProblem(context.garmentMode ?? 'single', count) !== null) return undefined
    const observed = context.observations?.availability === 'available' && Array.isArray(context.observations.images) ? context.observations.images : null
    if (observed && (observed.length !== count || observed.some((entry, index) => entry.image !== index + 1))) return undefined
  }
  return { version: PHOTO_CHECKS_VERSION, garment_images: parsed.data.garment_images.map(({ image, brightness }) => ({ image, brightness })) }
}

/** The garment photos whose measured brightness is low, by number. */
export function measuredLowBrightness(photoChecks: PhotoChecks | undefined): number[] {
  return (photoChecks?.garment_images ?? []).filter((entry) => entry.brightness === 'low').map((entry) => entry.image)
}

/** "the garment photo", "view 2", "views 1 and 3", "items 1, 2 and 3". Each photo is named; none is implied. */
export function photoNames(mode: GarmentMode | undefined, images: readonly number[]): string {
  if (mode !== 'same_garment_views' && mode !== 'outfit_items') return photoName(mode, images[0] ?? 1)
  if (images.length === 1) return photoName(mode, images[0])
  const noun = mode === 'same_garment_views' ? 'views' : 'items'
  const numbers = images.map(String)
  return `${noun} ${numbers.slice(0, -1).join(', ')} and ${numbers[numbers.length - 1]}`
}

/** The sentence for "Things to consider" when a photo's measured brightness is low. */
export function measuredBrightnessSentence(mode: GarmentMode | undefined, images: readonly number[]): string {
  return `${capitalise(photoNames(mode, images))} ${images.length > 1 ? 'have' : 'has'} low measured brightness, which may make colour and garment details harder to assess.`
}

/** Only when every garment photo was measured and none was low, and the model's observations are available and list no limit. */
export const NO_PHOTO_LIMITATION = 'No low-brightness warning was triggered, and the model reported no photo limitations.'
/** Every garment photo was measured and none was low; nothing can be said for the model (its observations are not available). */
export const NO_LOW_BRIGHTNESS = 'No low-brightness warning was triggered.'
export const NO_REPORTED_LIMITATION = 'The model reported no photo limitations.'
export const OBSERVATIONS_NOT_AVAILABLE = "The model's photo observations are not available for this result."
/** Shown with every photo-evidence section: what the two sources are, and that neither verifies the photos. */
export const PHOTO_EVIDENCE_CAVEAT = 'The application measures brightness only; other limits are reported by the model. Neither is a check of overall photo quality, and neither changes the ratings or the verdict.'

/** Limits that describe the photograph. Text in a photo is not a limit of the evidence. */
function photographicLimits(limits: readonly ImageLimitation[]): ImageLimitation[] {
  return limits.filter((limit) => limit !== 'image_text')
}

export type PhotoEvidenceBasis = 'measured' | 'reported' | 'both' | 'none'

export interface PhotoEvidence {
  /** Where a stated limitation comes from. `none`: nothing was detected or reported. */
  basis: PhotoEvidenceBasis
  /** Garment photos the application could not measure. */
  unmeasured: number[]
  /** Fixed sentences, each naming its source. Never empty. */
  lines: string[]
}

/**
 * What the report says about the photo evidence, or null for a result without photo checks (every result from
 * before R1, and any result whose checks were malformed): such a report reads exactly as it did.
 *
 * Each affected photo is named. One dark view among several is stated as that view, never as "the photos".
 */
export function describePhotoEvidence({ garmentMode, observations, photoChecks }: { garmentMode?: GarmentMode; observations?: Observations; photoChecks?: PhotoChecks }): PhotoEvidence | null {
  if (!photoChecks) return null
  const mode = garmentMode ?? 'single'
  const low = measuredLowBrightness(photoChecks)
  const unmeasured = photoChecks.garment_images.filter((entry) => entry.brightness === 'unavailable').map((entry) => entry.image)
  const lines: string[] = []

  if (low.length > 0) lines.push(`Measured by the application: ${photoNames(mode, low)} ${low.length > 1 ? 'have' : 'has'} low brightness.`)
  if (unmeasured.length > 0) lines.push(`Brightness could not be measured for ${photoNames(mode, unmeasured)}.`)

  const observed = observations?.availability === 'available' && Array.isArray(observations.images) ? observations.images : null
  const reported: string[] = []
  if (observed) {
    const several = observed.length > 1
    for (const entry of observed) {
      const where = several ? ` (${photoName(mode, entry.image)})` : ''
      for (const limit of photographicLimits(entry.limits)) reported.push(`${LIMIT_LABELS[limit].toLowerCase()}${where}`)
      if (entry.identification === 'uncertain') reported.push(`garment not clearly identified${where}`)
      if (entry.identification === 'not_visible') reported.push(`garment not identified${where}`)
      if (entry.colour_status === 'uncertain' && !entry.limits.includes('lighting')) reported.push(`colour uncertain${where}`)
      if (entry.colour_status === 'not_visible') reported.push(`colour not visible${where}`)
    }
  }
  const reportedOnce = [...new Set(reported)]
  if (reportedOnce.length > 0) lines.push(`Reported by the model: ${reportedOnce.join('; ')}.`)
  if (!observed) lines.push(OBSERVATIONS_NOT_AVAILABLE)

  const basis: PhotoEvidenceBasis = low.length > 0 && reportedOnce.length > 0 ? 'both' : low.length > 0 ? 'measured' : reportedOnce.length > 0 ? 'reported' : 'none'
  const everyPhotoMeasuredNotLow = low.length === 0 && unmeasured.length === 0
  if (basis === 'none') {
    // Each half is stated only when it is supported.
    if (everyPhotoMeasuredNotLow && observed) return { basis, unmeasured, lines: [NO_PHOTO_LIMITATION] }
    // Measured without a warning, but the model's observations are missing: nothing is claimed for the model.
    if (everyPhotoMeasuredNotLow) lines.unshift(NO_LOW_BRIGHTNESS)
    // A photo could not be measured: that is not a check that passed. What the model reported can still be said.
    else if (observed) lines.push(NO_REPORTED_LIMITATION)
  }
  return { basis, unmeasured, lines }
}
