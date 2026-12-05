import { computeVerdict } from '@/lib/services/analysisService'
import { checkConsistency } from '@/lib/services/consistencyService'
import type { RawOpenAIDimensions } from '@/types/openai'
import type { GarmentMode } from '@/lib/constants/garmentModes'
import type { CompleteAnalysisResult, Observations, OccasionContext, OutfitComponents, OverallRecommendation, RatingEvidence, ShoppingAdvisor } from '@/types/schema'

const DIMENSION_LABELS: Record<keyof RawOpenAIDimensions, string> = {
  occasion: 'Occasion compatibility',
  color: 'Color harmony',
  formality: 'Formality',
  seasonality: 'Seasonality',
  style: 'Style consistency',
  style_preference_match: 'Style preference match',
}

const NEXT_STEPS: Record<OverallRecommendation, string> = {
  'Highly Recommended': 'You can move forward with this purchase with confidence.',
  Recommended: 'This is a strong option; review the considerations before making your decision.',
  'Consider Alternatives': 'Compare this with a few alternatives before purchasing.',
  'Not Recommended': 'Consider choosing a different garment for this occasion.',
}

function buildThingsToConsider(dimensions: RawOpenAIDimensions): string[] {
  const considerations = (Object.keys(dimensions) as Array<keyof RawOpenAIDimensions>)
    .filter((key) => ['Fair', 'Poor', 'Unable to Evaluate'].includes(dimensions[key].rating))
    .map((key) => `${DIMENSION_LABELS[key]}: ${dimensions[key].reason}`)

  return considerations.length > 0
    ? considerations
    : ['No major conflicts were identified across the evaluated dimensions.']
}

/** Advisory extras attached to a result. None of them is read by the verdict calculation. */
export interface AnalysisResultExtras {
  garmentMode?: GarmentMode
  outfitComponents?: OutfitComponents
  /** What was visible in each garment image. Informational; validated separately. */
  observations?: Observations
  /** What each rating rests on. Informational; validated separately. */
  evidence?: RatingEvidence
  /** The selected occasion and its profile. Display only. */
  occasionContext?: OccasionContext | null
  /**
   * The validated style preferences' favourite colours (backlog F). Read only by the consistency check, to recognise
   * a colour attributed to them; never copied into the result, logged or stored.
   */
  favoriteColors?: readonly string[]
}

export function buildCompleteAnalysisResult(
  dimensions: RawOpenAIDimensions,
  shopping_advisor: ShoppingAdvisor = { availability: 'unavailable', recommendations: [] },
  extras: AnalysisResultExtras = {}
): CompleteAnalysisResult {
  // The verdict is computed from the six ratings and from nothing else. The extras below are
  // attached afterwards; none of them is passed to computeVerdict or read by anything that is.
  const verdict = computeVerdict(dimensions)

  return {
    ...(extras.garmentMode ? { garment_mode: extras.garmentMode } : {}),
    ...(extras.outfitComponents && extras.outfitComponents.availability !== 'not_applicable' ? { outfit_components: extras.outfitComponents } : {}),
    ...(extras.observations ? { observations: extras.observations } : {}),
    ...(extras.evidence ? { evidence: extras.evidence } : {}),
    ...(extras.occasionContext ? { occasion_context: extras.occasionContext } : {}),
    // Consistency is checked after the verdict, from values already validated; it only flags.
    ...(extras.observations || extras.evidence ? { consistency: { flags: checkConsistency({ dimensions, observations: extras.observations, evidence: extras.evidence, occasion: extras.occasionContext?.occasion, favoriteColors: extras.favoriteColors }) } } : {}),
    status: 'complete',
    dimensions,
    things_to_consider: buildThingsToConsider(dimensions),
    analysis_based_on: {
      considered: ['photo', 'garment', 'occasion', 'style_preference'],
      not_considered: ['price', 'material_quality', 'brand', 'durability', 'comfort'],
    },
    next_step: NEXT_STEPS[verdict.overall_recommendation],
    shopping_advisor,
    ...verdict,
  }
}
