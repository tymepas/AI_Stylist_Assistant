import { z } from 'zod'
import { utf16Min, utf16Max } from '@/lib/services/validation/utf16Length'
import { isGarmentMode } from '@/lib/constants/garmentModes'
import {
  COLOUR_FAMILIES,
  IMAGE_LIMITS,
  OBSERVATION_STATUSES,
  OBSERVED_CATEGORIES,
  PATTERNS,
  VIEW_AGREEMENT,
  VIEW_DIFFERENCES,
} from '@/lib/services/openai/observationsSchema'
import { EVIDENCE_DIMENSIONS, dimensionEvidenceSchema } from '@/lib/services/openai/ratingEvidenceSchema'
import { OUTFIT_COMPONENT_ASSESSMENTS } from '@/lib/services/openai/outfitComponentsSchema'
import { shoppingGarmentCategorySchema } from '@/lib/services/openai/shoppingRecommendationSchema'
import type {
  AnalysisResult,
  CompleteAnalysisResult,
  ConsistencyFlag,
  DimensionEvidence,
  Dimensions,
  Observations,
  OccasionContext,
  OutfitComponents,
  RatingEvidence,
  ShoppingAdvisor,
  UnableToAnalyzeResult,
} from '@/types/schema'

/**
 * Validation of an analysis response at the browser's trust boundary.
 *
 * The API validates and assembles every result before it sends it, but the
 * browser cannot assume the body it receives is that result: a proxy, a
 * version mismatch during a deployment or a future bug could deliver
 * something else. A body that only says `"status": "complete"` used to reach
 * the report, which then threw while rendering.
 *
 * Two kinds of data are treated differently, mirroring the server:
 *
 * - CORE: the six ratings, the calculated verdict and score, the next step,
 *   the considerations and the "based on" lists. If any of it is missing or
 *   malformed the whole response is refused. Nothing is filled in, no score
 *   is invented, and the verdict is never recomputed here: the browser shows
 *   the application's verdict or none at all.
 * - OPTIONAL blocks (observations, evidence, outfit notes, occasion context,
 *   consistency flags, Shopping Advisor). Each is checked on its own. A
 *   malformed block is marked unavailable (or left out, where the report
 *   already leaves it out for older results), exactly as the server degrades
 *   a block that fails its own validation. It never invalidates the verdict.
 *
 * Older result formats (analysis-output/1 and /3) lack the newer optional
 * blocks entirely; they validate unchanged.
 *
 * Nothing here logs: a response can contain personal descriptions.
 */

const RATINGS = ['Excellent', 'Good', 'Fair', 'Poor', 'Unable to Evaluate'] as const
const CONFIDENCES = ['High', 'Medium', 'Low'] as const
const RECOMMENDATIONS = ['Highly Recommended', 'Recommended', 'Consider Alternatives', 'Not Recommended'] as const
const DIMENSION_KEYS = EVIDENCE_DIMENSIONS
const dimensionKeySchema = z.enum(DIMENSION_KEYS)

// --- Core ------------------------------------------------------------------

/**
 * One rating as the report reads it. `reason` may be empty: the report states
 * "No explanation was given" rather than inventing one, so an empty reason is
 * a displayable fact, not a malformed result.
 *
 * Core fields check type and vocabulary only, never a length the server does
 * not enforce: a valid result the user has already paid for must never be
 * refused here for being long. (The API's own request and response limits
 * bound the body.)
 */
const dimensionSchema = z.object({
  rating: z.enum(RATINGS),
  reason: z.string(),
  confidence: z.enum(CONFIDENCES),
})

const dimensionsSchema = z.object({
  occasion: dimensionSchema,
  color: dimensionSchema,
  formality: dimensionSchema,
  seasonality: dimensionSchema,
  style: dimensionSchema,
  style_preference_match: dimensionSchema,
})

const textList = z.array(z.string())

const coreCompleteSchema = z.object({
  status: z.literal('complete'),
  dimensions: dimensionsSchema,
  things_to_consider: textList,
  analysis_based_on: z.object({ considered: textList, not_considered: textList }),
  next_step: z.string(),
  overall_recommendation: z.enum(RECOMMENDATIONS),
  // The score as the application calculated it, on its 0 to 5 scale. It is checked, never recalculated.
  verdict_score: z.number().finite().min(0).max(5),
})

const unableToAnalyzeSchema = z.object({
  status: z.literal('unable_to_analyze'),
  reason: z.string().trim().check(utf16Min(1)),
  confidence: z.enum(CONFIDENCES),
  next_step: z.string().trim().check(utf16Min(1)),
})

