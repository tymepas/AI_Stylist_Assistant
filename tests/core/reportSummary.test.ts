/**
 * The report's summary text (Stage 3B-2): "Things to consider" and the next step.
 *
 * The summary is advisory. These tests pin three things:
 * 1. the deterministic policy: which validated signal produces which fixed sentence, and the precedence
 *    between signals;
 * 2. scoring invariance: no summary branch, and no advisory block, changes a rating, the score or the band,
 *    on every one of the 3,125 weighted rating combinations;
 * 3. coherence: a positive sentence is never written under a negative or capped verdict, and a clean positive
 *    sentence is never written over a material limitation.
 *
 * Every fixture here is synthetic and anonymous. No recorded response, photo or private case is used.
 */

import { describe, expect, it } from '@jest/globals'
import { computeVerdict, computeVerdictV2, verdictCap } from '@/lib/services/analysisService'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { checkAnalysisResponse } from '@/lib/services/analysisResponseValidation'
import { NEXT_STEP_SENTENCES, NO_SIGNIFICANT_CONCERNS, buildReportSummary, cautionReason, nextStepKind, summarySignals } from '@/lib/services/reportSummary'
import type { GarmentMode } from '@/lib/constants/garmentModes'
import type { Confidence, ConsistencyFlag, Dimensions, DimensionEvidence, GarmentObservation, Observations, OverallRecommendation, Rating, RatingEvidence } from '@/types/schema'

const KEYS = ['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'] as const
type Key = (typeof KEYS)[number]
const WEIGHTED = ['occasion', 'formality', 'style_preference_match', 'color', 'seasonality'] as const
const RATINGS: readonly Rating[] = ['Excellent', 'Good', 'Fair', 'Poor', 'Unable to Evaluate']
const OLD_FALLBACK = 'No major conflicts were identified across the evaluated dimensions.'

const reasonOf = (key: Key) => `Synthetic reason for ${key}.`

function dims(ratings: Partial<Record<Key, Rating>> = {}, confidence: Partial<Record<Key, Confidence>> = {}): Dimensions {
  return Object.fromEntries(KEYS.map((key) => [key, { rating: ratings[key] ?? 'Good', reason: reasonOf(key), confidence: confidence[key] ?? 'High' }])) as unknown as Dimensions
}

