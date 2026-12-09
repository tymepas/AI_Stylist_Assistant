/**
 * Verdict caps: `verdict-score/3` (Stage 3B-1, policy P7).
 *
 * `computeVerdict` takes the unchanged `verdict-score/2` weighted score and then applies the
 * lowest applicable cap, as min(score, cap):
 * - occasion fit or formality Poor: at most 3.4 (Consider Alternatives);
 * - occasion fit and formality both Poor: at most 2.4 (Not Recommended);
 * - occasion fit Unable to Evaluate: at most 3.4. Formality Unable to Evaluate is not capped.
 *
 * Proved here on every input against an independent reference (BigInt rationals, written apart
 * from the production code), with the figures approved in the Stage 3A design simulation:
 * 146 / 988 / 1,776 / 215 over the 3,125 weighted combinations, 623 lower than `verdict-score/2`
 * and none higher. Every comparison is in integer tenths.
 */

import { describe, expect, it } from '@jest/globals'
import { computeVerdict, computeVerdictV2, verdictCap, VERDICT_CALCULATIONS } from '@/lib/services/analysisService'
import { CURRENT_SCORING_VERSION, HISTORICAL_SCORING_VERSIONS } from '@/lib/services/scoringVersion'
import type { Dimensions } from '@/types/schema'

const RATINGS = ['Excellent', 'Good', 'Fair', 'Poor', 'Unable to Evaluate'] as const
type Rating = (typeof RATINGS)[number]
/** Ascending order of the four ratings that are ratings. Unable to Evaluate is missing evidence, not a step on this scale. */
const ORDINAL = ['Poor', 'Fair', 'Good', 'Excellent'] as const
const WEIGHTED = ['occasion', 'formality', 'style_preference_match', 'color', 'seasonality'] as const
const ALL = ['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'] as const
const BANDS = ['Not Recommended', 'Consider Alternatives', 'Recommended', 'Highly Recommended'] as const
type Band = (typeof BANDS)[number]
const CODE: Record<string, Rating> = { E: 'Excellent', G: 'Good', F: 'Fair', P: 'Poor', U: 'Unable to Evaluate' }

type Ratings = Record<(typeof WEIGHTED)[number], Rating>
interface Result { band: Band; tenths: number }

const dimensionsOf = (ratings: Ratings, style: Rating = 'Good'): Dimensions =>
  Object.fromEntries(ALL.map((key) => [key, { rating: key === 'style' ? style : ratings[key], reason: 'Synthetic reason.', confidence: 'High' }])) as unknown as Dimensions

function toResult(verdict: { overall_recommendation: string; verdict_score: number }): Result {
  const tenths = Math.round(verdict.verdict_score * 10)
  expect(Math.abs(verdict.verdict_score * 10 - tenths)).toBeLessThan(1e-9)
  return { band: verdict.overall_recommendation as Band, tenths }
}

const v3 = (ratings: Ratings, style?: Rating) => toResult(computeVerdict(dimensionsOf(ratings, style)))
const v2 = (ratings: Ratings, style?: Rating) => toResult(computeVerdictV2(dimensionsOf(ratings, style)))

// ---------------------------------------------------------------------------
// Independent reference for verdict-score/3, written from the approved policy text.
// ---------------------------------------------------------------------------

const SCORE: Record<string, bigint> = { Excellent: 5n, Good: 4n, Fair: 3n, Poor: 2n }
const WEIGHT: Record<(typeof WEIGHTED)[number], bigint> = { occasion: 30n, formality: 25n, style_preference_match: 20n, color: 15n, seasonality: 10n }
const bandOfTenths = (tenths: number): Band => (tenths >= 45 ? 'Highly Recommended' : tenths >= 35 ? 'Recommended' : tenths >= 25 ? 'Consider Alternatives' : 'Not Recommended')

function reference(ratings: Ratings): Result {
  let sum = 0n
  let weight = 0n
  for (const key of WEIGHTED) {
    if (ratings[key] === 'Unable to Evaluate') continue
    sum += SCORE[ratings[key]] * WEIGHT[key]
    weight += WEIGHT[key]
  }
  if (weight === 0n) return { band: 'Consider Alternatives', tenths: 0 }
  const quotient = (10n * sum) / weight
  const remainder = (10n * sum) % weight
  let tenths = Number(2n * remainder >= weight ? quotient + 1n : quotient)
  const limits: number[] = []
  if (ratings.occasion === 'Poor' || ratings.formality === 'Poor') limits.push(34)
  if (ratings.occasion === 'Poor' && ratings.formality === 'Poor') limits.push(24)
  if (ratings.occasion === 'Unable to Evaluate') limits.push(34)
  if (limits.length > 0) tenths = Math.min(tenths, ...limits)
  return { band: bandOfTenths(tenths), tenths }
}

