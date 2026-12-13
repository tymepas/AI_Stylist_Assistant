/**
 * R1: how a measured low brightness reaches the summary text ("Things to consider" and the next step).
 *
 * Advisory only. The measurement qualifies a positive next step when EVERY garment photo is limited, names the
 * affected photos in its own line, and never changes a rating, the score or the band. A result without photo checks,
 * or whose checks say `not_low` or `unavailable`, reads exactly as it did.
 */

import { describe, expect, it } from '@jest/globals'
import { PHOTO_CHECKS_VERSION, type PhotoBrightness, type PhotoChecks } from '@/lib/constants/photoChecks'
import type { GarmentMode } from '@/lib/constants/garmentModes'
import { computeVerdict } from '@/lib/services/analysisService'
import { NEXT_STEP_SENTENCES, NO_SIGNIFICANT_CONCERNS, buildReportSummary, nextStepKind, outfitBrightnessStep, qualifyMockSummary, summarySignals, type ReportSummaryInput } from '@/lib/services/reportSummary'
import type { ConsistencyFlag, Dimensions, ImageLimitation, Observations, OverallRecommendation, Rating, RatingEvidence } from '@/types/schema'

const KEYS = ['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'] as const

function dims(rating: Rating = 'Excellent', overrides: Partial<Record<(typeof KEYS)[number], Rating>> = {}): Dimensions {
  return Object.fromEntries(KEYS.map((key) => [key, { rating: overrides[key] ?? rating, reason: `The ${key} reason.`, confidence: 'High' }])) as unknown as Dimensions
}

const checks = (...brightness: PhotoBrightness[]): PhotoChecks => ({ version: PHOTO_CHECKS_VERSION, garment_images: brightness.map((value, index) => ({ image: index + 1, brightness: value })) })

