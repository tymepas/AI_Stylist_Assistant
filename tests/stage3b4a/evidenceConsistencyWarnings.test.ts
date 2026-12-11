/**
 * Stage 3B-4a: two deterministic, advisory consistency warnings.
 *
 * - excellent_despite_image_limit: an Excellent rating while every garment photo reports a limit that can hide what
 *   decides that rating.
 * - person_photo_cited: a rating other than colour harmony whose validated evidence cites the personal photo.
 *
 * These tests pin what each rule reads and when it fires. They cannot show that a flagged rating is wrong, or that
 * an unflagged one is right: the rules read the model's own observations and evidence, not the photo. Every fixture
 * is synthetic and anonymous.
 */

import { describe, expect, it } from '@jest/globals'
import { LIMITS_THAT_CAN_HIDE, checkConsistency } from '@/lib/services/consistencyService'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { computeVerdict } from '@/lib/services/analysisService'
import { NEXT_STEP_SENTENCES, buildReportSummary } from '@/lib/services/reportSummary'
import { sanitizeConsistency } from '@/lib/services/analysisResponseValidation'
import { CONSISTENCY_FLAG_CODES } from '@/lib/constants/consistencyFlags'
import type { ConsistencyFlag, Dimensions, DimensionEvidence, GarmentObservation, ImageLimitation, Observations, Rating, RatingEvidence } from '@/types/schema'

const KEYS = ['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'] as const
type Key = (typeof KEYS)[number]
const ALL_LIMITS: ImageLimitation[] = ['lighting', 'shadow', 'occlusion', 'cropped', 'blur', 'low_resolution', 'angle', 'partial_view', 'image_text', 'several_items']

function dims(ratings: Partial<Record<Key, Rating>> = {}): Dimensions {
  return Object.fromEntries(KEYS.map((key) => [key, { rating: ratings[key] ?? 'Good', reason: `Synthetic reason for ${key}.`, confidence: 'High' }])) as unknown as Dimensions
}
const excellent = (...keys: Key[]) => dims(Object.fromEntries(keys.map((key) => [key, 'Excellent'])))
const ALL_EXCELLENT = excellent(...KEYS)

