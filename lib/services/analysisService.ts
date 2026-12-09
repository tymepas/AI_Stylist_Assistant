// AnalysisService
// -----------------------------------------------------------------------------
// Phase 1 MOCK ONLY. No real AI model is called anywhere in this file.
// The shape of every returned object matches AI_OUTPUT_SCHEMA.md exactly.
// The weighted verdict formula matches PRD.md "Verdict Calculation (v1)".
// -----------------------------------------------------------------------------

import {
  Dimensions,
  DimensionResult,
  AnalysisResult,
  CompleteAnalysisResult,
  UnableToAnalyzeResult,
  OverallRecommendation,
  ImageMeta,
  StyleProfile,
} from '@/types/schema'
import { MAX_STYLE_PROFILE_BYTES, utf8ByteLength } from '@/lib/services/requestLimits'

const RATING_SCORES: Record<string, number> = {
  Excellent: 5,
  Good: 4,
  Fair: 3,
  Poor: 2,
}

// Only 5 of the 6 dimensions are part of the weighted formula per PRD.md.
// "style" (Style Consistency) is displayed but excluded from the calculation,
// exactly as specified in the PRD's Verdict Calculation table.
// The weights are whole percentages (30% is 30), so every sum below is an exact integer.
const DIMENSION_WEIGHTS: Record<string, number> = {
  occasion: 30,
  formality: 25,
  style_preference_match: 20,
  color: 15,
  seasonality: 10,
}

/** A verdict: the band and the score shown with it. Nothing else is ever returned or sent. */
export type Verdict = {
  overall_recommendation: OverallRecommendation
  verdict_score: number
}

/**
 * The weighted score, from the five weighted ratings and nothing else, in whole tenths;
 * null when none of them could be rated.
 *
 * score = Σ(rating score × weight) / Σ(weight), over the weighted dimensions that were
 * rated; rounded half up to one decimal. Unable to Evaluate is missing evidence, not a
 * rating: it is left out and the remaining weights are renormalised.
 *
 * Integer arithmetic throughout (backlog D). With fractional weights the sum is a binary
 * floating-point approximation, and a score exactly half-way between two tenths could
 * land just below it and round down: 43 of the 3,125 weighted combinations were shown
 * 0.1 too low, and two of them one band too low. Here the weighted sum S and the active
 * weight W are integers (S ≤ 5 × 100 = 500, W ≤ 100), the score in tenths is the
 * fraction 10·S / W, and it is rounded half up by quotient and remainder: exact for every
 * input, with every intermediate value (≤ 5,000) far inside the safe integer range.
 */
function weightedScoreTenths(dimensions: Dimensions): number | null {
  let weightedSum = 0
  let weightTotal = 0

  Object.keys(DIMENSION_WEIGHTS).forEach((key) => {
    const dim = (dimensions as unknown as Record<string, DimensionResult>)[key]
    const weight = DIMENSION_WEIGHTS[key]
    if (dim && dim.rating !== 'Unable to Evaluate') {
      weightedSum += RATING_SCORES[dim.rating] * weight
      weightTotal += weight
    }
  })

  if (weightTotal === 0) return null

  // Round half up to whole tenths: 10·S / W = quotient + remainder / W.
  const numerator = 10 * weightedSum
  const remainder = numerator % weightTotal
  const quotient = (numerator - remainder) / weightTotal
  return 2 * remainder >= weightTotal ? quotient + 1 : quotient
}

/** The band of a score in whole tenths: floors 4.5, 3.5 and 2.5. */
function bandOf(tenths: number): OverallRecommendation {
  if (tenths >= 45) return 'Highly Recommended'
  if (tenths >= 35) return 'Recommended'
  if (tenths >= 25) return 'Consider Alternatives'
  return 'Not Recommended'
}

/** No weighted dimension could be rated: Consider Alternatives with a score of 0, in every scoring version. */
const NOTHING_RATED: Verdict = { overall_recommendation: 'Consider Alternatives', verdict_score: 0 }

/**
 * `verdict-score/2`, FROZEN. The calculation every result before Stage 3B-1 was made with: the
 * weighted score and its band, with no cap. Kept unchanged so that historical results and recorded
 * evaluations can be replayed by the rules they were made under; never used for a new result.
 */