function observations(limits: ImageLimitation[][], views?: Observations['views']): Observations {
  return {
    availability: 'available',
    images: limits.map((entry, index) => ({ image: index + 1, garment: 'Blazer', category: 'outerwear', identification: 'observed', colours: { dominant: ['navy'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: ['Notched lapels'], limits: entry })),
    ...(views ? { views } : {}),
  } as Observations
}

function evidence(cites: Partial<Record<(typeof KEYS)[number], string[]>> = {}): RatingEvidence {
  return {
    availability: 'available',
    dimensions: Object.fromEntries(KEYS.map((key) => [key, { sources: ['garment_images'], cites: cites[key] ?? ['g1.type'], support: 'sufficient', missing: '' }])),
  } as unknown as RatingEvidence
}

function summarise(input: Partial<ReportSummaryInput> & { dimensions: Dimensions }) {
  const band = computeVerdict(input.dimensions as never).overall_recommendation
  return { band, ...buildReportSummary({ overall_recommendation: band, ...input }) }
}

const SINGLE_LINE = 'The garment photo has low measured brightness, which may make colour and garment details harder to assess.'
const UNQUALIFIED = [NEXT_STEP_SENTENCES.highly_recommended, NEXT_STEP_SENTENCES.recommended]

describe('the wording of the positive next steps', () => {
  it('no next step asserts confidence in the purchase or in the assessment', () => {
    for (const sentence of Object.values(NEXT_STEP_SENTENCES)) {
      expect(sentence).not.toMatch(/with confidence|move forward|strong option|guarantee|certain(ly)?\b|definitely/i)
    }
    expect(NEXT_STEP_SENTENCES.highly_recommended).toBe('The ratings indicate a strong fit for this occasion.')
    expect(NEXT_STEP_SENTENCES.recommended).toBe('The ratings indicate a good fit for this occasion; review the considerations before deciding.')
    expect(NEXT_STEP_SENTENCES.limited_photo_evidence).toBe('The ratings are positive, but they rest on limited photo evidence; check the garment with clearer photos before purchasing.')
    expect(NEXT_STEP_SENTENCES.low_measured_brightness).toBe('The ratings are positive, but low photo brightness was measured; check the garment with a clearer photo before purchasing.')
  })

  it('the positive sentences speak of the ratings, not of the photos', () => {
    for (const sentence of UNQUALIFIED) {
      expect(sentence).toMatch(/^The ratings indicate/)
      expect(sentence).not.toMatch(/photo|evidence|reliab/i)
    }
  })
})

describe('one garment photo', () => {
  it('Highly Recommended with a low measured brightness: qualified, and the band is unchanged', () => {
    const summary = summarise({ dimensions: dims('Excellent'), observations: observations([[]]), evidence: evidence(), photoChecks: checks('low') })
    expect(summary.band).toBe('Highly Recommended')
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.low_measured_brightness)
    expect(summary.things_to_consider).toEqual([SINGLE_LINE])
    expect(summary.things_to_consider).not.toContain(NO_SIGNIFICANT_CONCERNS)
  })

  it('Recommended with a low measured brightness: qualified in the same way', () => {
    const summary = summarise({ dimensions: dims('Good'), observations: observations([[]]), evidence: evidence(), photoChecks: checks('low') })
    expect(summary.band).toBe('Recommended')
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.low_measured_brightness)
    expect(summary.things_to_consider).toEqual([SINGLE_LINE])
  })

  it.each([
    ['no photo checks', undefined],
    ['brightness not low', checks('not_low')],
    ['measurement unavailable', checks('unavailable')],
  ])('a positive result with %s reads exactly as a result without the field', (_label, photoChecks) => {
    for (const rating of ['Excellent', 'Good'] as const) {
      const base = { dimensions: dims(rating), observations: observations([[]]), evidence: evidence() }
      const without = summarise(base)
      const withChecks = summarise({ ...base, photoChecks })
      expect(withChecks).toEqual(without)
      expect(UNQUALIFIED).toContain(withChecks.next_step)
      expect(withChecks.things_to_consider).toEqual([NO_SIGNIFICANT_CONCERNS])
    }
  })

  it('a limit the model reported keeps its own sentence and line, with or without a measurement that is not low', () => {
    const base = { dimensions: dims('Excellent'), observations: observations([['blur']]), evidence: evidence({ occasion: ['g1.type', 'g1.blur'] }) }
    const reported = summarise({ ...base, photoChecks: checks('not_low') })
    expect(reported).toEqual(summarise(base))
    expect(reported.next_step).toBe(NEXT_STEP_SENTENCES.limited_photo_evidence)
    expect(reported.things_to_consider).toEqual(['The garment photo limits this assessment: blurred. Ratings limited by this: occasion fit. A clearer, more complete photo would give a firmer answer.'])
  })

  it('measured AND reported lighting: one line, not two; the reported limit decides the wording', () => {
    const base = { dimensions: dims('Excellent'), observations: observations([['lighting']]), evidence: evidence({ color: ['g1.colour', 'g1.lighting'] }) }
    const both = summarise({ ...base, photoChecks: checks('low') })
    expect(both).toEqual(summarise(base))
    expect(both.next_step).toBe(NEXT_STEP_SENTENCES.limited_photo_evidence)
    expect(both.things_to_consider).toEqual(['The garment photo limits this assessment: lighting may affect the colours. Ratings limited by this: color harmony. A clearer, more complete photo would give a firmer answer.'])
    expect(both.things_to_consider.join(' ')).not.toContain('measured')
  })

  it('measured, with a different reported limit: both are said, each once', () => {
    const summary = summarise({ dimensions: dims('Excellent'), observations: observations([['blur']]), evidence: evidence(), photoChecks: checks('low') })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.limited_photo_evidence)
    expect(summary.things_to_consider).toEqual([
      'The garment photo limits this assessment: blurred. A clearer, more complete photo would give a firmer answer.',
      SINGLE_LINE,
    ])
  })

  it('names no rating as affected: brightness alone does not show which ratings rest on what could not be seen', () => {
    const summary = summarise({ dimensions: dims('Excellent'), observations: observations([[]]), evidence: evidence(), photoChecks: checks('low') })
    const text = [summary.next_step, ...summary.things_to_consider].join(' ')
    expect(text).not.toMatch(/Ratings limited by this|Ratings potentially affected|occasion fit|formality|color harmony|seasonality|style/i)
    expect(summarySignals({ dimensions: dims('Excellent'), overall_recommendation: 'Highly Recommended', observations: observations([[]]), evidence: evidence(), photoChecks: checks('low') })).toMatchObject({
      everyPhotoLimited: true, everyPhotoReportedLimited: false, measuredLowBrightness: [1], ratingsCitingLimits: [], ratingsPotentiallyAffected: [], excellentDespiteLimit: [],
    })
  })
})

