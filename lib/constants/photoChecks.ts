/**
 * Photo checks: what the APPLICATION measured about the garment photos (R1, experimental, advisory only).
 *
 * This is application-derived metadata. It is kept apart from the model's observations on purpose: a measured value
 * is never written into `observations`, `evidence`, a confidence or a rating, and it is never read by the verdict
 * calculation. One vocabulary, read by the server that writes the field, by the browser that validates it and by the
 * report that words it.
 *
 * `photo-checks/1` holds one measurement: brightness. See lib/images/photoBrightness.ts for exactly what is measured
 * and what the result does and does not mean.
 */
export const PHOTO_CHECKS_VERSION = 'photo-checks/1'

/**
 * - `low`: the measured brightness of the photo is at or below the fixed threshold.
 * - `not_low`: it is above the threshold. This is NOT a statement that the photo is good, sharp or well lit.
 * - `unavailable`: the measurement could not be completed. Nothing is known.
 */
export const PHOTO_BRIGHTNESS = ['low', 'not_low', 'unavailable'] as const

export type PhotoBrightness = (typeof PHOTO_BRIGHTNESS)[number]

export interface GarmentPhotoCheck {
  /** The garment image, numbered from 1 in the order it was sent, like `observations.images[].image`. */
  image: number
  brightness: PhotoBrightness
}

export interface PhotoChecks {
  version: typeof PHOTO_CHECKS_VERSION
  /** One entry per garment photo, in order. The personal photo is never measured. */
  garment_images: GarmentPhotoCheck[]
}