// --- Optional blocks ------------------------------------------------------

const statusSchema = z.enum(OBSERVATION_STATUSES)
const colourSchema = z.enum(COLOUR_FAMILIES)

const garmentObservationSchema = z.object({
  image: z.number().int().min(1).max(10),
  garment: z.string().check(utf16Max(120)).nullable(),
  category: z.enum(OBSERVED_CATEGORIES),
  identification: statusSchema,
  colours: z.object({ dominant: z.array(colourSchema).max(6), secondary: z.array(colourSchema).max(6) }),
  colour_status: statusSchema,
  pattern: z.enum(PATTERNS),
  details: z.array(z.string().check(utf16Max(120))).max(6),
  limits: z.array(z.enum(IMAGE_LIMITS)).max(IMAGE_LIMITS.length),
})

const observationsSchema = z.object({
  availability: z.enum(['available', 'unavailable']),
  images: z.array(garmentObservationSchema).max(10),
  views: z
    .object({
      same_garment: z.enum(VIEW_AGREEMENT),
      differences: z.array(z.enum(VIEW_DIFFERENCES)).max(VIEW_DIFFERENCES.length).optional(),
      conflicts: z.string().check(utf16Max(300)).optional(),
    })
    .optional(),
})

// The application's own profile text, so its shape is checked but not its length.
const occasionContextSchema = z.object({
  occasion: z.string().trim().check(utf16Min(1)),
  profile_version: z.string(),
  formality: z.string(),
  setting: z.string(),
  suits: z.string(),
  varies: z.string().optional(),
  season: z.string().optional(),
})

const consistencyFlagSchema = z.object({
  dimension: dimensionKeySchema,
  code: z.enum(['colour_not_observed', 'occasion_not_selected', 'confident_on_partial_evidence']),
  detail: z.string().check(utf16Max(200)).optional(),
})

const contributionSchema = z.object({
  supports: z.array(dimensionKeySchema).max(6),
  tension: z.array(dimensionKeySchema).max(6),
  unclear: z.array(dimensionKeySchema).max(6),
  cites: z.array(z.string().check(utf16Max(40))).max(10),
})

const outfitItemSchema = z.object({
  item: z.number().int().min(1).max(10),
  garment_type: shoppingGarmentCategorySchema,
  assessment: z.enum(OUTFIT_COMPONENT_ASSESSMENTS),
  note: z.string().check(utf16Max(600)),
  contribution: z.unknown().optional(),
})

const shoppingRecommendationSchema = z.object({
  title: z.string().trim().check(utf16Min(1), utf16Max(200)),
  garment_type: shoppingGarmentCategorySchema,
  color_direction: z.string().check(utf16Max(200)),
  style_direction: z.string().check(utf16Max(300)),
  rationale: z.string().check(utf16Max(600)),
  addresses: z.array(dimensionKeySchema).min(1).max(6),
  match_level: z.enum(['Excellent Match', 'Strong Match', 'Good Match', 'Possible Match']),
})

const UNAVAILABLE_ADVISOR: ShoppingAdvisor = { availability: 'unavailable', recommendations: [] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Missing or malformed: the advisor is unavailable. Individual malformed suggestions are dropped, never repaired. */
export function sanitizeShoppingAdvisor(value: unknown): ShoppingAdvisor {
  if (!isRecord(value)) return UNAVAILABLE_ADVISOR
  const availability = value.availability
  if (availability === 'requires_style_dna' || availability === 'unavailable') return { availability, recommendations: [] }
  if (availability !== 'available' || !Array.isArray(value.recommendations)) return UNAVAILABLE_ADVISOR
  const recommendations = value.recommendations.slice(0, 3).flatMap((entry) => {
    const parsed = shoppingRecommendationSchema.safeParse(entry)
    return parsed.success ? [parsed.data] : []
  })
  return { availability: 'available', recommendations }
}

/** Malformed observations are reported as unavailable, as the server does; the report then says so in one note. */
export function sanitizeObservations(value: unknown): Observations | undefined {
  if (value === undefined) return undefined
  const parsed = observationsSchema.safeParse(value)
  if (!parsed.success) return { availability: 'unavailable', images: [] }
  if (parsed.data.availability === 'unavailable') return { availability: 'unavailable', images: [] }
  if (parsed.data.images.length === 0) return { availability: 'unavailable', images: [] }
  return parsed.data as Observations
}

/** Each dimension's evidence is kept or dropped on its own, so one bad entry never hides the others. */
export function sanitizeEvidence(value: unknown): RatingEvidence | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value) || !isRecord(value.dimensions) || !['available', 'partial', 'unavailable'].includes(value.availability as string)) {
    return { availability: 'unavailable', dimensions: {} }
  }
  if (value.availability === 'unavailable') return { availability: 'unavailable', dimensions: {} }
  const dimensions: Partial<Record<keyof Dimensions, DimensionEvidence>> = {}
  for (const key of DIMENSION_KEYS) {
    const parsed = dimensionEvidenceSchema.safeParse(value.dimensions[key])
    if (parsed.success) dimensions[key] = parsed.data as DimensionEvidence
  }
  const kept = Object.keys(dimensions).length
  if (kept === 0) return { availability: 'unavailable', dimensions: {} }
  return { availability: kept === DIMENSION_KEYS.length && value.availability === 'available' ? 'available' : 'partial', dimensions }
}