function image(n: number, limits: ImageLimitation[] = [], overrides: Partial<GarmentObservation> = {}): GarmentObservation {
  return { image: n, garment: 'jacket', category: 'outerwear', identification: 'observed', colours: { dominant: ['navy'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: ['collar'], limits, ...overrides }
}
const observed = (...images: GarmentObservation[]): Observations => ({ availability: 'available', images })

function evidenceFor(entries: Partial<Record<Key, Partial<DimensionEvidence>>> = {}, omit: Key[] = []): RatingEvidence {
  const dimensions = Object.fromEntries(KEYS.filter((key) => !omit.includes(key)).map((key) => [key, { sources: ['garment_images'], cites: ['g1.type'], support: 'sufficient', ...entries[key] }])) as RatingEvidence['dimensions']
  return { availability: omit.length > 0 ? 'partial' : 'available', dimensions }
}

const codes = (flags: ConsistencyFlag[], code: ConsistencyFlag['code']) => flags.filter((flag) => flag.code === code)
const limitFlags = (dimensions: Dimensions, observations?: Observations, evidence?: RatingEvidence) => codes(checkConsistency({ dimensions, observations, evidence }), 'excellent_despite_image_limit')
const photoFlags = (dimensions: Dimensions, evidence?: RatingEvidence, observations?: Observations) => codes(checkConsistency({ dimensions, observations, evidence }), 'person_photo_cited')

describe('excellent_despite_image_limit: the fixed table', () => {
  it('counts blur, low resolution, a crop, too little of the garment and an occlusion for every rating but colour harmony', () => {
    for (const key of ['occasion', 'formality', 'style', 'style_preference_match', 'seasonality'] as const) {
      expect([...LIMITS_THAT_CAN_HIDE[key]].sort()).toEqual(['blur', 'cropped', 'low_resolution', 'occlusion', 'partial_view'])
    }
    expect([...LIMITS_THAT_CAN_HIDE.color].sort()).toEqual(['lighting', 'shadow'])
  })

  it.each(['blur', 'low_resolution', 'cropped', 'partial_view', 'occlusion'] as const)('%s on the only photo flags every Excellent rating except colour harmony', (limit) => {
    const flags = limitFlags(ALL_EXCELLENT, observed(image(1, [limit])))
    expect(flags.map((flag) => flag.dimension).sort()).toEqual(['formality', 'occasion', 'seasonality', 'style', 'style_preference_match'])
    expect(flags.every((flag) => flag.detail === limit)).toBe(true)
  })

  it.each(['lighting', 'shadow'] as const)('%s counts for colour harmony only, never for construction', (limit) => {
    const flags = limitFlags(ALL_EXCELLENT, observed(image(1, [limit])))
    expect(flags).toEqual([{ dimension: 'color', code: 'excellent_despite_image_limit', detail: limit }])
  })

  it.each(['angle', 'image_text', 'several_items'] as const)('%s alone never flags', (limit) => {
    expect(limitFlags(ALL_EXCELLENT, observed(image(1, [limit])))).toEqual([])
  })

  it('flags only Excellent ratings: Good, Fair, Poor and Unable to Evaluate under the same blur are left alone', () => {
    const dimensions = dims({ occasion: 'Good', formality: 'Fair', style: 'Poor', seasonality: 'Unable to Evaluate', style_preference_match: 'Excellent' })
    expect(limitFlags(dimensions, observed(image(1, ['blur']))).map((flag) => flag.dimension)).toEqual(['style_preference_match'])
  })

  it('names every relevant limit of the photo, sorted, and leaves out the irrelevant ones', () => {
    const [flag] = limitFlags(excellent('occasion'), observed(image(1, ['several_items', 'occlusion', 'lighting', 'blur'])))
    expect(flag).toEqual({ dimension: 'occasion', code: 'excellent_despite_image_limit', detail: 'blur, occlusion' })
  })
})

describe('excellent_despite_image_limit: several photos', () => {
  it('does not fire when another view of the same garment is not limited (a detail crop next to a full view)', () => {
    expect(limitFlags(ALL_EXCELLENT, observed(image(1), image(2, ['cropped', 'partial_view'])))).toEqual([])
  })

  it('fires when every view is limited, even by different limits, and names them all', () => {
    const [flag] = limitFlags(excellent('formality'), observed(image(1, ['blur']), image(2, ['cropped'])))
    expect(flag).toEqual({ dimension: 'formality', code: 'excellent_despite_image_limit', detail: 'blur, cropped' })
  })

  it('does not fire when one view is limited only by lighting and the other by blur (lighting does not hide construction)', () => {
    expect(limitFlags(excellent('formality'), observed(image(1, ['lighting']), image(2, ['blur'])))).toEqual([])
  })

  it('outfit items: fires only when every item photo is limited, so one unreadable item is not flagged on its own', () => {
    expect(limitFlags(excellent('occasion'), observed(image(1, ['blur']), image(2), image(3)))).toEqual([])
    expect(limitFlags(excellent('occasion'), observed(image(1, ['blur']), image(2, ['occlusion']), image(3, ['low_resolution'])))).toHaveLength(1)
  })

  it('outfit items that each show several items, with no other limit, never fire', () => {
    expect(limitFlags(ALL_EXCELLENT, observed(image(1, ['several_items']), image(2, ['several_items'])))).toEqual([])
  })
})

describe('excellent_despite_image_limit: missing or legacy blocks', () => {
  it('never fires without validated observations: an unavailable block is not proof of a limit', () => {
    expect(limitFlags(ALL_EXCELLENT, { availability: 'unavailable', images: [] })).toEqual([])
    expect(limitFlags(ALL_EXCELLENT, undefined)).toEqual([])
  })

  it('reads the observations only: it fires the same with evidence that says sufficient, partial, or none at all', () => {
    const obs = observed(image(1, ['blur']))
    const expected = limitFlags(excellent('occasion'), obs)
    expect(expected).toHaveLength(1)
    expect(limitFlags(excellent('occasion'), obs, evidenceFor())).toEqual(expected)
    expect(limitFlags(excellent('occasion'), obs, evidenceFor({ occasion: { support: 'partial', missing: 'Detail unclear.' } }))).toEqual(expected)
    expect(limitFlags(excellent('occasion'), obs, { availability: 'unavailable', dimensions: {} })).toEqual(expected)
  })
})

describe('person_photo_cited', () => {
  it.each(['occasion', 'formality', 'seasonality', 'style', 'style_preference_match'] as const)('fires when the %s evidence lists the personal photo as a source', (key) => {
    const flags = photoFlags(dims(), evidenceFor({ [key]: { sources: ['garment_images', 'person_photo'] } }))
    expect(flags).toEqual([{ dimension: key, code: 'person_photo_cited' }])
  })

  it('never fires for colour harmony, which may use the personal photo', () => {
    expect(photoFlags(dims(), evidenceFor({ color: { sources: ['garment_images', 'person_photo'] } }))).toEqual([])
  })

  it('fires on every non-colour rating that cites it, whatever the rating, and on nothing else', () => {
    const evidence = evidenceFor(Object.fromEntries(KEYS.map((key) => [key, { sources: ['person_photo'], cites: [] }])))
    expect(photoFlags(dims({ occasion: 'Poor', style: 'Excellent' }), evidence).map((flag) => flag.dimension)).toEqual(['occasion', 'formality', 'seasonality', 'style', 'style_preference_match'])
  })

  it('reads only validated evidence: none when evidence is unavailable or absent, and only the dimensions that passed when it is partial', () => {
    expect(photoFlags(dims(), { availability: 'unavailable', dimensions: {} })).toEqual([])
    expect(photoFlags(dims(), undefined)).toEqual([])
    const partial = evidenceFor({ occasion: { sources: ['person_photo'], cites: [] } }, ['formality'])
    expect(photoFlags(dims(), partial).map((flag) => flag.dimension)).toEqual(['occasion'])
  })

  it('does not change the evidence it reads', () => {
    const evidence = evidenceFor({ style: { sources: ['garment_images', 'person_photo'] } })
    const before = JSON.stringify(evidence)
    checkConsistency({ dimensions: dims(), evidence })
    expect(JSON.stringify(evidence)).toBe(before)
  })
})

describe('several warnings at once, next to the existing ones', () => {
  it('keeps the existing flags first and in their order, then the two new ones', () => {
    const flags = checkConsistency({
      dimensions: { ...excellent('occasion', 'formality'), occasion: { rating: 'Excellent', reason: 'Suits a beach day.', confidence: 'High' } },
      observations: observed(image(1, ['blur'])),
      evidence: evidenceFor({ occasion: { support: 'partial', missing: 'Detail unclear.' }, formality: { sources: ['garment_images', 'person_photo'] } }),
      occasion: 'Office Work',
    })
    expect(flags.map((flag) => `${flag.dimension}:${flag.code}`)).toEqual([
      'occasion:occasion_not_selected',
      'occasion:confident_on_partial_evidence',
      'occasion:excellent_despite_image_limit',
      'formality:excellent_despite_image_limit',
      'formality:person_photo_cited',
    ])
  })

  it('raises nothing new on a clean result', () => {
    expect(checkConsistency({ dimensions: ALL_EXCELLENT, observations: observed(image(1)), evidence: evidenceFor() })).toEqual([])
  })
})

describe('the report summary', () => {
  const summarise = (dimensions: Dimensions, observations?: Observations, evidence?: RatingEvidence, withFlags = true) => {
    const flags = withFlags ? checkConsistency({ dimensions, observations, evidence }) : []
    const verdict = computeVerdict(dimensions)
    return buildReportSummary({ dimensions, overall_recommendation: verdict.overall_recommendation, observations, evidence, flags })
  }

  it('names an Excellent rating under a relevant limit as potentially affected when its evidence does not cite the limit', () => {
    const summary = summarise(excellent('occasion', 'formality'), observed(image(1, ['blur'])), evidenceFor({ formality: { cites: ['g1.type', 'g1.blur'], support: 'partial', missing: 'Blurred.' } }))
    // Formality cites the blur itself: "limited by this". Occasion fit is inferred from the table only: "potentially affected".
    expect(summary.things_to_consider).toContain('The garment photo limits this assessment: blurred. Ratings limited by this: formality. Ratings potentially affected: occasion fit. A clearer, more complete photo would give a firmer answer.')
    const onlyInferred = summarise(excellent('occasion', 'formality'), observed(image(1, ['blur'])), evidenceFor())
    expect(onlyInferred.things_to_consider).toContain('The garment photo limits this assessment: blurred. Ratings potentially affected: occasion fit and formality. A clearer, more complete photo would give a firmer answer.')
    // Without the warning, only the rating that cites the blur is named.
    const before = summarise(excellent('occasion', 'formality'), observed(image(1, ['blur'])), evidenceFor({ formality: { cites: ['g1.type', 'g1.blur'], support: 'partial', missing: 'Blurred.' } }), false)
    expect(before.things_to_consider).toContain('The garment photo limits this assessment: blurred. Ratings limited by this: formality. A clearer, more complete photo would give a firmer answer.')
  })

  it('adds no separate line for excellent_despite_image_limit and never changes the next step', () => {
    for (const dimensions of [ALL_EXCELLENT, excellent('occasion'), dims({ occasion: 'Excellent', formality: 'Fair' })]) {
      const withFlags = summarise(dimensions, observed(image(1, ['blur'])), evidenceFor())
      const without = summarise(dimensions, observed(image(1, ['blur'])), evidenceFor(), false)
      expect(withFlags.next_step).toBe(without.next_step)
      expect(withFlags.things_to_consider.length).toBe(without.things_to_consider.length)
    }
  })

  it('adds one line for person_photo_cited, naming every rating it concerns', () => {
    const one = summarise(ALL_EXCELLENT, observed(image(1)), evidenceFor({ style: { sources: ['garment_images', 'person_photo'] } }))
    expect(one.things_to_consider).toEqual(['Style consistency: this assessment cites your personal photo where evidence from the garment photo is expected, so check it against the garment photo before relying on that rating.'])
    const several = summarise(dims(), observed(image(1)), evidenceFor({ occasion: { sources: ['person_photo'], cites: [] }, formality: { sources: ['garment_images', 'person_photo'] } }))
    expect(several.things_to_consider.filter((line) => line.includes('personal photo'))).toEqual([
      'Occasion fit and formality: these assessments cite your personal photo where evidence from the garment photo is expected, so check them against the garment photo before relying on those ratings.',
    ])
  })

  it('qualifies the unqualified positive next step: Highly Recommended with person_photo_cited alone', () => {
    const summary = summarise(ALL_EXCELLENT, observed(image(1)), evidenceFor({ style: { sources: ['garment_images', 'person_photo'] } }))
    expect(computeVerdict(ALL_EXCELLENT).overall_recommendation).toBe('Highly Recommended')
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.check_garment_photo)
    expect(summary.next_step).toBe('Some assessments cite your personal photo where garment-specific evidence is expected; check them against the garment photo before deciding.')
    // Without the flag the same result keeps its own sentence.
    expect(summarise(ALL_EXCELLENT, observed(image(1)), evidenceFor()).next_step).toBe(NEXT_STEP_SENTENCES.highly_recommended)
  })

  it('qualifies the unqualified positive next step: Recommended with person_photo_cited alone', () => {
    const dimensions = dims()
    expect(computeVerdict(dimensions).overall_recommendation).toBe('Recommended')
    expect(summarise(dimensions, observed(image(1)), evidenceFor({ occasion: { sources: ['person_photo'], cites: [] } })).next_step).toBe(NEXT_STEP_SENTENCES.check_garment_photo)
    expect(summarise(dimensions, observed(image(1)), evidenceFor()).next_step).toBe(NEXT_STEP_SENTENCES.recommended)
  })

  it('every earlier warning keeps precedence over person_photo_cited', () => {
    const cited: Partial<Record<Key, Partial<DimensionEvidence>>> = { formality: { sources: ['garment_images', 'person_photo'] } }
    const twoViews = (views: Observations['views']): Observations => ({ ...observed(image(1), image(2)), views })
    const cases: Array<[string, Dimensions, Observations, RatingEvidence, string]> = [
      ['views of different garments', ALL_EXCELLENT, twoViews({ same_garment: 'no', differences: ['different_item'], conflicts: 'Two different jackets' }), evidenceFor(cited), NEXT_STEP_SENTENCES.views_different],
      ['every photo limited', ALL_EXCELLENT, observed(image(1, ['blur'])), evidenceFor(cited), NEXT_STEP_SENTENCES.limited_photo_evidence],
      ['observations unavailable', ALL_EXCELLENT, { availability: 'unavailable', images: [] }, evidenceFor(cited), NEXT_STEP_SENTENCES.details_unavailable],
      ['an existing flagged key rating', { ...ALL_EXCELLENT, occasion: { rating: 'Excellent', reason: 'Right for a beach day.', confidence: 'High' } }, observed(image(1)), evidenceFor(cited), NEXT_STEP_SENTENCES.check_ratings],
      ['formality rated Fair', dims({ occasion: 'Excellent', formality: 'Fair', style_preference_match: 'Excellent', color: 'Excellent', seasonality: 'Excellent' }), observed(image(1)), evidenceFor({ occasion: { sources: ['garment_images', 'person_photo'] } }), NEXT_STEP_SENTENCES.with_care],
    ]
    for (const [name, dimensions, observations, evidence, expected] of cases) {
      const flags = checkConsistency({ dimensions, observations, evidence, occasion: 'Office Work' })
      expect({ name, cited: flags.some((flag) => flag.code === 'person_photo_cited') }).toEqual({ name, cited: true })
      const verdict = computeVerdict(dimensions)
      expect({ name, next: buildReportSummary({ dimensions, overall_recommendation: verdict.overall_recommendation, garmentMode: observations.images.length > 1 ? 'same_garment_views' : 'single', observations, evidence, flags }).next_step }).toEqual({ name, next: expected })
    }
  })

  it('negative verdicts keep their own next step with person_photo_cited', () => {
    const notRecommended = dims({ occasion: 'Poor', formality: 'Poor' })
    const consider = dims({ occasion: 'Fair', formality: 'Fair', style_preference_match: 'Fair', color: 'Fair', seasonality: 'Fair' })
    const evidence = evidenceFor({ style: { sources: ['garment_images', 'person_photo'] } })
    for (const dimensions of [notRecommended, consider]) {
      const band = computeVerdict(dimensions).overall_recommendation
      expect(['Not Recommended', 'Consider Alternatives']).toContain(band)
      expect(summarise(dimensions, observed(image(1)), evidence).next_step).toBe(summarise(dimensions, observed(image(1)), evidence, false).next_step)
    }
  })

  it('excellent_despite_image_limit and person_photo_cited together: both shown, the limited-evidence next step kept', () => {
    const dimensions = excellent('occasion', 'formality')
    const summary = summarise(dimensions, observed(image(1, ['blur'])), evidenceFor({ formality: { sources: ['garment_images', 'person_photo'] } }))
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.limited_photo_evidence)
    expect(summary.things_to_consider).toEqual([
      'The garment photo limits this assessment: blurred. Ratings potentially affected: occasion fit and formality. A clearer, more complete photo would give a firmer answer.',
      'Formality: this assessment cites your personal photo where evidence from the garment photo is expected, so check it against the garment photo before relying on that rating.',
    ])
  })

  it('a clean positive result is unchanged: no new line, its own next step', () => {
    const summary = summarise(ALL_EXCELLENT, observed(image(1)), evidenceFor())
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.highly_recommended)
    expect(summary.things_to_consider).toEqual(['No significant concerns were identified in the available assessment.'])
  })

  it('a result without either warning reads exactly as before', () => {
    const cases: Array<[Dimensions, Observations | undefined, RatingEvidence | undefined]> = [
      [ALL_EXCELLENT, observed(image(1)), evidenceFor()],
      [dims({ occasion: 'Fair' }), observed(image(1, ['lighting'])), evidenceFor()],
      [ALL_EXCELLENT, observed(image(1), image(2, ['cropped'])), evidenceFor()],
      [dims(), undefined, undefined],
    ]
    for (const [dimensions, observations, evidence] of cases) {
      const flags = checkConsistency({ dimensions, observations, evidence })
      expect(flags.filter((flag) => flag.code === 'excellent_despite_image_limit' || flag.code === 'person_photo_cited')).toEqual([])
      expect(summarise(dimensions, observations, evidence)).toEqual(summarise(dimensions, observations, evidence, false))
    }
  })

  it('the assembled result carries the warnings and keeps the verdict, the score, the ratings and the confidence', () => {
    const dimensions = excellent('occasion', 'formality', 'style')
    const snapshot = JSON.stringify(dimensions)
    const result = buildCompleteAnalysisResult(dimensions, undefined, { observations: observed(image(1, ['blur'])), evidence: evidenceFor({ style: { sources: ['garment_images', 'person_photo'] } }) })
    expect({ overall_recommendation: result.overall_recommendation, verdict_score: result.verdict_score }).toEqual(computeVerdict(dimensions))
    expect(JSON.stringify(result.dimensions)).toBe(snapshot)
    expect(result.consistency?.flags.map((flag) => `${flag.dimension}:${flag.code}`)).toEqual(['occasion:excellent_despite_image_limit', 'formality:excellent_despite_image_limit', 'style:excellent_despite_image_limit', 'style:person_photo_cited'])
  })
})

