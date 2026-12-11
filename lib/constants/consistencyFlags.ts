/**
 * The fixed vocabulary of consistency flags (lib/services/consistencyService.ts). One list, read by the response
 * type, by the browser's response validation and by benchmark manifests, so no consumer can accept a code the others
 * do not know. A flag whose code is not listed here is dropped by the browser, never shown.
 *
 * Stage 3B-4a added `excellent_despite_image_limit` and `person_photo_cited`. A browser built before that drops them,
 * as it drops any code it does not know; the result and its verdict are unaffected.
 */
export const CONSISTENCY_FLAG_CODES = [
  'colour_not_observed',
  'occasion_not_selected',
  'confident_on_partial_evidence',
  'excellent_despite_image_limit',
  'person_photo_cited',
] as const

export type ConsistencyFlagCode = (typeof CONSISTENCY_FLAG_CODES)[number]