function weightedCombinations(): Ratings[] {
  const out: Ratings[] = []
  const walk = (index: number, current: Rating[]) => {
    if (index === WEIGHTED.length) { out.push(Object.fromEntries(WEIGHTED.map((key, i) => [key, current[i]])) as Ratings); return }
    for (const rating of RATINGS) walk(index + 1, [...current, rating])
  }
  walk(0, [])
  return out
}

const codeOf = (ratings: Ratings) => WEIGHTED.map((key) => Object.keys(CODE).find((letter) => CODE[letter] === ratings[key])).join('')
const ratingsOf = (code: string) => Object.fromEntries(WEIGHTED.map((key, i) => [key, CODE[code[i]]])) as Ratings
const rank = (band: Band) => BANDS.indexOf(band)
const isPoor = (rating: Rating) => rating === 'Poor'

describe('verdict-score/3 on every input', () => {
  const combinations = weightedCombinations()

  it('equals the independent reference for all 3,125 weighted combinations', () => {
    expect(combinations).toHaveLength(3_125)
    for (const ratings of combinations) expect({ code: codeOf(ratings), ...v3(ratings) }).toEqual({ code: codeOf(ratings), ...reference(ratings) })
  })

  it('gives the approved band distribution: 146, 988, 1,776 and 215', () => {
    const counts = Object.fromEntries(BANDS.map((band) => [band, 0])) as Record<Band, number>
    for (const ratings of combinations) counts[v3(ratings).band] += 1
    expect(counts).toEqual({ 'Highly Recommended': 146, Recommended: 988, 'Consider Alternatives': 1_776, 'Not Recommended': 215 })
  })

  it('moves exactly 623 combinations below verdict-score/2 and none above it', () => {
    let lower = 0
    let higher = 0
    let lowerBand = 0
    for (const ratings of combinations) {
      const before = v2(ratings)
      const after = v3(ratings)
      if (after.tenths > before.tenths || rank(after.band) > rank(before.band)) higher += 1
      if (rank(after.band) < rank(before.band)) lowerBand += 1
      if (after.tenths < before.tenths) lower += 1
    }
    expect({ higher, lowerBand, lower }).toEqual({ higher: 0, lowerBand: 623, lower: 623 })
  })

  it('is the verdict-score/2 score capped: min(v2 score, lowest applicable cap), the band taken from the result', () => {
    for (const ratings of combinations) {
      const before = v2(ratings)
      const after = v3(ratings)
      const rated = WEIGHTED.some((key) => ratings[key] !== 'Unable to Evaluate')
      const limits = [
        ...(isPoor(ratings.occasion) || isPoor(ratings.formality) ? [34] : []),
        ...(isPoor(ratings.occasion) && isPoor(ratings.formality) ? [24] : []),
        ...(ratings.occasion === 'Unable to Evaluate' ? [34] : []),
      ]
      const expected = !rated || limits.length === 0 ? before.tenths : Math.min(before.tenths, ...limits)
      expect({ code: codeOf(ratings), tenths: after.tenths, band: after.band }).toEqual({ code: codeOf(ratings), tenths: expected, band: rated ? bandOfTenths(expected) : 'Consider Alternatives' })
    }
  })

  it('rejects all 125 combinations with occasion and formality both Poor', () => {
    const both = combinations.filter((ratings) => isPoor(ratings.occasion) && isPoor(ratings.formality))
    expect(both).toHaveLength(125)
    expect(both.filter((ratings) => v3(ratings).band !== 'Not Recommended').map(codeOf)).toEqual([])
    expect(Math.max(...both.map((ratings) => v3(ratings).tenths))).toBe(24)
  })

  it('never recommends a combination with a Poor occasion or formality rating', () => {
    const recommended = combinations.filter((ratings) => (isPoor(ratings.occasion) || isPoor(ratings.formality)) && rank(v3(ratings).band) >= rank('Recommended'))
    expect(recommended.map(codeOf)).toEqual([])
  })

  it('does not reject on a single Poor occasion or formality rating alone (decision D1)', () => {
    // Occasion Poor, everything else Excellent: capped at Consider Alternatives, not forced to Not Recommended.
    expect(v3(ratingsOf('PEEEE'))).toEqual({ band: 'Consider Alternatives', tenths: 34 })
    expect(v3(ratingsOf('EPEEE'))).toEqual({ band: 'Consider Alternatives', tenths: 34 })
    expect(v2(ratingsOf('PEEEE'))).toEqual({ band: 'Recommended', tenths: 41 })
  })

  it('is monotonic on the ordinal ratings: one rated dimension one step better never lowers the score or the band', () => {
    let checked = 0
    for (const ratings of combinations) {
      const here = v3(ratings)
      for (const key of WEIGHTED) {
        const step = ORDINAL.indexOf(ratings[key] as (typeof ORDINAL)[number])
        if (step < 0 || step === ORDINAL.length - 1) continue
        const better = v3({ ...ratings, [key]: ORDINAL[step + 1] })
        expect({ code: codeOf(ratings), key, lower: better.tenths < here.tenths || rank(better.band) < rank(here.band) }).toEqual({ code: codeOf(ratings), key, lower: false })
        checked += 1
      }
    }
    // 5 dimensions × 3 upward steps × 5^4 combinations of the others.
    expect(checked).toBe(9_375)
  })

  it('never lets style consistency change the result (all 15,625 six-dimensional combinations)', () => {
    for (const ratings of combinations) {
      const expected = v3(ratings, 'Good')
      for (const style of RATINGS) expect(v3(ratings, style)).toEqual(expected)
    }
  })
})