function image(overrides: Partial<GarmentObservation> = {}): GarmentObservation {
  return { image: 1, garment: 'blazer', category: 'suiting', identification: 'observed', colours: { dominant: ['navy'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: ['notched lapel'], limits: [], ...overrides }
}

const observed = (images: GarmentObservation[] = [image()], views?: Observations['views']): Observations => ({ availability: 'available', images, ...(views ? { views } : {}) })
const UNAVAILABLE_OBSERVATIONS: Observations = { availability: 'unavailable', images: [] }
const UNAVAILABLE_EVIDENCE: RatingEvidence = { availability: 'unavailable', dimensions: {} }

function evidenceFor(entries: Partial<Record<Key, Partial<DimensionEvidence>>> = {}, omit: Key[] = []): RatingEvidence {
  const dimensions = Object.fromEntries(
    KEYS.filter((key) => !omit.includes(key)).map((key) => [key, { sources: ['garment_images'], cites: ['g1.type'], support: 'sufficient', ...entries[key] }]),
  ) as RatingEvidence['dimensions']
  return { availability: omit.length > 0 ? 'partial' : 'available', dimensions }
}

interface Case {
  dimensions?: Dimensions
  garmentMode?: GarmentMode
  observations?: Observations
  evidence?: RatingEvidence
  flags?: ConsistencyFlag[]
}

/** The summary for a synthetic case, with the band calculated by the application, never typed in. */
function summarise({ dimensions = dims(), garmentMode, observations, evidence, flags }: Case = {}) {
  const verdict = computeVerdict(dimensions)
  const input = { dimensions, overall_recommendation: verdict.overall_recommendation, garmentMode, observations, evidence, flags }
  return { ...buildReportSummary(input), verdict, signals: summarySignals(input), kind: nextStepKind(verdict.overall_recommendation, summarySignals(input)) }
}

const ALL_EXCELLENT = dims(Object.fromEntries(KEYS.map((key) => [key, 'Excellent'])) as Record<Key, Rating>)
const TWO_VIEWS = [image({ image: 1 }), image({ image: 2 })]
const DIFFERENT_VIEWS = observed(TWO_VIEWS, { same_garment: 'no', differences: ['different_item'], conflicts: 'One view is navy, the other grey' })
const UNCLEAR_VIEWS = observed(TWO_VIEWS, { same_garment: 'unclear', differences: ['colour_lighting'], conflicts: 'The second view looks darker' })

describe('clean, sufficiently supported results', () => {
  it('a clean Highly Recommended result keeps its positive next step and one restrained line', () => {
    const summary = summarise({ dimensions: ALL_EXCELLENT, observations: observed(), evidence: evidenceFor() })
    expect(summary.verdict.overall_recommendation).toBe('Highly Recommended')
    expect(summary.next_step).toBe('The ratings indicate a strong fit for this occasion.')
    expect(summary.things_to_consider).toEqual(['No significant concerns were identified in the available assessment.'])
  })

  it('a clean Recommended result keeps its positive next step', () => {
    const summary = summarise({ observations: observed(), evidence: evidenceFor() })
    expect(summary.verdict.overall_recommendation).toBe('Recommended')
    expect(summary.next_step).toBe('The ratings indicate a good fit for this occasion; review the considerations before deciding.')
    expect(summary.things_to_consider).toEqual([NO_SIGNIFICANT_CONCERNS])
  })

  it('never writes the old unconditional "No major conflicts" line', () => {
    for (const rating of RATINGS) {
      const all = dims(Object.fromEntries(KEYS.map((key) => [key, rating])) as Record<Key, Rating>)
      expect(summarise({ dimensions: all }).things_to_consider).not.toContain(OLD_FALLBACK)
    }
  })

  it('a legacy result without optional blocks is not treated as a failure', () => {
    const summary = summarise({ dimensions: ALL_EXCELLENT })
    expect(summary.signals).toMatchObject({ observationsUnavailable: false, evidenceUnavailable: false, everyPhotoLimited: false, viewsConflict: null, evidenceMissingFor: [] })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.highly_recommended)
    expect(summary.things_to_consider).toEqual([NO_SIGNIFICANT_CONCERNS])
    // The same through the production builder, as the benchmark and the evaluation call it.
    const built = buildCompleteAnalysisResult(ALL_EXCELLENT)
    expect(built.next_step).toBe(NEXT_STEP_SENTENCES.highly_recommended)
    expect(built.things_to_consider).toEqual([NO_SIGNIFICANT_CONCERNS])
    expect(built).not.toHaveProperty('consistency')
  })
})

describe('rating-specific considerations', () => {
  it('lists Fair, Poor and Unable to Evaluate ratings with their reasons, in the established order and wording', () => {
    const dimensions = dims({ occasion: 'Fair', color: 'Poor', seasonality: 'Unable to Evaluate', style: 'Fair' })
    expect(summarise({ dimensions }).things_to_consider).toEqual([
      `Occasion compatibility: ${reasonOf('occasion')}`,
      `Color harmony: ${reasonOf('color')}`,
      `Seasonality: ${reasonOf('seasonality')}`,
      `Style consistency: ${reasonOf('style')}`,
    ])
  })

  it('Recommended with a Fair occasion fit or formality works "with care", not as a strong option', () => {
    for (const key of ['occasion', 'formality'] as const) {
      const summary = summarise({ dimensions: dims({ [key]: 'Fair', color: 'Excellent', style_preference_match: 'Excellent' }), observations: observed(), evidence: evidenceFor() })
      expect(summary.verdict.overall_recommendation).toBe('Recommended')
      expect(summary.next_step).toBe('Works for this occasion with care; check the considerations first.')
    }
  })

  it('Highly Recommended with a Fair formality is qualified the same way', () => {
    const dimensions = dims({ ...Object.fromEntries(KEYS.map((key) => [key, 'Excellent'])), formality: 'Fair' } as Record<Key, Rating>)
    const summary = summarise({ dimensions })
    expect(summary.verdict).toEqual({ overall_recommendation: 'Highly Recommended', verdict_score: 4.5 })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.with_care)
  })

  it('a Fair rating outside occasion fit and formality does not qualify a Recommended next step', () => {
    const summary = summarise({ dimensions: dims({ style_preference_match: 'Fair' }) })
    expect(summary.verdict.overall_recommendation).toBe('Recommended')
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.recommended)
    expect(summary.things_to_consider).toEqual([`Style preference match: ${reasonOf('style_preference_match')}`])
  })

  it('a positive verdict whose formality could not be evaluated asks for a closer look', () => {
    const summary = summarise({ dimensions: dims({ formality: 'Unable to Evaluate' }) })
    expect(summary.verdict.overall_recommendation).toBe('Recommended')
    expect(summary.next_step).toBe('Some ratings need a closer look; check the considerations before deciding.')
    expect(summary.things_to_consider).toEqual([`Formality: ${reasonOf('formality')}`])
  })

  it('Unable to Evaluate outside the key ratings is listed and does not qualify the next step', () => {
    const summary = summarise({ dimensions: dims({ style_preference_match: 'Unable to Evaluate' }) })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.recommended)
    expect(summary.things_to_consider).toEqual([`Style preference match: ${reasonOf('style_preference_match')}`])
  })
})

describe('model confidence and rating evidence', () => {
  it('Low confidence on occasion fit or formality qualifies a positive next step and is stated as tentative', () => {
    const summary = summarise({ dimensions: dims({}, { occasion: 'Low' }), observations: observed(), evidence: evidenceFor() })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.check_ratings)
    expect(summary.things_to_consider).toEqual(['Occasion fit: rated with low model confidence, so treat that rating as tentative.'])
    const both = summarise({ dimensions: dims({}, { occasion: 'Low', formality: 'Low' }) })
    expect(both.things_to_consider).toEqual(['Occasion fit and formality: rated with low model confidence, so treat those ratings as tentative.'])
  })

  it('Low confidence on another weighted rating is left to the note beside the verdict', () => {
    const summary = summarise({ dimensions: dims({}, { seasonality: 'Low', color: 'Low' }), observations: observed(), evidence: evidenceFor() })
    expect(summary.signals.lowConfidenceCore).toEqual([])
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.recommended)
    expect(summary.things_to_consider).toEqual([NO_SIGNIFICANT_CONCERNS])
  })

  it('partial evidence alone is not a material limitation', () => {
    const summary = summarise({ observations: observed(), evidence: evidenceFor({ occasion: { support: 'partial', missing: 'The rest of the outfit is not shown' }, seasonality: { support: 'partial', missing: 'No season was stated' } }) })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.recommended)
    expect(summary.things_to_consider).toEqual([NO_SIGNIFICANT_CONCERNS])
  })

  it('evidence missing for some ratings is stated, without qualifying the verdict', () => {
    const summary = summarise({ observations: observed(), evidence: evidenceFor({}, ['color', 'style']) })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.recommended)
    expect(summary.things_to_consider).toEqual(['The evidence behind color harmony and style consistency is not available, so those ratings are shown without supporting detail.'])
  })

  it('an unavailable evidence block is reported as unavailable, not as a failed analysis', () => {
    const summary = summarise({ observations: observed(), evidence: UNAVAILABLE_EVIDENCE })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.details_unavailable)
    expect(summary.things_to_consider).toEqual(['The evidence behind the ratings is not available for this result, so the ratings are shown without their supporting detail.'])
  })

  it('unavailable observations are reported, and the ratings are kept', () => {
    const dimensions = dims({ seasonality: 'Fair' })
    const summary = summarise({ dimensions, observations: UNAVAILABLE_OBSERVATIONS, evidence: UNAVAILABLE_EVIDENCE })
    expect(summary.next_step).toBe('The photo details behind these ratings are unavailable, so treat this verdict as provisional and check the considerations before deciding.')
    expect(summary.things_to_consider).toEqual([
      `Seasonality: ${reasonOf('seasonality')}`,
      'The photo observations and the evidence behind the ratings are not available for this result. The ratings stand as given, but they could not be checked against what was seen in the photos.',
    ])
    const built = buildCompleteAnalysisResult(dimensions, undefined, { observations: UNAVAILABLE_OBSERVATIONS, evidence: UNAVAILABLE_EVIDENCE })
    expect(built.dimensions).toBe(dimensions)
    expect(built.status).toBe('complete')
    const only = summarise({ observations: UNAVAILABLE_OBSERVATIONS, evidence: evidenceFor() })
    expect(only.things_to_consider).toEqual(['The photo observations are not available for this result. The ratings stand as given, but they could not be checked against what was seen in the photos.'])
  })
})