export function computeVerdictV2(dimensions: Dimensions): Verdict {
  const tenths = weightedScoreTenths(dimensions)
  if (tenths === null) return { ...NOTHING_RATED }
  return { overall_recommendation: bandOf(tenths), verdict_score: tenths / 10 }
}

/** Why a cap applies. Fixed codes, derived from the ratings alone. */
export type VerdictCapReason = 'occasion_and_formality_poor' | 'occasion_poor' | 'formality_poor' | 'occasion_unable_to_evaluate'

/**
 * The verdict caps of `verdict-score/3` (Stage 3B-1, policy P7), in whole tenths. A cap is an
 * upper limit on the score; the band is still the band of the (capped) score.
 *
 * - Occasion fit or formality Poor: at most 3.4 (Consider Alternatives). One Poor on its own is
 *   a strong signal, not a rejection.
 * - Occasion fit and formality both Poor: at most 2.4 (Not Recommended).
 * - Occasion fit Unable to Evaluate: at most 3.4. A garment cannot be recommended for an occasion
 *   whose fit could not be assessed. Formality Unable to Evaluate is NOT capped: the occasion rating
 *   still judges the setting, so a missing formality rating is only missing evidence (it is left
 *   out and the weights are renormalised, as before). This asymmetry is deliberate.
 *
 * Unable to Evaluate is never treated as a rating: it is never read as Poor, and it never triggers
 * a Poor cap.
 */
const VERDICT_CAPS: ReadonlyArray<{ reason: VerdictCapReason; limitTenths: number; applies: (occasion: string | undefined, formality: string | undefined) => boolean }> = [
  { reason: 'occasion_and_formality_poor', limitTenths: 24, applies: (occasion, formality) => occasion === 'Poor' && formality === 'Poor' },
  { reason: 'occasion_poor', limitTenths: 34, applies: (occasion, formality) => occasion === 'Poor' && formality !== 'Poor' },
  { reason: 'formality_poor', limitTenths: 34, applies: (occasion, formality) => formality === 'Poor' && occasion !== 'Poor' },
  { reason: 'occasion_unable_to_evaluate', limitTenths: 34, applies: (occasion) => occasion === undefined || occasion === 'Unable to Evaluate' },
]

/** A cap that lowered the score: the limit, every reason for it, and the score before it. */
export interface VerdictCap {
  /** The highest score the cap allows, for example 3.4. */
  limit: number
  /** The rules that set this limit. More than one when they agree (formality Poor and occasion not evaluated). */
  reasons: VerdictCapReason[]
  /** The weighted score before the cap. Always higher than `limit`. */
  uncapped_score: number
}

function ratingOf(dimensions: Dimensions, key: 'occasion' | 'formality'): string | undefined {
  return (dimensions as unknown as Record<string, DimensionResult | undefined>)[key]?.rating
}

/**
 * The cap `verdict-score/3` applied to these ratings, or null when none lowered the score: no cap
 * applies, the weighted score is already at or below it, or nothing was rated (the all-unrated
 * result is unchanged). Deterministic, from the ratings alone, so the browser derives the same
 * explanation from the same ratings without any field in the response.
 */
export function verdictCap(dimensions: Dimensions): VerdictCap | null {
  const tenths = weightedScoreTenths(dimensions)
  if (tenths === null) return null
  const occasion = ratingOf(dimensions, 'occasion')
  const formality = ratingOf(dimensions, 'formality')
  const applicable = VERDICT_CAPS.filter((cap) => cap.applies(occasion, formality))
  if (applicable.length === 0) return null
  const limitTenths = Math.min(...applicable.map((cap) => cap.limitTenths))
  if (tenths <= limitTenths) return null
  return {
    limit: limitTenths / 10,
    reasons: applicable.filter((cap) => cap.limitTenths === limitTenths).map((cap) => cap.reason),
    uncapped_score: tenths / 10,
  }
}

/**
 * The verdict, `verdict-score/3` (Stage 3B-1): the `verdict-score/2` weighted score, then the
 * lowest applicable cap (VERDICT_CAPS), as min(score, cap); the band is the band of the result.
 * The formula, rating values, renormalisation, rounding and band floors are those of
 * `verdict-score/2`, unchanged. When nothing weighted could be rated the result is still
 * Consider Alternatives with a score of 0.
 *
 * Reads the six ratings and nothing else: never the model's explanations or confidence, Style
 * DNA, the Shopping Advisor or any other block, so none of them can move the score or the band.
 */