describe('the browser accepts exactly the known codes', () => {
  it('keeps both new codes, with and without a detail', () => {
    const flags = [{ dimension: 'occasion', code: 'excellent_despite_image_limit', detail: 'blur' }, { dimension: 'style', code: 'person_photo_cited' }]
    expect(sanitizeConsistency({ flags })).toEqual({ flags })
  })

  it('still drops an unknown code and a malformed flag, and keeps the rest', () => {
    expect(sanitizeConsistency({ flags: [{ dimension: 'occasion', code: 'made_up_code' }, { dimension: 'nowhere', code: 'person_photo_cited' }, { dimension: 'style', code: 'person_photo_cited' }] })).toEqual({ flags: [{ dimension: 'style', code: 'person_photo_cited' }] })
  })

  it('the vocabulary is the three existing codes plus the two new ones, in that order', () => {
    expect([...CONSISTENCY_FLAG_CODES]).toEqual(['colour_not_observed', 'occasion_not_selected', 'confident_on_partial_evidence', 'excellent_despite_image_limit', 'person_photo_cited'])
  })

  it('every limit word used in a detail is a known image limit', () => {
    for (const limits of Object.values(LIMITS_THAT_CAN_HIDE)) for (const limit of limits) expect(ALL_LIMITS).toContain(limit)
  })
})