describe('views of one garment', () => {
  it('an explicit different-garment conflict leads the summary of a positive verdict', () => {
    const summary = summarise({ garmentMode: 'same_garment_views', observations: DIFFERENT_VIEWS, evidence: evidenceFor() })
    expect(summary.verdict.overall_recommendation).toBe('Recommended')
    expect(summary.next_step).toBe('These photos appear to show different garments, so this verdict may not describe the one you intend to buy. Upload views of one garment, or use "Items of one outfit".')
    expect(summary.things_to_consider).toEqual(['The photos appear to show different garments, so the ratings may not describe the garment you intend to buy. Upload views of one garment, or use "Items of one outfit" to rate several pieces together.'])
    // Suspected, not established: the wording never states the conflict as a fact, and never confirms one garment.
    for (const line of [summary.next_step, ...summary.things_to_consider]) expect(line).toMatch(/appear to show/)
  })

  it('a different item reported while the views are "unclear" is still an explicit conflict', () => {
    const views = observed(TWO_VIEWS, { same_garment: 'unclear', differences: ['different_item'], conflicts: 'The lapels differ' })
    expect(summarise({ garmentMode: 'same_garment_views', observations: views }).kind).toBe('views_different')
  })

  it('unclear views are worded as uncertain', () => {
    const summary = summarise({ garmentMode: 'same_garment_views', observations: UNCLEAR_VIEWS, evidence: evidenceFor() })
    expect(summary.next_step).toBe('It is unclear whether these photos show the same garment; check the views before relying on this verdict.')
    expect(summary.things_to_consider).toEqual(['It is unclear whether the photos show the same garment, so the ratings may not describe one garment. Clearer views of the same garment would settle this.'])
  })

  it('views that agree, with a hidden detail or a lighting difference, are not a conflict', () => {
    const views = observed(TWO_VIEWS, { same_garment: 'yes', differences: ['detail_hidden', 'colour_lighting'] })
    const summary = summarise({ garmentMode: 'same_garment_views', observations: views, evidence: evidenceFor() })
    expect(summary.signals.viewsConflict).toBeNull()
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.recommended)
    expect(summary.things_to_consider).toEqual([NO_SIGNIFICANT_CONCERNS])
  })

  it('a legitimate outfit of different items is never read as contradictory views', () => {
    const items = observed([image({ image: 1, garment: 'shirt', category: 'top' }), image({ image: 2, garment: 'trousers', category: 'bottom' }), image({ image: 3, garment: 'loafers', category: 'footwear' })])
    const summary = summarise({ garmentMode: 'outfit_items', observations: items, evidence: evidenceFor() })
    expect(summary.signals.viewsConflict).toBeNull()
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.recommended)
    expect(summary.things_to_consider).toEqual([NO_SIGNIFICANT_CONCERNS])
    // Even a views entry, which validation refuses outside views of one garment, would be ignored in outfit mode.
    const stray = { ...items, views: { same_garment: 'no' as const, differences: ['different_item' as const] } }
    expect(summarise({ garmentMode: 'outfit_items', observations: stray }).signals.viewsConflict).toBeNull()
  })

  it('a negative verdict keeps its own sentence and still states an explicit conflict', () => {
    const summary = summarise({ dimensions: dims({ occasion: 'Fair', formality: 'Fair', color: 'Fair', style_preference_match: 'Fair' }), garmentMode: 'same_garment_views', observations: DIFFERENT_VIEWS })
    expect(summary.verdict.overall_recommendation).toBe('Consider Alternatives')
    expect(summary.next_step).toBe('Compare this with a few alternatives before purchasing. The photos appear to show different garments, so this verdict may not describe the one you intend to buy.')
    expect(summary.things_to_consider[0]).toMatch(/^The photos appear to show different garments/)
  })
})