describe('Consider Alternatives and Not Recommended keep their own policy', () => {
  it.each([
    ['Consider Alternatives', dims('Fair'), 'Occasion fit and formality are rated Fair. Compare this with a few alternatives before purchasing.'],
    ['Not Recommended', dims('Poor'), NEXT_STEP_SENTENCES.not_recommended],
  ] as const)('%s: the next step is not softened or replaced by a dark photo', (band, dimensions, expected) => {
    const base = { dimensions, observations: observations([[]]), evidence: evidence() }
    const dark = summarise({ ...base, photoChecks: checks('low') })
    expect(dark.band).toBe(band)
    expect(dark.next_step).toBe(expected)
    expect(dark.next_step).toBe(summarise(base).next_step)
    // The measurement is still stated, after the ratings that need attention.
    expect(dark.things_to_consider[dark.things_to_consider.length - 1]).toBe(SINGLE_LINE)
    expect(dark.things_to_consider.slice(0, -1)).toEqual(summarise(base).things_to_consider)
  })

  it('nothing rated: not enough information comes first', () => {
    const summary = summarise({ dimensions: dims('Unable to Evaluate'), observations: observations([[]]), photoChecks: checks('low') })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.not_enough_information)
  })
})

describe('several views of one garment', () => {
  const VIEWS: GarmentMode = 'same_garment_views'
  const same = { same_garment: 'yes' } as Observations['views']

  it('one dark view among usable views: named as that view, and the next step is not qualified', () => {
    const base = { dimensions: dims('Excellent'), garmentMode: VIEWS, observations: observations([[], [], []], same), evidence: evidence() }
    const summary = summarise({ ...base, photoChecks: checks('not_low', 'low', 'not_low') })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.highly_recommended)
    expect(summary.things_to_consider).toEqual(['View 2 has low measured brightness, which may make colour and garment details harder to assess.'])
    expect(summary.things_to_consider.join(' ')).not.toMatch(/The photos limit|every|all /i)
  })

  it('every view dark: qualified, and each view is named', () => {
    const summary = summarise({ dimensions: dims('Good'), garmentMode: VIEWS, observations: observations([[], []], same), evidence: evidence(), photoChecks: checks('low', 'low') })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.low_measured_brightness)
    expect(summary.things_to_consider).toEqual(['Views 1 and 2 have low measured brightness, which may make colour and garment details harder to assess.'])
  })

  it('one view limited by the model, the other by the measurement: every photo is limited', () => {
    const summary = summarise({ dimensions: dims('Excellent'), garmentMode: VIEWS, observations: observations([['blur'], []], same), evidence: evidence(), photoChecks: checks('not_low', 'low') })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.low_measured_brightness)
    expect(summary.things_to_consider).toEqual([
      'The photos limit this assessment: blurred (view 1). Clearer, more complete photos would give a firmer answer.',
      'View 2 has low measured brightness, which may make colour and garment details harder to assess.',
    ])
  })

  it('a conflict between the views keeps precedence over a dark photo', () => {
    const different = summarise({ dimensions: dims('Excellent'), garmentMode: VIEWS, observations: observations([[], []], { same_garment: 'no' } as Observations['views']), evidence: evidence(), photoChecks: checks('low', 'low') })
    expect(different.next_step).toBe(NEXT_STEP_SENTENCES.views_different)
    const unclear = summarise({ dimensions: dims('Excellent'), garmentMode: VIEWS, observations: observations([[], []], { same_garment: 'unclear' } as Observations['views']), evidence: evidence(), photoChecks: checks('low', 'low') })
    expect(unclear.next_step).toBe(NEXT_STEP_SENTENCES.views_unclear)
    expect(different.things_to_consider).toContain('Views 1 and 2 have low measured brightness, which may make colour and garment details harder to assess.')
  })
})