describe('Unable to Evaluate is missing evidence, not a rating', () => {
  it('caps the score at 3.4 when occasion fit could not be evaluated', () => {
    expect(v2(ratingsOf('UEEEE'))).toEqual({ band: 'Highly Recommended', tenths: 50 })
    expect(v3(ratingsOf('UEEEE'))).toEqual({ band: 'Consider Alternatives', tenths: 34 })
    expect(verdictCap(dimensionsOf(ratingsOf('UEEEE')))).toEqual({ limit: 3.4, reasons: ['occasion_unable_to_evaluate'], uncapped_score: 5 })
  })

  it('does not cap when only formality could not be evaluated: the asymmetry is deliberate', () => {
    // The occasion rating still judges the setting; a missing formality rating only renormalises the weights.
    expect(v3(ratingsOf('EUEEE'))).toEqual({ band: 'Highly Recommended', tenths: 50 })
    expect(v3(ratingsOf('EUEEE'))).toEqual(v2(ratingsOf('EUEEE')))
    expect(verdictCap(dimensionsOf(ratingsOf('EUEEE')))).toBeNull()
    for (const ratings of weightedCombinations().filter((r) => r.formality === 'Unable to Evaluate' && r.occasion !== 'Poor' && r.occasion !== 'Unable to Evaluate')) {
      expect({ code: codeOf(ratings), ...v3(ratings) }).toEqual({ code: codeOf(ratings), ...v2(ratings) })
    }
  })

  it('is never read as Poor: a missing core rating never triggers the both-Poor rejection', () => {
    // Occasion Unable to Evaluate with formality Poor, and the reverse: 3.4 at most, never the 2.4 of two Poor ratings.
    expect(v3(ratingsOf('UPEEE'))).toEqual({ band: 'Consider Alternatives', tenths: 34 })
    expect(v3(ratingsOf('PUEEE'))).toEqual({ band: 'Consider Alternatives', tenths: 34 })
    for (const ratings of weightedCombinations().filter((r) => r.occasion === 'Unable to Evaluate' || r.formality === 'Unable to Evaluate')) {
      const cap = verdictCap(dimensionsOf(ratings))
      expect(cap?.reasons ?? []).not.toContain('occasion_and_formality_poor')
      expect(cap === null || cap.limit === 3.4).toBe(true)
    }
  })

  it('names both reasons when two rules set the same limit', () => {
    expect(verdictCap(dimensionsOf(ratingsOf('UPEEE')))).toEqual({ limit: 3.4, reasons: ['formality_poor', 'occasion_unable_to_evaluate'], uncapped_score: 3.9 })
  })

  it('keeps the all-unrated result: Consider Alternatives with a score of 0, and no cap', () => {
    const unrated = ratingsOf('UUUUU')
    expect(computeVerdict(dimensionsOf(unrated))).toEqual({ overall_recommendation: 'Consider Alternatives', verdict_score: 0 })
    expect(computeVerdictV2(dimensionsOf(unrated))).toEqual({ overall_recommendation: 'Consider Alternatives', verdict_score: 0 })
    expect(verdictCap(dimensionsOf(unrated))).toBeNull()
  })

  it('still renormalises when occasion is the only missing rating, then caps', () => {
    // Formality Good, the rest Fair, occasion missing: (4×25 + 3×45) / 70 = 3.357…, shown 3.4; the cap does not lower it further.
    expect(v3(ratingsOf('UGFFF'))).toEqual({ band: 'Consider Alternatives', tenths: 34 })
    expect(verdictCap(dimensionsOf(ratingsOf('UGFFF')))).toBeNull()
  })
})