describe('image limits', () => {
  it.each([
    ['blur', 'blurred'],
    ['cropped', 'partly out of frame'],
    ['lighting', 'lighting may affect the colours'],
    ['low_resolution', 'low resolution'],
    ['occlusion', 'partly hidden'],
    ['shadow', 'strong shadows'],
    ['partial_view', 'too little of the garment is visible'],
  ] as const)('a single photo limited by %s qualifies a positive verdict and names the limit', (limit, words) => {
    const summary = summarise({ observations: observed([image({ limits: [limit] })]), evidence: evidenceFor({ formality: { cites: ['g1.type', `g1.${limit}`], support: 'partial', missing: 'Detail is unclear' } }) })
    expect(summary.next_step).toBe('The ratings are positive, but they rest on limited photo evidence; check the garment with clearer photos before purchasing.')
    expect(summary.things_to_consider).toEqual([`The garment photo limits this assessment: ${words}. Ratings limited by this: formality. A clearer, more complete photo would give a firmer answer.`])
  })

  it('names affected ratings only where the evidence itself cites the limit', () => {
    const summary = summarise({ observations: observed([image({ limits: ['blur'] })]), evidence: evidenceFor() })
    expect(summary.signals.ratingsCitingLimits).toEqual([])
    expect(summary.things_to_consider).toEqual(['The garment photo limits this assessment: blurred. A clearer, more complete photo would give a firmer answer.'])
  })

  it('an uncertain garment or colour is a limit of the evidence, stated as uncertain', () => {
    const summary = summarise({ observations: observed([image({ identification: 'uncertain', colour_status: 'uncertain' })]) })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.limited_photo_evidence)
    expect(summary.things_to_consider).toEqual(['The garment photo limits this assessment: garment not clearly identified; colour uncertain. A clearer, more complete photo would give a firmer answer.'])
  })

  it('one cropped detail view among several is not material: the other view shows the garment', () => {
    const views = observed([image({ image: 1 }), image({ image: 2, limits: ['cropped', 'partial_view'], identification: 'uncertain' })], { same_garment: 'yes', differences: ['detail_hidden'] })
    const summary = summarise({ garmentMode: 'same_garment_views', observations: views, evidence: evidenceFor() })
    expect(summary.signals.everyPhotoLimited).toBe(false)
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.recommended)
    expect(summary.things_to_consider).toEqual([NO_SIGNIFICANT_CONCERNS])
  })

  it('when every view is limited, each limit is named with its view', () => {
    const views = observed([image({ image: 1, limits: ['blur'] }), image({ image: 2, limits: ['cropped'] })], { same_garment: 'yes' })
    const summary = summarise({ garmentMode: 'same_garment_views', observations: views })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.limited_photo_evidence)
    expect(summary.things_to_consider).toEqual(['The photos limit this assessment: blurred (view 1); partly out of frame (view 2). Clearer, more complete photos would give a firmer answer.'])
  })

  it('text in a photo is not a limit of the evidence', () => {
    const summary = summarise({ observations: observed([image({ limits: ['image_text'] })]) })
    expect(summary.signals.everyPhotoLimited).toBe(false)
    expect(summary.things_to_consider).toEqual([NO_SIGNIFICANT_CONCERNS])
  })

  it('image limits never lower a rating, a confidence or the verdict, and never force an abstention', () => {
    const dimensions = dims({}, { occasion: 'High', formality: 'High' })
    const before = JSON.stringify(dimensions)
    const built = buildCompleteAnalysisResult(dimensions, undefined, { observations: observed([image({ limits: ['blur', 'cropped', 'lighting'], identification: 'uncertain' })]), evidence: evidenceFor() })
    expect(JSON.stringify(built.dimensions)).toBe(before)
    expect(built.status).toBe('complete')
    expect({ overall_recommendation: built.overall_recommendation, verdict_score: built.verdict_score }).toEqual(computeVerdict(dimensions))
  })

  it('several items in one photo are reported with the way to rate them together', () => {
    const single = summarise({ observations: observed([image({ limits: ['several_items'] })]) })
    expect(single.next_step).toBe(NEXT_STEP_SENTENCES.limited_photo_evidence)
    expect(single.things_to_consider).toEqual(['The garment photo shows several items, so the ratings may describe only one of them. To rate items together, use "Items of one outfit" with one photo per item.'])
    const outfit = summarise({ garmentMode: 'outfit_items', observations: observed([image({ image: 1 }), image({ image: 2, limits: ['several_items'] })]) })
    expect(outfit.next_step).toBe(NEXT_STEP_SENTENCES.recommended)
    expect(outfit.things_to_consider).toEqual(['Item 2 shows several items, so the ratings may describe only one of them. Use one photo per item.'])
  })
})

describe('consistency flags', () => {
  it('an occasion explanation about another occasion qualifies the verdict', () => {
    const summary = summarise({ observations: observed(), evidence: evidenceFor(), flags: [{ dimension: 'occasion', code: 'occasion_not_selected', detail: 'interview' }] })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.check_ratings)
    expect(summary.things_to_consider).toEqual(['Occasion fit: the explanation may refer to a different occasion from the one you chose, so check it before relying on that rating.'])
  })

  it('high confidence on partial evidence is stated as the model\'s own confidence, not an independent check', () => {
    const summary = summarise({ observations: observed(), evidence: evidenceFor(), flags: [{ dimension: 'formality', code: 'confident_on_partial_evidence' }] })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.check_ratings)
    expect(summary.things_to_consider).toEqual(["Formality: rated with high model confidence although its evidence is only partial. Model confidence is the model's own statement, not an independent check."])
  })

  it('colour_not_observed stays beside its rating and does not qualify the summary', () => {
    const summary = summarise({ observations: observed(), evidence: evidenceFor(), flags: [{ dimension: 'style_preference_match', code: 'colour_not_observed', detail: 'beige' }] })
    expect(summary.signals.explanationFlags).toEqual([])
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.recommended)
    expect(summary.things_to_consider).toEqual([NO_SIGNIFICANT_CONCERNS])
  })

  it('the builder reads the flags the consistency check raised, and raises none of its own', () => {
    const dimensions = dims({ formality: 'Excellent' })
    const evidence = evidenceFor({ formality: { support: 'partial', missing: 'The hem is not shown' } })
    const built = buildCompleteAnalysisResult(dimensions, undefined, { observations: observed(), evidence })
    expect(built.consistency).toEqual({ flags: [{ dimension: 'formality', code: 'confident_on_partial_evidence' }] })
    expect(built.next_step).toBe(NEXT_STEP_SENTENCES.check_ratings)
  })
})

