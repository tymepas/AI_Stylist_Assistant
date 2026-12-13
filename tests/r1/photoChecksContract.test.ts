/**
 * R1: the additive `photo_checks` field on a complete result, and proof that it cannot reach the verdict.
 *
 * - The server attaches the field only when it is exactly the known shape.
 * - The browser keeps a valid field, drops a malformed one, and accepts the result either way.
 * - A result without the field (every earlier response) is unchanged.
 * - Scoring invariance: for all 3,125 combinations of the five weighted ratings, under both preserved scoring
 *   versions, the score and band are the same whatever the photo checks say.
 */

import { describe, expect, it } from '@jest/globals'
import { PHOTO_CHECKS_VERSION, type PhotoBrightness, type PhotoChecks } from '@/lib/constants/photoChecks'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { checkAnalysisResponse } from '@/lib/services/analysisResponseValidation'
import { VERDICT_CALCULATIONS, computeVerdict } from '@/lib/services/analysisService'
import { CURRENT_SCORING_VERSION } from '@/lib/services/scoringVersion'
import type { CompleteAnalysisResult, Observations, Rating } from '@/types/schema'
import { allRated, makeDimensions } from '../helpers/fixtures'

const checks = (...brightness: PhotoBrightness[]): PhotoChecks => ({ version: PHOTO_CHECKS_VERSION, garment_images: brightness.map((value, index) => ({ image: index + 1, brightness: value })) })

const OBSERVED: Observations = {
  availability: 'available',
  images: [{ image: 1, garment: 'Blazer', category: 'outerwear', identification: 'observed', colours: { dominant: ['navy'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: ['Notched lapels'], limits: [] }],
} as Observations

const RATINGS: Rating[] = ['Excellent', 'Good', 'Fair', 'Poor', 'Unable to Evaluate']

describe('the server attaches the field as validated application metadata', () => {
  it('a valid block is attached, apart from the observations, which are untouched', () => {
    const result = buildCompleteAnalysisResult(allRated('Excellent'), undefined, { observations: OBSERVED, photoChecks: checks('low') })
    expect(result.photo_checks).toEqual(checks('low'))
    expect(result.observations).toEqual(OBSERVED)
    expect(result.observations?.images[0].limits).toEqual([])
    expect(JSON.stringify(result.observations)).not.toMatch(/brightness|measured/)
  })

  it('no block, no field: the result has exactly the keys it had', () => {
    const without = buildCompleteAnalysisResult(allRated('Good'), undefined, { observations: OBSERVED })
    expect('photo_checks' in without).toBe(false)
    const withChecks = buildCompleteAnalysisResult(allRated('Good'), undefined, { observations: OBSERVED, photoChecks: checks('not_low') })
    expect(Object.keys(withChecks).filter((key) => !(key in without))).toEqual(['photo_checks'])
    const { photo_checks: _added, ...rest } = withChecks
    expect(rest).toEqual(without)
  })

  it.each([
    ['an unknown version', { version: 'photo-checks/9', garment_images: [{ image: 1, brightness: 'low' }] }],
    ['an unknown value', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'very dark' }] }],
    ['a raw number', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'low', p99: 100 }] }],
    ['a string', 'low'],
  ])('%s is left out, and the result is the one without the field', (_label, photoChecks) => {
    const result = buildCompleteAnalysisResult(allRated('Excellent'), undefined, { observations: OBSERVED, photoChecks })
    expect(result).toEqual(buildCompleteAnalysisResult(allRated('Excellent'), undefined, { observations: OBSERVED }))
  })

  it('a block that does not fit the result is left out: the photo count of the garment mode and of the observations', () => {
    const two = { ...OBSERVED, images: [OBSERVED.images[0], { ...OBSERVED.images[0], image: 2 }] } as Observations
    const plain = (extras: Record<string, unknown>) => buildCompleteAnalysisResult(allRated('Excellent'), undefined, extras)
    // One garment, two entries.
    expect(plain({ observations: OBSERVED, photoChecks: checks('low', 'low') })).toEqual(plain({ observations: OBSERVED }))
    // An outfit of two, with one entry or with three.
    const outfit = { garmentMode: 'outfit_items' as const, observations: two }
    expect(plain({ ...outfit, photoChecks: checks('low') })).toEqual(plain(outfit))
    expect(plain({ ...outfit, photoChecks: checks('low', 'low', 'low') })).toEqual(plain(outfit))
    // The right count is attached, and names the item in the next step.
    const fitted = plain({ ...outfit, photoChecks: checks('not_low', 'low') })
    expect(fitted.photo_checks).toEqual(checks('not_low', 'low'))
    expect(fitted.next_step).toBe('The ratings are positive, but low brightness was measured for Item 2; check that item with a clearer photo before purchasing.')
    // A dropped block changes no text: nothing is qualified on metadata that does not fit.
    expect(plain({ ...outfit, photoChecks: checks('low', 'low', 'low') }).next_step).not.toMatch(/brightness/)
  })

  it('changes only the summary text and the one field: ratings, confidence, flags, score and band are the same', () => {
    const plain = buildCompleteAnalysisResult(allRated('Excellent'), undefined, { observations: OBSERVED })
    const dark = buildCompleteAnalysisResult(allRated('Excellent'), undefined, { observations: OBSERVED, photoChecks: checks('low') })
    const differing = (Object.keys(dark) as Array<keyof CompleteAnalysisResult>).filter((key) => JSON.stringify(dark[key]) !== JSON.stringify(plain[key]))
    expect(differing.sort()).toEqual(['next_step', 'photo_checks', 'things_to_consider'])
    expect(dark.dimensions).toEqual(plain.dimensions)
    expect(dark.consistency).toEqual(plain.consistency)
    expect([dark.verdict_score, dark.overall_recommendation]).toEqual([plain.verdict_score, plain.overall_recommendation])
  })
})