describe('the cap explanation', () => {
  it('is null when no cap lowered the score', () => {
    expect(verdictCap(dimensionsOf(ratingsOf('GGGGG')))).toBeNull()
    // Both Poor, already below 2.4 by the weighted score (2.25, shown 2.3): no cap is needed.
    expect(verdictCap(dimensionsOf(ratingsOf('PPPFF')))).toBeNull()
  })

  it('states the limit, the reason and the score before the cap', () => {
    expect(verdictCap(dimensionsOf(ratingsOf('PPFGG')))).toEqual({ limit: 2.4, reasons: ['occasion_and_formality_poor'], uncapped_score: 2.7 })
    expect(verdictCap(dimensionsOf(ratingsOf('PEEEE')))).toEqual({ limit: 3.4, reasons: ['occasion_poor'], uncapped_score: 4.1 })
    expect(verdictCap(dimensionsOf(ratingsOf('EPEEE')))).toEqual({ limit: 3.4, reasons: ['formality_poor'], uncapped_score: 4.3 })
  })

  it('agrees with computeVerdict on every combination: a cap is reported exactly when the score was lowered', () => {
    for (const ratings of weightedCombinations()) {
      const cap = verdictCap(dimensionsOf(ratings))
      const before = v2(ratings)
      const after = v3(ratings)
      expect({ code: codeOf(ratings), capped: cap !== null }).toEqual({ code: codeOf(ratings), capped: after.tenths < before.tenths })
      if (cap) expect({ limit: Math.round(cap.limit * 10), uncapped: Math.round(cap.uncapped_score * 10) }).toEqual({ limit: after.tenths, uncapped: before.tenths })
    }
  })
})

describe('clearly unsuitable garments: occasion fit and formality both Poor', () => {
  // Rating codes in the order occasion, formality, style preference, colour, seasonality. Representative of
  // sportswear or beachwear rated for a formal occasion, whose other ratings kept them at Consider Alternatives.
  it.each([
    ['PPFGF', 26],
    ['PPFGG', 27],
    ['PPFFF', 25],
    ['PPFFG', 26],
    ['PPGGG', 29],
  ])('%s: Consider Alternatives %i tenths under v2, Not Recommended 2.4 under v3', (code, v2Tenths) => {
    expect(v2(ratingsOf(code))).toEqual({ band: 'Consider Alternatives', tenths: v2Tenths })
    expect(v3(ratingsOf(code))).toEqual({ band: 'Not Recommended', tenths: 24 })
  })
})

describe('scoring versions that can be reproduced', () => {
  it('maps the current version to computeVerdict and the historical one to the frozen computeVerdictV2', () => {
    expect(Object.keys(VERDICT_CALCULATIONS).sort()).toEqual([...HISTORICAL_SCORING_VERSIONS, CURRENT_SCORING_VERSION].sort())
    expect(CURRENT_SCORING_VERSION).toBe('verdict-score/3')
    expect(VERDICT_CALCULATIONS['verdict-score/3']).toBe(computeVerdict)
    expect(VERDICT_CALCULATIONS['verdict-score/2']).toBe(computeVerdictV2)
  })

  it('returns only the band and the score: no cap or other field reaches a response body', () => {
    expect(Object.keys(computeVerdict(dimensionsOf(ratingsOf('PPFGG')))).sort()).toEqual(['overall_recommendation', 'verdict_score'])
    expect(Object.keys(computeVerdictV2(dimensionsOf(ratingsOf('PPFGG')))).sort()).toEqual(['overall_recommendation', 'verdict_score'])
  })
})