describe('negative, capped and unrated verdicts', () => {
  it('Consider Alternatives is never worded as a strong option', () => {
    const summary = summarise({ dimensions: dims({ occasion: 'Fair', formality: 'Fair', color: 'Fair', style_preference_match: 'Fair' }) })
    expect(summary.verdict.overall_recommendation).toBe('Consider Alternatives')
    expect(summary.next_step).toBe('Occasion fit and formality are rated Fair. Compare this with a few alternatives before purchasing.')
  })

  it('Not Recommended speaks of the selected occasion only', () => {
    const summary = summarise({ dimensions: dims({ occasion: 'Poor', formality: 'Poor' }) })
    expect(summary.verdict).toEqual({ overall_recommendation: 'Not Recommended', verdict_score: 2.4 })
    expect(summary.next_step).toBe('Consider choosing a different garment for this occasion.')
    expect(summary.next_step).not.toMatch(/any occasion|every occasion|never|always/i)
  })

  it('both key ratings Poor cannot produce a positive summary, whatever the other ratings', () => {
    const dimensions = dims({ occasion: 'Poor', formality: 'Poor', color: 'Excellent', seasonality: 'Excellent', style: 'Excellent', style_preference_match: 'Excellent' })
    const summary = summarise({ dimensions, observations: observed(), evidence: evidenceFor() })
    expect(verdictCap(dimensions)).toMatchObject({ limit: 2.4, reasons: ['occasion_and_formality_poor'] })
    expect(computeVerdictV2(dimensions).overall_recommendation).toBe('Consider Alternatives')
    expect(summary.verdict.overall_recommendation).toBe('Not Recommended')
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.not_recommended)
    expect(summary.things_to_consider).not.toContain(NO_SIGNIFICANT_CONCERNS)
  })

  it('an occasion that could not be evaluated is never described as suitable', () => {
    const dimensions = dims({ occasion: 'Unable to Evaluate', formality: 'Excellent', color: 'Excellent', seasonality: 'Excellent', style_preference_match: 'Excellent' })
    const summary = summarise({ dimensions })
    expect(verdictCap(dimensions)).toMatchObject({ limit: 3.4, reasons: ['occasion_unable_to_evaluate'] })
    expect(summary.verdict.overall_recommendation).toBe('Consider Alternatives')
    // Missing is said as missing, never as a poor rating, and never as suitable.
    expect(summary.next_step).toBe('Occasion fit could not be evaluated. Compare this with a few alternatives before purchasing.')
    expect(summary.things_to_consider).toEqual([`Occasion compatibility: ${reasonOf('occasion')}`])
  })

  it('a negative verdict is not softened by photo limits, unavailable blocks or flags', () => {
    const dimensions = dims({ occasion: 'Poor', formality: 'Poor' })
    for (const extras of [
      { observations: observed([image({ limits: ['blur'] })]) },
      { observations: UNAVAILABLE_OBSERVATIONS, evidence: UNAVAILABLE_EVIDENCE },
      { flags: [{ dimension: 'occasion', code: 'occasion_not_selected', detail: 'beach' }] as ConsistencyFlag[] },
    ]) {
      expect(summarise({ dimensions, ...extras }).next_step).toBe(NEXT_STEP_SENTENCES.not_recommended)
    }
  })

  it('when nothing weighted could be rated, it says there was not enough information', () => {
    const dimensions = dims(Object.fromEntries(WEIGHTED.map((key) => [key, 'Unable to Evaluate'])) as Record<Key, Rating>)
    const summary = summarise({ dimensions, observations: observed([image({ limits: ['blur'], identification: 'not_visible', garment: null, category: 'unclear' })]) })
    // The hidden-score behaviour is unchanged: Consider Alternatives with a score of 0.
    expect(summary.verdict).toEqual({ overall_recommendation: 'Consider Alternatives', verdict_score: 0 })
    expect(summary.next_step).toBe('There was not enough information to make a meaningful purchase recommendation. Clearer photos of the garment will give a real answer.')
    expect(summary.things_to_consider[0]).toBe('None of the ratings that make up the verdict could be evaluated, so there is not enough information for a meaningful purchase recommendation.')
    expect(summary.things_to_consider).toHaveLength(1 + WEIGHTED.length + 1)
  })

  it('an abstention is not a scored result and is left exactly as the model wrote it', () => {
    const abstention = { status: 'unable_to_analyze', reason: 'The garment image shows a mug, not a garment.', confidence: 'Low', next_step: 'Upload a clear image of the garment you want rated.' }
    const checked = checkAnalysisResponse(JSON.parse(JSON.stringify(abstention)), 'current')
    expect(checked.ok && checked.result).toEqual(abstention)
    expect(checked.ok && checked.result).not.toHaveProperty('verdict_score')
    expect(checked.ok && checked.result).not.toHaveProperty('things_to_consider')
  })
})