describe('the browser: a valid field is kept, a malformed one is dropped, the result is accepted either way', () => {
  const body = (photo_checks?: unknown) => ({ ...buildCompleteAnalysisResult(allRated('Excellent'), undefined, { observations: OBSERVED, photoChecks: checks('low') }), ...(photo_checks === undefined ? {} : { photo_checks }) })

  it('keeps a valid field', () => {
    const checked = checkAnalysisResponse(JSON.parse(JSON.stringify(body())), 'current')
    expect(checked.ok).toBe(true)
    if (checked.ok) expect((checked.result as CompleteAnalysisResult).photo_checks).toEqual(checks('low'))
  })

  it.each([
    ['null', null],
    ['a string', 'low'],
    ['an unknown version', { version: 'photo-checks/2', garment_images: [{ image: 1, brightness: 'low' }] }],
    ['an unknown value', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'dim' }] }],
    ['an extra key', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'low' }], reliability: 'High' }],
    ['an empty list', { version: PHOTO_CHECKS_VERSION, garment_images: [] }],
  ])('drops %s and still accepts the result, with its verdict and text as sent', (_label, malformed) => {
    const sent = JSON.parse(JSON.stringify(body(malformed)))
    const checked = checkAnalysisResponse(sent, 'current')
    expect(checked.ok).toBe(true)
    if (!checked.ok) return
    const result = checked.result as CompleteAnalysisResult
    expect('photo_checks' in result).toBe(false)
    expect(result.next_step).toBe(sent.next_step)
    expect(result.things_to_consider).toEqual(sent.things_to_consider)
    expect([result.verdict_score, result.overall_recommendation]).toEqual([sent.verdict_score, sent.overall_recommendation])
  })

  it('drops a field that does not fit the result it arrived with (mode and photo count), and keeps the result', () => {
    const two = { ...OBSERVED, images: [OBSERVED.images[0], { ...OBSERVED.images[0], image: 2 }] } as Observations
    const single = JSON.parse(JSON.stringify(buildCompleteAnalysisResult(allRated('Good'), undefined, { observations: OBSERVED })))
    const outfit = JSON.parse(JSON.stringify(buildCompleteAnalysisResult(allRated('Good'), undefined, { garmentMode: 'outfit_items', observations: two })))
    const kept = (body: unknown) => { const checked = checkAnalysisResponse(body, 'current'); expect(checked.ok).toBe(true); return checked.ok ? (checked.result as CompleteAnalysisResult).photo_checks : 'refused' }
    expect(kept({ ...single, photo_checks: checks('low') })).toEqual(checks('low'))
    expect(kept({ ...single, photo_checks: checks('low', 'low') })).toBeUndefined()
    expect(kept({ ...outfit, photo_checks: checks('low', 'not_low') })).toEqual(checks('low', 'not_low'))
    expect(kept({ ...outfit, photo_checks: checks('low') })).toBeUndefined()
    expect(kept({ ...outfit, photo_checks: checks('low', 'low', 'low') })).toBeUndefined()
    // A body that claims an outfit but carries one entry, with no usable observations: the mode alone refuses it.
    expect(kept({ ...outfit, observations: 'broken', photo_checks: checks('low') })).toBeUndefined()
    expect(kept({ ...outfit, observations: 'broken', photo_checks: checks('low', 'low', 'low') })).toEqual(checks('low', 'low', 'low'))
  })

  it('a response from before R1 (no field) validates to the same result as it always did', () => {
    const earlier = JSON.parse(JSON.stringify(buildCompleteAnalysisResult(allRated('Good'), undefined, { observations: OBSERVED })))
    const checked = checkAnalysisResponse(earlier, 'current')
    expect(checked.ok).toBe(true)
    if (checked.ok) expect('photo_checks' in checked.result).toBe(false)
  })

  it('the field cannot rescue or break verdict integrity: a wrong score is refused with or without it', () => {
    const tampered = { ...JSON.parse(JSON.stringify(body())), verdict_score: 1.2 }
    expect(checkAnalysisResponse(tampered, 'current')).toEqual({ ok: false, problem: 'verdict_mismatch' })
    const { photo_checks: _removed, ...withoutField } = tampered
    expect(checkAnalysisResponse(withoutField, 'current')).toEqual({ ok: false, problem: 'verdict_mismatch' })
  })
})