export function computeVerdict(dimensions: Dimensions): Verdict {
  const tenths = weightedScoreTenths(dimensions)
  if (tenths === null) return { ...NOTHING_RATED }
  const cap = verdictCap(dimensions)
  const capped = cap === null ? tenths : Math.min(tenths, Math.round(cap.limit * 10))
  return { overall_recommendation: bandOf(capped), verdict_score: capped / 10 }
}

/** The calculation of each scoring version this code can reproduce, for replaying historical results. */
export const VERDICT_CALCULATIONS = {
  'verdict-score/2': computeVerdictV2,
  'verdict-score/3': computeVerdict,
} as const satisfies Record<string, (dimensions: Dimensions) => Verdict>

export type ReproducibleScoringVersion = keyof typeof VERDICT_CALCULATIONS

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_SIZE_BYTES = 10 * 1024 * 1024
const MIN_IMAGE_DIMENSION = 512

function createEmptyStyleProfile(): StyleProfile {
  return { preferredStyles: [], favoriteColors: [], occasionPreferences: [] }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

/** Safely parses the optional multipart style profile without blocking users who have not saved one. */
export function parseStyleProfile(value: unknown): { valid: boolean; profile: StyleProfile; message?: string } {
  if (value === null || value === undefined || value === '') {
    return { valid: true, profile: createEmptyStyleProfile() }
  }
  if (typeof value !== 'string') {
    return { valid: false, profile: createEmptyStyleProfile(), message: 'Style profile data is invalid.' }
  }
  // Bounds prompt tokens and reserved spend; a full UI profile is about 1.2 KB.
  if (utf8ByteLength(value) > MAX_STYLE_PROFILE_BYTES) {
    return { valid: false, profile: createEmptyStyleProfile(), message: 'Style profile data is invalid.' }
  }

  try {
    const profile: unknown = JSON.parse(value)
    if (
      !profile ||
      typeof profile !== 'object' ||
      !isStringArray((profile as StyleProfile).preferredStyles) ||
      !isStringArray((profile as StyleProfile).favoriteColors) ||
      !isStringArray((profile as StyleProfile).occasionPreferences)
    ) {
      return { valid: false, profile: createEmptyStyleProfile(), message: 'Style profile data is invalid.' }
    }
    return { valid: true, profile: profile as StyleProfile }
  } catch {
    return { valid: false, profile: createEmptyStyleProfile(), message: 'Style profile data is invalid.' }
  }
}

type ImageDimensions = { width: number; height: number }

function bytesMatch(bytes: Uint8Array, offset: number, expected: number[]): boolean {
  return expected.every((value, index) => bytes[offset + index] === value)
}

function readUint24LittleEndian(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16)
}

function getPngDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (!bytesMatch(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) || !bytesMatch(bytes, 12, [0x49, 0x48, 0x44, 0x52]) || bytes.length < 24) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

function getJpegDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (!bytesMatch(bytes, 0, [0xff, 0xd8])) return null

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 2
  const startOfFrameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])

  while (offset + 9 <= bytes.length) {
    while (bytes[offset] === 0xff) offset += 1
    const marker = bytes[offset]
    offset += 1

    // Standalone JPEG markers do not have a segment length.
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (offset + 2 > bytes.length) return null

    const segmentLength = view.getUint16(offset)
    if (segmentLength < 2 || offset + segmentLength > bytes.length) return null
    if (startOfFrameMarkers.has(marker)) {
      if (segmentLength < 8) return null
      return { height: view.getUint16(offset + 3), width: view.getUint16(offset + 5) }
    }
    offset += segmentLength
  }

  return null
}

function getWebpDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (!bytesMatch(bytes, 0, [0x52, 0x49, 0x46, 0x46]) || !bytesMatch(bytes, 8, [0x57, 0x45, 0x42, 0x50]) || bytes.length < 30) return null

  if (bytesMatch(bytes, 12, [0x56, 0x50, 0x38, 0x58])) { // VP8X
    return {
      width: readUint24LittleEndian(bytes, 24) + 1,
      height: readUint24LittleEndian(bytes, 27) + 1,
    }
  }

  if (bytesMatch(bytes, 12, [0x56, 0x50, 0x38, 0x20])) { // VP8
    if (!bytesMatch(bytes, 23, [0x9d, 0x01, 0x2a])) return null
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
  }

  if (bytesMatch(bytes, 12, [0x56, 0x50, 0x38, 0x4c]) && bytes[20] === 0x2f) { // VP8L
    const packed = (bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24)) >>> 0
    return { width: (packed & 0x3fff) + 1, height: ((packed >>> 14) & 0x3fff) + 1 }
  }

  return null
}

function getImageDimensions(bytes: Uint8Array, type: string): ImageDimensions | null {
  if (type === 'image/jpeg') return getJpegDimensions(bytes)
  if (type === 'image/png') return getPngDimensions(bytes)
  if (type === 'image/webp') return getWebpDimensions(bytes)
  return null
}

export function validateImageMeta(meta: ImageMeta | undefined | null): { valid: boolean; message?: string } {
  if (!meta || !meta.type) return { valid: false, message: 'Image data is missing.' }
  if (!ALLOWED_TYPES.includes(meta.type)) {
    return { valid: false, message: 'Please upload a JPEG, PNG, or WEBP image.' }
  }
  if (!meta.size || meta.size <= 0) {
    return { valid: false, message: 'The uploaded file appears to be empty.' }
  }
  if (meta.size > MAX_SIZE_BYTES) {
    return { valid: false, message: 'Image must be smaller than 10MB.' }
  }
  return { valid: true }
}

/** Validates a multipart upload's MIME metadata, bytes, and decoded dimensions. */
export async function validateImageFile(file: File | undefined | null): Promise<{ valid: boolean; message?: string }> {
  if (!file) return { valid: false, message: 'Image data is missing.' }

  const metaCheck = validateImageMeta({ name: file.name, type: file.type, size: file.size })
  if (!metaCheck.valid) return metaCheck

  const bytes = new Uint8Array(await file.arrayBuffer())
  const dimensions = getImageDimensions(bytes, file.type)
  if (!dimensions) {
    return { valid: false, message: 'The uploaded file is not a valid JPEG, PNG, or WEBP image.' }
  }
  if (dimensions.width < MIN_IMAGE_DIMENSION || dimensions.height < MIN_IMAGE_DIMENSION) {
    return { valid: false, message: 'Image must be at least 512×512 pixels.' }
  }

  return { valid: true }
}

function buildMockA(): CompleteAnalysisResult {
  const dimensions: Dimensions = {
    occasion: {
      rating: 'Excellent',
      reason: 'The tailored blazer and trousers align closely with the professional formality this interview calls for.',
      confidence: 'High',
    },
    color: {
      rating: 'Excellent',
      reason: "The deep navy tone reads as polished and pairs well with a wide range of skin tones for this setting.",
      confidence: 'High',
    },
    formality: {
      rating: 'Excellent',
      reason: 'The structured silhouette and clean lines match the formality expected for this occasion.',
      confidence: 'High',
    },
    seasonality: {
      rating: 'Good',
      reason: 'The fabric weight works for most of the year, though it may run warm in peak summer heat.',
      confidence: 'Medium',
    },
    style: {
      rating: 'Excellent',
      reason: 'The tailored, clean cut is consistent with a classic, minimalist aesthetic.',
      confidence: 'High',
    },
    style_preference_match: {
      rating: 'Good',
      reason: 'This closely matches your stated preference for classic, minimalist pieces.',
      confidence: 'High',
    },
  }
  const verdict = computeVerdict(dimensions)
  return {
    status: 'complete',
    dimensions,
    things_to_consider: [
      'A lighter undershirt could help if this will be worn somewhere warm.',
      'Keep accessories minimal to stay aligned with your stated style preference.',
    ],
    analysis_based_on: {
      considered: ['photo', 'garment', 'occasion', 'style_preference'],
      not_considered: ['price', 'material_quality', 'brand', 'durability', 'comfort'],
    },
    next_step: 'You can move forward with this purchase with confidence.',
    shopping_advisor: {
      availability: 'available',
      recommendations: [
        {
          title: 'Structured navy blazer',
          garment_type: 'suiting',
          color_direction: 'Deep navy or charcoal',
          style_direction: 'Clean tailoring with minimal detailing',
          rationale: 'A polished layer that supports professional settings while staying aligned with a classic, minimalist direction.',
          addresses: ['occasion', 'formality'],
          match_level: 'Excellent Match',
        },
        {
          title: 'Lightweight tailored shirt',
          garment_type: 'top',
          color_direction: 'Soft blue, white, or muted neutral',
          style_direction: 'Crisp, understated, and easy to layer',
          rationale: 'A lighter tailored option keeps the look professional while offering a more seasonally flexible alternative.',
          addresses: ['seasonality', 'style_preference_match'],
          match_level: 'Strong Match',
        },
      ],
    },
    ...verdict,
  }
}