describe('the reason for caution under Consider Alternatives', () => {
  const CA = 'Compare this with a few alternatives before purchasing.'
  const caution = (ratings: Partial<Record<Key, Rating>>, confidence: Partial<Record<Key, Confidence>> = {}, extras: Omit<Case, 'dimensions'> = {}) => {
    const summary = summarise({ dimensions: dims(ratings, confidence), ...extras })
    expect(summary.verdict.overall_recommendation).toBe('Consider Alternatives')
    return summary.next_step
  }

  it('names a Poor key rating, and the cap explanation agrees with it', () => {
    const ratings = { formality: 'Poor', occasion: 'Excellent', color: 'Excellent', style_preference_match: 'Excellent' } as const
    expect(caution(ratings)).toBe(`Formality is rated Poor. ${CA}`)
    expect(verdictCap(dims(ratings))).toMatchObject({ limit: 3.4, reasons: ['formality_poor'] })
    expect(caution({ occasion: 'Poor', formality: 'Excellent', color: 'Excellent' })).toBe(`Occasion fit is rated Poor. ${CA}`)
  })

  it('names the key ratings worst first, and no other rating beside them', () => {
    expect(caution({ occasion: 'Fair', formality: 'Poor', style_preference_match: 'Poor', seasonality: 'Fair' })).toBe(`Formality is rated Poor and occasion fit is rated Fair. ${CA}`)
    expect(caution({ occasion: 'Fair', formality: 'Fair', color: 'Poor', style_preference_match: 'Fair' })).toBe(`Occasion fit and formality are rated Fair. ${CA}`)
  })

  it('falls back to the other weighted ratings: the Poor ones, or failing that the Fair ones', () => {
    expect(caution({ style_preference_match: 'Poor', color: 'Poor', seasonality: 'Fair' })).toBe(`Style preference match and color harmony are rated Poor. ${CA}`)
    expect(caution({ occasion: 'Good', formality: 'Unable to Evaluate', style_preference_match: 'Fair', color: 'Fair', seasonality: 'Fair' })).toBe(`Style preference match, color harmony and seasonality are rated Fair. ${CA}`)
    // Style consistency is not part of the verdict, so it is never given as the reason for it.
    expect(caution({ style_preference_match: 'Poor', color: 'Poor', style: 'Poor' })).not.toMatch(/style consistency/i)
  })

  it('states a rating the model was unsure of as tentative, apart from the ones it was not', () => {
    expect(caution({ occasion: 'Fair', formality: 'Fair', color: 'Fair', style_preference_match: 'Fair' }, { formality: 'Low' })).toBe(`Occasion fit is rated Fair and formality is rated Fair with low model confidence. ${CA}`)
    expect(caution({ formality: 'Poor', occasion: 'Excellent' }, { formality: 'Low' })).toBe(`Formality is rated Poor with low model confidence. ${CA}`)
  })

  it('states an occasion that was not evaluated as not evaluated, with any weak formality', () => {
    expect(caution({ occasion: 'Unable to Evaluate', formality: 'Fair', color: 'Excellent', style_preference_match: 'Excellent' })).toBe(`Occasion fit could not be evaluated and formality is rated Fair. ${CA}`)
  })

  it('never names a photo limit, an unavailable block or a flag as the cause of a rating', () => {
    const ratings = { occasion: 'Fair', formality: 'Fair', color: 'Fair', style_preference_match: 'Fair' } as const
    const expected = `Occasion fit and formality are rated Fair. ${CA}`
    for (const extras of [
      { observations: observed([image({ limits: ['blur', 'cropped'], identification: 'uncertain' })]), evidence: evidenceFor({ formality: { cites: ['g1.type', 'g1.blur'], support: 'partial', missing: 'Blurred' } }) },
      { observations: UNAVAILABLE_OBSERVATIONS, evidence: UNAVAILABLE_EVIDENCE },
      { garmentMode: 'same_garment_views' as const, observations: UNCLEAR_VIEWS },
      { flags: [{ dimension: 'occasion', code: 'occasion_not_selected', detail: 'beach' }] as ConsistencyFlag[] },
    ]) {
      expect(caution(ratings, {}, extras)).toBe(expected)
    }
  })

  it('under an apparent different-garment conflict, states the conflict and names no rating', () => {
    const step = caution({ occasion: 'Fair', formality: 'Poor' }, {}, { garmentMode: 'same_garment_views', observations: DIFFERENT_VIEWS })
    expect(step).toBe(`${CA} The photos appear to show different garments, so this verdict may not describe the one you intend to buy.`)
    expect(step).not.toMatch(/is rated|are rated/)
  })

  it('keeps the neutral sentence when no reason can safely be stated', () => {
    // No weighted rating is weak and the occasion was rated: nothing to name. (computeVerdict never gives Consider
    // Alternatives for such ratings; the policy is asked directly.)
    expect(cautionReason(dims())).toBeNull()
    expect(buildReportSummary({ dimensions: dims(), overall_recommendation: 'Consider Alternatives' }).next_step).toBe(CA)
    expect(cautionReason(dims({ style: 'Poor' }))).toBeNull()
  })

  it('does not change the Not Recommended sentence', () => {
    const summary = summarise({ dimensions: dims({ occasion: 'Poor', formality: 'Poor', color: 'Poor' }) })
    expect(summary.verdict.overall_recommendation).toBe('Not Recommended')
    expect(summary.next_step).toBe('Consider choosing a different garment for this occasion.')
  })
})