describe('an outfit of several items', () => {
  const OUTFIT: GarmentMode = 'outfit_items'

  const ONE = 'The ratings are positive, but low brightness was measured for Item 3; check that item with a clearer photo before purchasing.'
  const TWO = 'The ratings are positive, but low brightness was measured for Items 1 and 3; check those items with clearer photos before purchasing.'

  it('the sentence names the items, singular and plural, with the existing naming helper', () => {
    expect(outfitBrightnessStep([2])).toBe('The ratings are positive, but low brightness was measured for Item 2; check that item with a clearer photo before purchasing.')
    expect(outfitBrightnessStep([3])).toBe(ONE)
    expect(outfitBrightnessStep([1, 3])).toBe(TWO)
    expect(outfitBrightnessStep([1, 2, 3])).toBe('The ratings are positive, but low brightness was measured for Items 1, 2 and 3; check those items with clearer photos before purchasing.')
  })

  it.each([['Excellent', 'Highly Recommended'], ['Good', 'Recommended']] as const)('one item dark, all %s (%s): the next step advises checking that item, and no other item is implied', (rating, band) => {
    const summary = summarise({ dimensions: dims(rating), garmentMode: OUTFIT, observations: observations([[], [], []]), evidence: evidence(), photoChecks: checks('not_low', 'not_low', 'low') })
    expect(summary.band).toBe(band)
    expect(summary.next_step).toBe(ONE)
    expect(summary.things_to_consider).toEqual(['Item 3 has low measured brightness, which may make colour and garment details harder to assess.'])
    expect([summary.next_step, ...summary.things_to_consider].join(' ')).not.toMatch(/Item 1|Item 2|Items|photos limit|every|all /i)
  })

  it('several items dark, not all: each is named', () => {
    const summary = summarise({ dimensions: dims('Good'), garmentMode: OUTFIT, observations: observations([[], [], []]), evidence: evidence(), photoChecks: checks('low', 'not_low', 'low') })
    expect(summary.next_step).toBe(TWO)
    expect(summary.things_to_consider).toEqual(['Items 1 and 3 have low measured brightness, which may make colour and garment details harder to assess.'])
    expect(summary.next_step).not.toMatch(/Item 2|2/)
  })

  it('every item dark: qualified, naming every item', () => {
    const summary = summarise({ dimensions: dims('Excellent'), garmentMode: OUTFIT, observations: observations([[], []]), evidence: evidence(), photoChecks: checks('low', 'low') })
    expect(summary.next_step).toBe('The ratings are positive, but low brightness was measured for Items 1 and 2; check those items with clearer photos before purchasing.')
  })

  it('an item that could not be measured is not named as dark', () => {
    const summary = summarise({ dimensions: dims('Excellent'), garmentMode: OUTFIT, observations: observations([[], []]), evidence: evidence(), photoChecks: checks('low', 'unavailable') })
    expect(summary.next_step).toBe('The ratings are positive, but low brightness was measured for Item 1; check that item with a clearer photo before purchasing.')
    expect(summary.things_to_consider).toEqual(['Item 1 has low measured brightness, which may make colour and garment details harder to assess.'])
  })

  it('no outfit item dark: the next step is the plain positive one', () => {
    for (const photoChecks of [checks('not_low', 'not_low'), checks('unavailable', 'not_low'), undefined]) {
      expect(summarise({ dimensions: dims('Excellent'), garmentMode: OUTFIT, observations: observations([[], []]), evidence: evidence(), photoChecks }).next_step).toBe(NEXT_STEP_SENTENCES.highly_recommended)
    }
  })

  it('negative bands keep their own next step with dark items', () => {
    const base = { garmentMode: OUTFIT, observations: observations([[], []]), evidence: evidence() }
    for (const [dimensions, photoChecks] of [[dims('Fair'), checks('low', 'not_low')], [dims('Poor'), checks('low', 'low')]] as const) {
      const dark = summarise({ ...base, dimensions, photoChecks })
      expect(['Consider Alternatives', 'Not Recommended']).toContain(dark.band)
      expect(dark.next_step).toBe(summarise({ ...base, dimensions }).next_step)
      expect(dark.next_step).not.toMatch(/brightness/)
    }
  })

  it('some items dark: only the band\'s own sentence gives way; every existing warning keeps precedence', () => {
    const base = { garmentMode: OUTFIT, observations: observations([[], []]), evidence: evidence(), photoChecks: checks('low', 'not_low') }
    const flags: ConsistencyFlag[] = [{ dimension: 'formality', code: 'person_photo_cited' }]
    expect(summarise({ ...base, dimensions: dims('Excellent'), flags }).next_step).toBe(NEXT_STEP_SENTENCES.check_garment_photo)
    expect(summarise({ ...base, dimensions: dims('Good', { formality: 'Fair' }) }).next_step).toBe(NEXT_STEP_SENTENCES.with_care)
    expect(summarise({ ...base, dimensions: dims('Excellent'), flags: [{ dimension: 'occasion', code: 'occasion_not_selected', detail: 'wedding' }] }).next_step).toBe(NEXT_STEP_SENTENCES.check_ratings)
    const unavailable = { availability: 'unavailable', images: [] } as unknown as Observations
    expect(summarise({ ...base, dimensions: dims('Excellent'), observations: unavailable }).next_step).toBe(NEXT_STEP_SENTENCES.details_unavailable)
    // A limit the model reported on every item still gives the limited-evidence sentence.
    expect(summarise({ ...base, dimensions: dims('Excellent'), observations: observations([['blur'], ['cropped']]) }).next_step).toBe(NEXT_STEP_SENTENCES.limited_photo_evidence)
    // In each of those the dark item is still named in the considerations.
    expect(summarise({ ...base, dimensions: dims('Excellent'), flags }).things_to_consider).toContain('Item 1 has low measured brightness, which may make colour and garment details harder to assess.')
  })

  it('every item limited, one by a reported limit and one by the measurement: the measured item is named', () => {
    const summary = summarise({ dimensions: dims('Excellent'), garmentMode: OUTFIT, observations: observations([['blur'], []]), evidence: evidence(), photoChecks: checks('not_low', 'low') })
    expect(summary.next_step).toBe('The ratings are positive, but low brightness was measured for Item 2; check that item with a clearer photo before purchasing.')
  })

  it('a limit the model reported on one outfit item, with nothing measured as low, changes nothing (existing behaviour)', () => {
    const base = { dimensions: dims('Excellent'), garmentMode: OUTFIT, observations: observations([['cropped'], []]), evidence: evidence() }
    expect(summarise({ ...base, photoChecks: checks('not_low', 'not_low') })).toEqual(summarise(base))
    expect(summarise(base).next_step).toBe(NEXT_STEP_SENTENCES.highly_recommended)
  })
})