/** Malformed outfit notes are unavailable; a malformed contribution drops that item's contribution only. */
export function sanitizeOutfitComponents(value: unknown): OutfitComponents | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) return { availability: 'unavailable', items: [] }
  const availability = value.availability
  if (availability === 'not_applicable') return undefined
  if (availability !== 'available' || !Array.isArray(value.items)) return { availability: 'unavailable', items: [] }
  const items = value.items.flatMap((entry) => {
    const parsed = outfitItemSchema.safeParse(entry)
    if (!parsed.success) return []
    const { contribution, ...item } = parsed.data
    const parsedContribution = contribution === undefined ? null : contributionSchema.safeParse(contribution)
    return [parsedContribution?.success ? { ...item, contribution: parsedContribution.data } : item]
  })
  if (items.length !== value.items.length || items.length === 0) return { availability: 'unavailable', items: [] }
  const contributions = ['available', 'partial', 'unavailable'].includes(value.contributions as string)
    ? (value.contributions as OutfitComponents['contributions'])
    : undefined
  return { availability: 'available', items, ...(contributions ? { contributions } : {}) }
}

/** Display-only context. Malformed: left out, as for results from before occasion profiles existed. */
export function sanitizeOccasionContext(value: unknown): OccasionContext | undefined {
  const parsed = occasionContextSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

/** Flags that do not have the fixed shape are dropped; they never change a rating either way. */
export function sanitizeConsistency(value: unknown): { flags: ConsistencyFlag[] } | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value) || !Array.isArray(value.flags)) return { flags: [] }
  return {
    flags: value.flags.flatMap((flag) => {
      const parsed = consistencyFlagSchema.safeParse(flag)
      return parsed.success ? [parsed.data] : []
    }),
  }
}

export type AnalysisResponseCheck =
  | { ok: true; result: AnalysisResult }
  /** `problem` is a fixed code, safe to show in tests or count. It never carries response text. */
  | { ok: false; problem: 'not_an_object' | 'unknown_status' | 'invalid_complete_result' | 'invalid_unable_to_analyze' }

/**
 * Checks a parsed JSON body from `POST /api/analyze`. A complete result is
 * returned with its core exactly as received and each optional block
 * validated or marked unavailable. Anything else is refused.
 */
export function checkAnalysisResponse(value: unknown): AnalysisResponseCheck {
  if (!isRecord(value)) return { ok: false, problem: 'not_an_object' }

  if (value.status === 'unable_to_analyze') {
    const parsed = unableToAnalyzeSchema.safeParse(value)
    return parsed.success ? { ok: true, result: parsed.data as UnableToAnalyzeResult } : { ok: false, problem: 'invalid_unable_to_analyze' }
  }

  if (value.status !== 'complete') return { ok: false, problem: 'unknown_status' }

  const core = coreCompleteSchema.safeParse(value)
  if (!core.success) return { ok: false, problem: 'invalid_complete_result' }

  const garmentMode = isGarmentMode(value.garment_mode) ? value.garment_mode : undefined
  const observations = sanitizeObservations(value.observations)
  const evidence = sanitizeEvidence(value.evidence)
  const outfitComponents = sanitizeOutfitComponents(value.outfit_components)
  const occasionContext = sanitizeOccasionContext(value.occasion_context)
  const consistency = sanitizeConsistency(value.consistency)

  const result: CompleteAnalysisResult = {
    ...core.data,
    shopping_advisor: sanitizeShoppingAdvisor(value.shopping_advisor),
    ...(garmentMode ? { garment_mode: garmentMode } : {}),
    ...(observations ? { observations } : {}),
    ...(evidence ? { evidence } : {}),
    ...(outfitComponents ? { outfit_components: outfitComponents } : {}),
    ...(occasionContext ? { occasion_context: occasionContext } : {}),
    ...(consistency ? { consistency } : {}),
  }
  return { ok: true, result }
}