describe('precedence between simultaneous signals', () => {
  const everything: Case = {
    dimensions: dims({ occasion: 'Fair', seasonality: 'Unable to Evaluate', color: 'Excellent', style_preference_match: 'Excellent' }, { formality: 'Low' }),
    garmentMode: 'same_garment_views',
    observations: observed([image({ image: 1, limits: ['blur'] }), image({ image: 2, limits: ['several_items', 'cropped'] })], { same_garment: 'no', differences: ['different_item'], conflicts: 'Different lapels' }),
    evidence: evidenceFor({ occasion: { cites: ['g1.type', 'g1.blur'], support: 'partial', missing: 'Blurred' } }, ['style']),
    flags: [{ dimension: 'occasion', code: 'occasion_not_selected', detail: 'beach' }, { dimension: 'color', code: 'colour_not_observed', detail: 'red' }],
  }

  it('the next step states the most important signal only', () => {
    const order: Array<[string, Case]> = [
      ['views_different', everything],
      ['views_unclear', { ...everything, observations: { ...everything.observations!, views: { same_garment: 'unclear', conflicts: 'Hard to tell' } } }],
      ['details_unavailable', { ...everything, garmentMode: undefined, observations: UNAVAILABLE_OBSERVATIONS, evidence: UNAVAILABLE_EVIDENCE }],
      ['limited_photo_evidence', { ...everything, observations: { ...everything.observations!, views: { same_garment: 'yes' } } }],
      ['check_ratings', { ...everything, observations: observed(TWO_VIEWS, { same_garment: 'yes' }) }],
      ['with_care', { ...everything, dimensions: dims({ occasion: 'Fair', color: 'Excellent', style_preference_match: 'Excellent' }), observations: observed(TWO_VIEWS, { same_garment: 'yes' }), flags: [] }],
      ['recommended', { dimensions: dims(), observations: observed(), evidence: evidenceFor() }],
    ]
    for (const [kind, input] of order) {
      const summary = summarise(input)
      expect(summary.verdict.overall_recommendation).toBe('Recommended')
      expect(summary.kind).toBe(kind)
      expect(summary.next_step).toBe(NEXT_STEP_SENTENCES[kind as keyof typeof NEXT_STEP_SENTENCES])
    }
  })

  it('the considerations are ordered: conflict, ratings, photo limits, several items, then the smaller notes', () => {
    expect(summarise(everything).things_to_consider).toEqual([
      'The photos appear to show different garments, so the ratings may not describe the garment you intend to buy. Upload views of one garment, or use "Items of one outfit" to rate several pieces together.',
      `Occasion compatibility: ${reasonOf('occasion')}`,
      `Seasonality: ${reasonOf('seasonality')}`,
      'The photos limit this assessment: blurred (view 1); partly out of frame (view 2). Ratings limited by this: occasion fit. Clearer, more complete photos would give a firmer answer.',
      'View 2 shows several items, so the ratings may describe only one of them. To rate items together, use "Items of one outfit" with one photo per item.',
      'Formality: rated with low model confidence, so treat that rating as tentative.',
      'Occasion fit: the explanation may refer to a different occasion from the one you chose, so check it before relying on that rating.',
      'The evidence behind style consistency is not available, so that rating is shown without supporting detail.',
    ])
  })

  it('is deterministic: the same input gives the same text, and the input is not modified', () => {
    const frozen = JSON.stringify(everything)
    const first = summarise(everything)
    const second = summarise(JSON.parse(frozen))
    expect({ next_step: second.next_step, things_to_consider: second.things_to_consider }).toEqual({ next_step: first.next_step, things_to_consider: first.things_to_consider })
    expect(JSON.stringify(everything)).toBe(frozen)
  })

  it('writes only fixed sentences and the rating reasons: no other model text reaches the summary', () => {
    const marked: Case = {
      ...everything,
      observations: observed([image({ image: 1, garment: 'MODEL-GARMENT', details: ['MODEL-DETAIL'], limits: ['blur'] }), image({ image: 2, garment: 'MODEL-GARMENT', limits: ['cropped'] })], { same_garment: 'no', differences: ['different_item'], conflicts: 'MODEL-CONFLICT' }),
      evidence: evidenceFor({ occasion: { support: 'partial', missing: 'MODEL-MISSING' } }),
    }
    const summary = summarise(marked)
    expect([summary.next_step, ...summary.things_to_consider].join('\n')).not.toMatch(/MODEL-/)
  })
})

// ---------------------------------------------------------------------------
// Scoring invariance and coherence, on every weighted rating combination.
// ---------------------------------------------------------------------------

const POSITIVE: readonly OverallRecommendation[] = ['Highly Recommended', 'Recommended']
/** How the report names each weighted dimension, as the reason for caution writes it. */
const LABEL_WORDS: Record<(typeof WEIGHTED)[number], string> = { occasion: 'occasion fit', formality: 'formality', style_preference_match: 'style preference match', color: 'color harmony', seasonality: 'seasonality' }
const CLEAN_POSITIVE = [NEXT_STEP_SENTENCES.highly_recommended, NEXT_STEP_SENTENCES.recommended] as string[]
const CONFLICT_NOTE = NEXT_STEP_SENTENCES.views_different_note

/** Advisory inputs that exercise every summary branch. None of them may move a verdict. */
const ADVISORY_VARIANTS: Array<[string, Omit<Case, 'dimensions'>]> = [
  ['no optional blocks', {}],
  ['clean observations and evidence', { observations: observed(), evidence: evidenceFor() }],
  ['views reported as different garments', { garmentMode: 'same_garment_views', observations: DIFFERENT_VIEWS, evidence: evidenceFor() }],
  ['views reported as unclear', { garmentMode: 'same_garment_views', observations: UNCLEAR_VIEWS, evidence: evidenceFor() }],
  ['unavailable observations and evidence', { observations: UNAVAILABLE_OBSERVATIONS, evidence: UNAVAILABLE_EVIDENCE }],
  ['a blurred, cropped photo of several items', { observations: observed([image({ limits: ['blur', 'cropped', 'several_items'], identification: 'uncertain', colour_status: 'not_visible' })]), evidence: evidenceFor({}, ['color']) }],
  ['an outfit of three items', { garmentMode: 'outfit_items', observations: observed([image({ image: 1 }), image({ image: 2 }), image({ image: 3 })]), evidence: evidenceFor() }],
  // Stage 3B-4a: a blur that can raise excellent_despite_image_limit, and evidence citing the personal photo (person_photo_cited).
  ['a blurred photo, with evidence citing the personal photo', { observations: observed([image({ limits: ['blur'] })]), evidence: evidenceFor({ occasion: { sources: ['garment_images', 'person_photo'] }, formality: { sources: ['person_photo'], cites: [] }, color: { sources: ['garment_images', 'person_photo'] } }) }],
]

function* everyCombination(): Generator<Dimensions> {
  for (const occasion of RATINGS) for (const formality of RATINGS) for (const style_preference_match of RATINGS) for (const color of RATINGS) for (const seasonality of RATINGS) {
    yield dims({ occasion, formality, style_preference_match, color, seasonality })
  }
}