describe('precedence of the existing warnings is kept', () => {
  it('unavailable observations or evidence come before a dark photo', () => {
    const unavailable = { availability: 'unavailable', images: [] } as unknown as Observations
    const summary = summarise({ dimensions: dims('Excellent'), observations: unavailable, evidence: evidence(), photoChecks: checks('low') })
    expect(summary.next_step).toBe(NEXT_STEP_SENTENCES.details_unavailable)
    expect(summary.things_to_consider).toContain(SINGLE_LINE)
  })

  it('a dark photo comes before the personal-photo warning, a Fair key rating and low confidence, as a reported limit does', () => {
    const flags: ConsistencyFlag[] = [{ dimension: 'formality', code: 'person_photo_cited' }]
    const cited = summarise({ dimensions: dims('Excellent'), observations: observations([[]]), evidence: evidence(), flags, photoChecks: checks('low') })
    expect(cited.next_step).toBe(NEXT_STEP_SENTENCES.low_measured_brightness)
    expect(cited.things_to_consider.some((line) => line.includes('cite') && line.includes('personal photo'))).toBe(true)

    const reportedLimit = summarise({ dimensions: dims('Excellent'), observations: observations([['blur']]), evidence: evidence(), flags })
    expect(reportedLimit.next_step).toBe(NEXT_STEP_SENTENCES.limited_photo_evidence)

    const fair = summarise({ dimensions: dims('Good', { formality: 'Fair' }), observations: observations([[]]), evidence: evidence(), photoChecks: checks('low') })
    expect(fair.band).toBe('Recommended')
    expect(fair.next_step).toBe(NEXT_STEP_SENTENCES.low_measured_brightness)
  })

  it('without a dark photo those warnings choose the next step as before', () => {
    const flags: ConsistencyFlag[] = [{ dimension: 'formality', code: 'person_photo_cited' }]
    expect(summarise({ dimensions: dims('Excellent'), observations: observations([[]]), evidence: evidence(), flags, photoChecks: checks('not_low') }).next_step).toBe(NEXT_STEP_SENTENCES.check_garment_photo)
    expect(summarise({ dimensions: dims('Good', { formality: 'Fair' }), observations: observations([[]]), evidence: evidence(), photoChecks: checks('not_low') }).next_step).toBe(NEXT_STEP_SENTENCES.with_care)
  })

  it('every kind of next step is still reachable, and the new kind only through the measurement', () => {
    const signals = (photoChecks?: PhotoChecks, limits: ImageLimitation[] = []) => summarySignals({ dimensions: dims('Excellent'), overall_recommendation: 'Highly Recommended', observations: observations([limits]), evidence: evidence(), photoChecks })
    expect(nextStepKind('Highly Recommended', signals())).toBe('highly_recommended')
    expect(nextStepKind('Highly Recommended', signals(checks('low')))).toBe('low_measured_brightness')
    expect(nextStepKind('Highly Recommended', signals(undefined, ['blur']))).toBe('limited_photo_evidence')
    expect(nextStepKind('Highly Recommended', signals(checks('low'), ['blur']))).toBe('limited_photo_evidence')
    for (const band of ['Consider Alternatives', 'Not Recommended'] as OverallRecommendation[]) {
      expect(nextStepKind(band, signals(checks('low')))).not.toBe('low_measured_brightness')
    }
  })
})