describe('scoring invariance: the signal cannot influence computeVerdict', () => {
  const combinations: Array<[Rating, Rating, Rating, Rating, Rating]> = []
  for (const occasion of RATINGS) for (const formality of RATINGS) for (const style_preference_match of RATINGS) for (const color of RATINGS) for (const seasonality of RATINGS) combinations.push([occasion, formality, style_preference_match, color, seasonality])
  const dimensionsOf = ([occasion, formality, style_preference_match, color, seasonality]: [Rating, Rating, Rating, Rating, Rating]) => makeDimensions({ occasion, formality, style_preference_match, color, seasonality })
  const SIGNALS: Array<PhotoChecks | undefined> = [undefined, checks('low'), checks('not_low'), checks('unavailable')]

  it('covers all 3,125 combinations of the five weighted ratings', () => {
    expect(combinations).toHaveLength(3125)
    expect(new Set(combinations.map((entry) => entry.join('|'))).size).toBe(3125)
  })

  it('both preserved scoring versions are the ones the application knows', () => {
    expect(Object.keys(VERDICT_CALCULATIONS).sort()).toEqual(['verdict-score/2', 'verdict-score/3'])
    expect(CURRENT_SCORING_VERSION).toBe('verdict-score/3')
  })

  it.each(Object.keys(VERDICT_CALCULATIONS) as Array<keyof typeof VERDICT_CALCULATIONS>)('%s: the same score and band for every combination, whatever the photo checks say', (version) => {
    const calculate = VERDICT_CALCULATIONS[version]
    let compared = 0
    for (const combination of combinations) {
      const expected = calculate(dimensionsOf(combination))
      for (const photoChecks of SIGNALS) {
        // The calculation takes the six ratings and nothing else: a result built with the signal carries the same ratings.
        const result = buildCompleteAnalysisResult(dimensionsOf(combination), undefined, { observations: OBSERVED, photoChecks })
        const fromResult = calculate(result.dimensions)
        if (fromResult.verdict_score !== expected.verdict_score || fromResult.overall_recommendation !== expected.overall_recommendation) throw new Error(`${version}: ${combination.join(', ')} differs with ${JSON.stringify(photoChecks)}`)
        compared += 1
      }
    }
    expect(compared).toBe(3125 * 4)
  })

  it('the current calculation: the result built with any signal carries exactly the verdict computeVerdict gives the ratings', () => {
    let compared = 0
    for (const combination of combinations) {
      const expected = computeVerdict(dimensionsOf(combination))
      for (const photoChecks of SIGNALS) {
        const result = buildCompleteAnalysisResult(dimensionsOf(combination), undefined, { observations: OBSERVED, photoChecks })
        if (result.verdict_score !== expected.verdict_score || result.overall_recommendation !== expected.overall_recommendation) throw new Error(`${combination.join(', ')} differs with ${JSON.stringify(photoChecks)}`)
        compared += 1
      }
    }
    expect(compared).toBe(12500)
  })

  it('computeVerdict ignores a photo_checks property placed on its input', () => {
    const dimensions = makeDimensions({ occasion: 'Excellent', formality: 'Good', style_preference_match: 'Fair', color: 'Good', seasonality: 'Poor' })
    const polluted = { ...dimensions, photo_checks: checks('low') } as unknown as typeof dimensions
    for (const calculate of Object.values(VERDICT_CALCULATIONS)) expect(calculate(polluted)).toEqual(calculate(dimensions))
  })
})