describe('scoring invariance: the summary is advisory only', () => {
  it.each(ADVISORY_VARIANTS)('%s: all 3,125 combinations keep the verdict-score/3 result and their ratings', (_name, extras) => {
    let count = 0
    for (const dimensions of everyCombination()) {
      count += 1
      const expected = computeVerdict(dimensions)
      const snapshot = JSON.stringify(dimensions)
      const built = buildCompleteAnalysisResult(dimensions, undefined, extras)
      expect({ overall_recommendation: built.overall_recommendation, verdict_score: built.verdict_score }).toEqual(expected)
      expect(JSON.stringify(built.dimensions)).toBe(snapshot)
      // The summary alone, given a band, returns text and nothing else.
      const flags = built.consistency?.flags
      expect(Object.keys(buildReportSummary({ dimensions, overall_recommendation: expected.overall_recommendation, ...extras, flags })).sort()).toEqual(['next_step', 'things_to_consider'])
      expect(JSON.stringify(dimensions)).toBe(snapshot)
    }
    expect(count).toBe(3125)
  })

  it('consistency flags of every kind leave every verdict unchanged', () => {
    const flags: ConsistencyFlag[] = [
      { dimension: 'occasion', code: 'occasion_not_selected', detail: 'beach' },
      { dimension: 'formality', code: 'confident_on_partial_evidence' },
      { dimension: 'color', code: 'colour_not_observed', detail: 'red' },
      { dimension: 'occasion', code: 'excellent_despite_image_limit', detail: 'blur' },
      { dimension: 'style', code: 'person_photo_cited' },
    ]
    for (const dimensions of everyCombination()) {
      const verdict = computeVerdict(dimensions)
      const before = JSON.stringify(dimensions)
      buildReportSummary({ dimensions, overall_recommendation: verdict.overall_recommendation, flags })
      expect(JSON.stringify(dimensions)).toBe(before)
      expect(computeVerdict(dimensions)).toEqual(verdict)
    }
  })

  it('the frozen verdict-score/2 calculation is untouched by the summary', () => {
    for (const dimensions of everyCombination()) {
      const before = computeVerdictV2(dimensions)
      buildCompleteAnalysisResult(dimensions, undefined, { observations: DIFFERENT_VIEWS, garmentMode: 'same_garment_views', evidence: UNAVAILABLE_EVIDENCE })
      expect(computeVerdictV2(dimensions)).toEqual(before)
    }
  })
})

describe('coherence between the next step and the verdict, on all 3,125 combinations', () => {
  it.each(ADVISORY_VARIANTS)('%s', (_name, extras) => {
    for (const dimensions of everyCombination()) {
      const built = buildCompleteAnalysisResult(dimensions, undefined, extras)
      const band = built.overall_recommendation
      const signals = summarySignals({ dimensions, overall_recommendation: band, ...extras, flags: built.consistency?.flags })
      const cap = verdictCap(dimensions)

      // A capped verdict is never positive, so no positive sentence can sit above a "Score capped" note.
      if (cap !== null) expect(POSITIVE).not.toContain(band)

      if (signals.allUnrated) {
        expect(built.next_step).toBe(NEXT_STEP_SENTENCES.not_enough_information)
        expect(built.verdict_score).toBe(0)
      } else if (!POSITIVE.includes(band)) {
        // A negative verdict keeps its own sentence; nothing positive is ever written under it.
        const conflict = signals.viewsConflict === 'different'
        if (band === 'Not Recommended') {
          expect(built.next_step).toBe(conflict ? `${NEXT_STEP_SENTENCES.not_recommended} ${CONFLICT_NOTE}` : NEXT_STEP_SENTENCES.not_recommended)
        } else {
          // Consider Alternatives: the band's sentence with exactly one reason, taken from the ratings alone.
          const reason = cautionReason(dimensions)
          expect(reason).not.toBeNull()
          expect(built.next_step).toBe(conflict ? `${NEXT_STEP_SENTENCES.consider_alternatives} ${CONFLICT_NOTE}` : `${reason} ${NEXT_STEP_SENTENCES.consider_alternatives}`)
          // Every rating the reason names is one of the weighted ratings that is Fair, Poor or not evaluated.
          for (const key of WEIGHTED) {
            const named = new RegExp(`\\b${LABEL_WORDS[key]}\\b`, 'i').test(reason as string)
            if (named) expect(['Fair', 'Poor', 'Unable to Evaluate']).toContain(dimensions[key].rating)
          }
          expect(reason).not.toMatch(/style consistency/i)
        }
        expect(CLEAN_POSITIVE).not.toContain(built.next_step)
        expect(built.next_step).not.toBe(NEXT_STEP_SENTENCES.with_care)
        for (const sentence of CLEAN_POSITIVE) expect(built.next_step).not.toContain(sentence)
      } else {
        // A clean positive sentence is written only when nothing material limits the result.
        const material = signals.viewsConflict !== null || signals.observationsUnavailable || signals.evidenceUnavailable || signals.everyPhotoLimited || signals.lowConfidenceCore.length > 0 || signals.formalityUnrated || signals.explanationFlags.length > 0
        if (material || signals.coreFair.length > 0) expect(CLEAN_POSITIVE).not.toContain(built.next_step)
        else expect(built.next_step).toBe(band === 'Highly Recommended' ? NEXT_STEP_SENTENCES.highly_recommended : NEXT_STEP_SENTENCES.recommended)
        // A positive band never has occasion fit or formality Poor, or an occasion that was not evaluated.
        expect(dimensions.occasion.rating).not.toBe('Poor')
        expect(dimensions.formality.rating).not.toBe('Poor')
        expect(dimensions.occasion.rating).not.toBe('Unable to Evaluate')
      }

      // The restrained "no significant concerns" line stands alone, and only on a result with nothing to consider.
      if (built.things_to_consider.includes(NO_SIGNIFICANT_CONCERNS)) {
        expect(built.things_to_consider).toHaveLength(1)
        expect(KEYS.some((key) => ['Fair', 'Poor', 'Unable to Evaluate'].includes(dimensions[key].rating))).toBe(false)
        expect(signals.viewsConflict).toBeNull()
        expect(signals.observationsUnavailable || signals.evidenceUnavailable).toBe(false)
      }
      expect(built.things_to_consider.length).toBeGreaterThan(0)
      expect(built.things_to_consider).not.toContain(OLD_FALLBACK)
    }
  })
})