describe('mock mode: the demo text is qualified with the same sentences', () => {
  const mock = (band: OverallRecommendation, next_step: string) => ({ overall_recommendation: band, next_step, things_to_consider: ['A demo consideration.'], untouched: 'kept' })

  it('every photo dark and a positive band: the measured line and the measured next step', () => {
    const result = qualifyMockSummary(mock('Highly Recommended', NEXT_STEP_SENTENCES.highly_recommended), 'single', checks('low'))
    expect(result).toEqual({ overall_recommendation: 'Highly Recommended', next_step: NEXT_STEP_SENTENCES.low_measured_brightness, things_to_consider: ['A demo consideration.', SINGLE_LINE], untouched: 'kept' })
  })

  it('a negative band keeps its sentence; one dark outfit item is named in the next step, one dark view is not', () => {
    const negative = qualifyMockSummary(mock('Not Recommended', 'Consider a more formal alternative before purchasing.'), 'single', checks('low'))
    expect(negative.next_step).toBe('Consider a more formal alternative before purchasing.')
    expect(negative.things_to_consider).toEqual(['A demo consideration.', SINGLE_LINE])
    const partial = qualifyMockSummary(mock('Highly Recommended', NEXT_STEP_SENTENCES.highly_recommended), 'outfit_items', checks('not_low', 'low'))
    expect(partial.next_step).toBe(outfitBrightnessStep([2]))
    // One dark view of several is named and does not qualify the next step.
    const view = qualifyMockSummary(mock('Highly Recommended', NEXT_STEP_SENTENCES.highly_recommended), 'same_garment_views', checks('not_low', 'low'))
    expect(view.next_step).toBe(NEXT_STEP_SENTENCES.highly_recommended)
    expect(view.things_to_consider).toEqual(['A demo consideration.', 'View 2 has low measured brightness, which may make colour and garment details harder to assess.'])
    expect(partial.things_to_consider).toEqual(['A demo consideration.', 'Item 2 has low measured brightness, which may make colour and garment details harder to assess.'])
  })

  it('nothing dark, nothing measured or no checks: the same object, unchanged', () => {
    const input = mock('Highly Recommended', NEXT_STEP_SENTENCES.highly_recommended)
    expect(qualifyMockSummary(input, 'single', checks('not_low'))).toBe(input)
    expect(qualifyMockSummary(input, 'single', checks('unavailable'))).toBe(input)
    expect(qualifyMockSummary(input, 'single', undefined)).toBe(input)
  })
})