function buildMockB(): CompleteAnalysisResult {
  const dimensions: Dimensions = {
    occasion: {
      rating: 'Poor',
      reason: 'A distressed denim jacket falls well short of the formality typically expected at a wedding.',
      confidence: 'High',
    },
    color: {
      rating: 'Fair',
      reason: 'The faded wash reads as casual and does not stand out appropriately for a formal event.',
      confidence: 'Medium',
    },
    formality: {
      rating: 'Poor',
      reason: 'This garment reads as casual streetwear, well below the formality this occasion calls for.',
      confidence: 'High',
    },
    seasonality: {
      rating: 'Fair',
      reason: 'The denim weight is reasonable for the season, though that is the only aspect that fits well.',
      confidence: 'Medium',
    },
    style: {
      rating: 'Poor',
      reason: 'The distressed, casual style clashes with the polished aesthetic this occasion calls for.',
      confidence: 'High',
    },
    style_preference_match: {
      rating: 'Poor',
      reason: "You stated a preference for classic, formal style. This distressed, casual jacket directly conflicts with that preference.",
      confidence: 'High',
    },
  }
  const verdict = computeVerdict(dimensions)
  return {
    status: 'complete',
    dimensions,
    things_to_consider: [
      'A tailored blazer or suit jacket would be a stronger fit for this occasion.',
      'Save this piece for casual, low-key outings where it fits your existing wardrobe better.',
    ],
    analysis_based_on: {
      considered: ['photo', 'garment', 'occasion', 'style_preference'],
      not_considered: ['price', 'material_quality', 'brand', 'durability', 'comfort'],
    },
    next_step: 'Consider a more formal alternative before purchasing.',
    shopping_advisor: {
      availability: 'available',
      recommendations: [
        {
          title: 'Tailored evening blazer',
          garment_type: 'suiting',
          color_direction: 'Navy, charcoal, or black',
          style_direction: 'Structured, polished, and free from distressing',
          rationale: 'A tailored evening layer is better suited to a wedding because it addresses the current formality and occasion mismatch.',
          addresses: ['occasion', 'formality'],
          match_level: 'Excellent Match',
        },
        {
          title: 'Refined formal shirt',
          garment_type: 'top',
          color_direction: 'White, ivory, or a muted solid',
          style_direction: 'Classic silhouette with minimal pattern',
          rationale: 'A refined shirt supports a more intentional formal look and avoids the casual streetwear signal of the current option.',
          addresses: ['style', 'style_preference_match'],
          match_level: 'Strong Match',
        },
      ],
    },
    ...verdict,
  }
}

function buildMockC(): UnableToAnalyzeResult {
  const variants = [
    'We could not clearly detect a person in the uploaded photo, so we are unable to evaluate fit and formality.',
    'The uploaded images are too low quality or too dark to reliably identify the garment details.',
  ]
  const reason = variants[Math.floor(Math.random() * variants.length)]
  return {
    status: 'unable_to_analyze',
    reason,
    confidence: 'Low',
    next_step: 'Please retake both photos in good lighting with the person and garment clearly visible, then try again.',
  }
}

// Rotates randomly across all three scenarios so every UI state is reachable.
export function getMockAnalysis(): AnalysisResult {
  const roll = Math.random()
  if (roll < 0.34) return buildMockA()
  if (roll < 0.68) return buildMockB()
  return buildMockC()
}
