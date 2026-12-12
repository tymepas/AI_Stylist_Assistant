import { computeVerdict } from '@/lib/services/analysisService'
import { checkConsistency } from '@/lib/services/consistencyService'
import { buildReportSummary } from '@/lib/services/reportSummary'
import type { RawOpenAIDimensions } from '@/types/openai'
import type { GarmentMode } from '@/lib/constants/garmentModes'
import type { CompleteAnalysisResult, Observations, OccasionContext, OutfitComponents, RatingEvidence, ShoppingAdvisor } from '@/types/schema'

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
   * Stage 3C-1: the images the model marked `several_items` in an observation block that was refused for
   * that one inconsistency (`VisualEvidence.severalItemsDeclaredIn`). Read only by the summary text, for
   * a several-items line worded as a possibility. Not part of the result.
   */
  severalItemsDeclaredIn?: readonly number[]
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
  // Consistency is checked after the verdict, from values already validated; it only flags.
  const consistency = extras.observations || extras.evidence
    ? { flags: checkConsistency({ dimensions, observations: extras.observations, evidence: extras.evidence, occasion: extras.occasionContext?.occasion, favoriteColors: extras.favoriteColors }) }
    : undefined
  // Stage 3B-2: the summary text describes the verdict and what limits it. It reads the verdict and the validated
  // blocks; it returns text only, and the verdict above is spread into the result unchanged.
  const summary = buildReportSummary({
    dimensions,
    overall_recommendation: verdict.overall_recommendation,
    garmentMode: extras.garmentMode,
    observations: extras.observations,
    evidence: extras.evidence,
    flags: consistency?.flags,
    severalItemsDeclaredIn: extras.severalItemsDeclaredIn,
  })

  return {
    ...(extras.garmentMode ? { garment_mode: extras.garmentMode } : {}),
    ...(extras.outfitComponents && extras.outfitComponents.availability !== 'not_applicable' ? { outfit_components: extras.outfitComponents } : {}),
    ...(extras.observations ? { observations: extras.observations } : {}),
    ...(extras.evidence ? { evidence: extras.evidence } : {}),
    ...(extras.occasionContext ? { occasion_context: extras.occasionContext } : {}),
    ...(consistency ? { consistency } : {}),
    status: 'complete',
    dimensions,
    things_to_consider: summary.things_to_consider,
    analysis_based_on: {
      considered: ['photo', 'garment', 'occasion', 'style_preference'],
      not_considered: ['price', 'material_quality', 'brand', 'durability', 'comfort'],
    },
    next_step: summary.next_step,
    shopping_advisor,
    ...verdict,
  }
}
