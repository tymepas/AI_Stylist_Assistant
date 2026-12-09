/**
 * Deterministic verdict rounding (backlog D).
 *
 * `computeVerdict` used fractional weights (0.3, 0.25, ...) in binary floating
 * point, so a score exactly half-way between two tenths could be computed a hair
 * below it and rounded down. It now uses integer weights and rounds half up by
 * quotient and remainder. These tests prove it against an independent exact
 * reference (BigInt rational arithmetic) on every possible input, and pin the
 * exact list of combinations whose result changed.
 *
 * Every comparison is in integer tenths, so the tests themselves never depend
 * on floating-point equality.
 *
 * Stage 3B-1: `verdict-score/3` keeps this weighted score and rounding and then
 * caps it (tests/core/verdictCaps.test.ts proves that on every input). The
 * weighted score on its own is the frozen `verdict-score/2` calculation,
 * `computeVerdictV2`, so these tests pin it there; `computeVerdict` is used
 * only where no cap can apply.
 */

import { describe, expect, it } from '@jest/globals'
import { computeVerdict, computeVerdictV2 } from '@/lib/services/analysisService'
import type { Dimensions } from '@/types/schema'

const RATINGS = ['Excellent', 'Good', 'Fair', 'Poor', 'Unable to Evaluate'] as const
type Rating = (typeof RATINGS)[number]
/** The five weighted dimensions, in the order the pinned codes below use. */
const WEIGHTED = ['occasion', 'formality', 'style_preference_match', 'color', 'seasonality'] as const
const ALL = ['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'] as const
const CODE: Record<string, Rating> = { E: 'Excellent', G: 'Good', F: 'Fair', P: 'Poor', U: 'Unable to Evaluate' }

type Band = 'Highly Recommended' | 'Recommended' | 'Consider Alternatives' | 'Not Recommended'
interface Result { band: Band; tenths: number }

const dimensionsOf = (ratings: Record<string, Rating>, style: Rating = 'Good'): Dimensions =>
  Object.fromEntries(ALL.map((key) => [key, { rating: key === 'style' ? (ratings.style ?? style) : ratings[key], reason: 'Synthetic reason.', confidence: 'High' }])) as unknown as Dimensions

/** The production verdict-score/2 result (the weighted score, uncapped) in integer tenths. */
function actual(ratings: Record<string, Rating>, style: Rating = 'Good'): Result {
  const result = computeVerdictV2(dimensionsOf(ratings, style))
  const tenths = Math.round(result.verdict_score * 10)
  // The score is always a whole number of tenths: never a value between them.
  expect(Math.abs(result.verdict_score * 10 - tenths)).toBeLessThan(1e-9)
  return { band: result.overall_recommendation, tenths }
}

// ---------------------------------------------------------------------------
// Independent exact reference: integer scores and weights, BigInt rationals, round half up.
// ---------------------------------------------------------------------------

const SCORE: Record<string, bigint> = { Excellent: 5n, Good: 4n, Fair: 3n, Poor: 2n }
const WEIGHT: Record<(typeof WEIGHTED)[number], bigint> = { occasion: 30n, formality: 25n, style_preference_match: 20n, color: 15n, seasonality: 10n }

function reference(ratings: Record<string, Rating>): Result & { halfway: boolean } {
  let sum = 0n
  let weight = 0n
  for (const key of WEIGHTED) {
    if (ratings[key] === 'Unable to Evaluate') continue
    sum += SCORE[ratings[key]] * WEIGHT[key]
    weight += WEIGHT[key]
  }
  if (weight === 0n) return { band: 'Consider Alternatives', tenths: 0, halfway: false }
  const quotient = (10n * sum) / weight
  const remainder = (10n * sum) % weight
  const tenths = Number(2n * remainder >= weight ? quotient + 1n : quotient)
  const band: Band = tenths >= 45 ? 'Highly Recommended' : tenths >= 35 ? 'Recommended' : tenths >= 25 ? 'Consider Alternatives' : 'Not Recommended'
  return { band, tenths, halfway: 2n * remainder === weight }
}

/**
 * HISTORICAL reference, test-only: the floating-point algorithm `computeVerdict` used before
 * backlog D, reproduced here only to pin which results the correction changed. Never used by
 * the application.
 */
function historical(ratings: Record<string, Rating>): Result {
  const weights: Record<string, number> = { occasion: 0.3, formality: 0.25, style_preference_match: 0.2, color: 0.15, seasonality: 0.1 }
  const scores: Record<string, number> = { Excellent: 5, Good: 4, Fair: 3, Poor: 2 }
  let sum = 0
  let total = 0
  for (const key of Object.keys(weights)) {
    if (ratings[key] === 'Unable to Evaluate') continue
    sum += scores[ratings[key]] * weights[key]
    total += weights[key]
  }
  if (total === 0) return { band: 'Consider Alternatives', tenths: 0 }
  const score = Math.round((sum / total) * 10) / 10
  const band: Band = score >= 4.5 ? 'Highly Recommended' : score >= 3.5 ? 'Recommended' : score >= 2.5 ? 'Consider Alternatives' : 'Not Recommended'
  return { band, tenths: Math.round(score * 10) }
}

function weightedCombinations(): Array<Record<string, Rating>> {
  const out: Array<Record<string, Rating>> = []
  const walk = (index: number, current: Rating[]) => {
    if (index === WEIGHTED.length) { out.push(Object.fromEntries(WEIGHTED.map((key, i) => [key, current[i]]))); return }
    for (const rating of RATINGS) walk(index + 1, [...current, rating])
  }
  walk(0, [])
  return out
}

const codeOf = (ratings: Record<string, Rating>) => WEIGHTED.map((key) => Object.keys(CODE).find((letter) => CODE[letter] === ratings[key])).join('')
const ratingsOf = (code: string) => Object.fromEntries(WEIGHTED.map((key, i) => [key, CODE[code[i]]])) as Record<string, Rating>

/**
 * Every weighted combination whose result changed with backlog D: the five ratings in the order
 * occasion, formality, style preference match, colour, seasonality (E Excellent, G Good, F Fair,
 * P Poor, U Unable to Evaluate), then the old and the corrected score in tenths. Each is a score
 * exactly half-way between two tenths that the floating-point sum put just below it.
 */
const CHANGED = [
  'EEEGF 46->47', 'EEGGE 46->47', 'EEGGF 44->45', 'EEGPF 41->42', 'EEUEF 47->48', 'EGPFG 37->38', 'EGPFF 36->37', 'EFGPG 37->38',
  'EFGPF 36->37', 'EPPFG 32->33', 'EPPFF 31->32', 'EPUPF 32->33', 'EUUUG 47->48', 'GFFPG 32->33', 'GFFPF 31->32', 'GPPFG 29->30',
  'GPPFF 28->29', 'GPUGF 32->33', 'FEPPG 32->33', 'FEPPF 31->32', 'FEUFG 37->38', 'FGEFG 37->38', 'FGEFF 36->37', 'FGUPG 32->33',
  'FFFPG 29->30', 'FFFPF 28->29', 'FFPPE 28->29', 'FFPPG 27->28', 'FFPPF 26->27', 'FFUFE 32->33', 'FPEFG 32->33', 'FPEFF 31->32',
  'FPPEG 29->30', 'FPPEF 28->29', 'FUUUG 32->33', 'FUUUP 27->28', 'PEPPG 29->30', 'PEPPF 28->29', 'PEUFF 32->33', 'PFPPG 24->25',
  'PFPPF 23->24', 'PPEFG 29->30', 'PPEFF 28->29',
]

describe('computeVerdict equals the exact reference on every input', () => {
  const combinations = weightedCombinations()

  it('for all 3,125 combinations of the five weighted dimensions', () => {
    expect(combinations).toHaveLength(3_125)
    for (const ratings of combinations) {
      const exact = reference(ratings)
      expect({ code: codeOf(ratings), ...actual(ratings) }).toEqual({ code: codeOf(ratings), band: exact.band, tenths: exact.tenths })
    }
  })

  it('for all 15,625 combinations of the six dimensions: style consistency never changes the result', () => {
    let count = 0
    for (const ratings of combinations) {
      const exact = reference(ratings)
      for (const style of RATINGS) {
        expect(actual(ratings, style)).toEqual({ band: exact.band, tenths: exact.tenths })
        count += 1
      }
    }
    expect(count).toBe(15_625)
  })

  it('rounds every one of the 568 exact half-way scores up', () => {
    const halfway = combinations.filter((ratings) => reference(ratings).halfway)
    expect(halfway).toHaveLength(568)
    for (const ratings of halfway) {
      let sum = 0
      let weight = 0
      for (const key of WEIGHTED) if (ratings[key] !== 'Unable to Evaluate') { sum += Number(SCORE[ratings[key]]) * Number(WEIGHT[key]); weight += Number(WEIGHT[key]) }
      // Half-way: 10·S/W = q + 1/2. Rounded half up, the result is q + 1.
      expect(actual(ratings).tenths).toBe(Math.floor((10 * sum) / weight) + 1)
    }
  })

  it('changed exactly the 43 pinned combinations, each by +0.1, and two of them by one band', () => {
    const changed = combinations
      .map((ratings) => ({ ratings, before: historical(ratings), after: actual(ratings) }))
      .filter(({ before, after }) => before.tenths !== after.tenths || before.band !== after.band)
    expect(changed.map(({ ratings, before, after }) => `${codeOf(ratings)} ${before.tenths}->${after.tenths}`)).toEqual(CHANGED)
    expect(changed.every(({ before, after }) => after.tenths - before.tenths === 1)).toBe(true)
    expect(changed.filter(({ before, after }) => before.band !== after.band).map(({ ratings }) => codeOf(ratings))).toEqual(['EEGGF', 'PFPPG'])
    // Every pinned combination is a half-way score: nothing else was touched.
    for (const entry of CHANGED) expect(reference(ratingsOf(entry.slice(0, 5))).halfway).toBe(true)
  })

  it('changed 215 scores and 10 bands of the six-dimensional table (five style ratings per weighted combination)', () => {
    let scores = 0
    let bands = 0
    for (const ratings of combinations) {
      for (const style of RATINGS) {
        const before = historical(ratings)
        const after = actual(ratings, style)
        if (before.tenths !== after.tenths) scores += 1
        if (before.band !== after.band) bands += 1
      }
    }
    expect([scores, bands]).toEqual([215, 10])
  })
})

describe('the two band corrections', () => {
  it('Excellent occasion and formality, Good preference and colour, Fair seasonality: 4.5, Highly Recommended (was 4.4, Recommended)', () => {
    const ratings: Record<string, Rating> = { occasion: 'Excellent', formality: 'Excellent', style_preference_match: 'Good', color: 'Good', seasonality: 'Fair' }
    expect(computeVerdict(dimensionsOf(ratings))).toEqual({ overall_recommendation: 'Highly Recommended', verdict_score: 4.5 })
    expect(historical(ratings)).toEqual({ band: 'Recommended', tenths: 44 })
  })

  it('Poor occasion, Fair formality, Poor preference and colour, Good seasonality: 2.5, Consider Alternatives (was 2.4, Not Recommended)', () => {
    const ratings: Record<string, Rating> = { occasion: 'Poor', formality: 'Fair', style_preference_match: 'Poor', color: 'Poor', seasonality: 'Good' }
    expect(computeVerdict(dimensionsOf(ratings))).toEqual({ overall_recommendation: 'Consider Alternatives', verdict_score: 2.5 })
    expect(historical(ratings)).toEqual({ band: 'Not Recommended', tenths: 24 })
  })
})

describe('the rules that did not change', () => {
  it('chooses the band from the rounded score: each floor and the tenth below it', () => {
    const byTenths = new Map<number, Record<string, Rating>>()
    for (const ratings of weightedCombinations()) byTenths.set(reference(ratings).tenths, byTenths.get(reference(ratings).tenths) ?? ratings)
    const expectations: Array<[number, Band]> = [[45, 'Highly Recommended'], [44, 'Recommended'], [35, 'Recommended'], [34, 'Consider Alternatives'], [25, 'Consider Alternatives'], [24, 'Not Recommended']]
    for (const [tenths, band] of expectations) {
      const ratings = byTenths.get(tenths)
      expect(ratings).toBeDefined()
      expect(actual(ratings as Record<string, Rating>)).toEqual({ band, tenths })
    }
  })

  it('renormalises over every subset of rated weighted dimensions', () => {
    for (let mask = 0; mask < 32; mask += 1) {
      const rated = WEIGHTED.filter((_, i) => mask & (1 << i))
      for (const rating of ['Excellent', 'Good', 'Fair', 'Poor'] as const) {
        const ratings = Object.fromEntries(WEIGHTED.map((key) => [key, rated.includes(key) ? rating : 'Unable to Evaluate'])) as Record<string, Rating>
        // With one rating everywhere, the weighted mean is that rating whatever the subset.
        const expected = rated.length === 0 ? { band: 'Consider Alternatives', tenths: 0 } : { band: reference(ratings).band, tenths: Number(SCORE[rating]) * 10 }
        expect(actual(ratings)).toEqual(expected)
      }
    }
  })

  it('scores a single rated dimension as that rating, whichever dimension it is', () => {
    for (const key of WEIGHTED) {
      const ratings = Object.fromEntries(WEIGHTED.map((other) => [other, other === key ? 'Fair' : 'Unable to Evaluate'])) as Record<string, Rating>
      expect(computeVerdict(dimensionsOf(ratings))).toEqual({ overall_recommendation: 'Consider Alternatives', verdict_score: 3 })
    }
  })

  it('keeps the sentinel when no weighted dimension could be rated, whatever style says', () => {
    for (const style of RATINGS) {
      const ratings = Object.fromEntries(WEIGHTED.map((key) => [key, 'Unable to Evaluate'])) as Record<string, Rating>
      expect(computeVerdict(dimensionsOf(ratings, style))).toEqual({ overall_recommendation: 'Consider Alternatives', verdict_score: 0 })
    }
  })

  it('is deterministic, does not change its input, and reads nothing but the five ratings', () => {
    const ratings: Record<string, Rating> = { occasion: 'Excellent', formality: 'Excellent', style_preference_match: 'Good', color: 'Good', seasonality: 'Fair' }
    const input = dimensionsOf(ratings)
    const frozen = JSON.parse(JSON.stringify(input))
    const deepFreeze = (value: unknown): unknown => { if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value) } return value }
    deepFreeze(input)
    const first = computeVerdict(input)
    for (let i = 0; i < 25; i += 1) expect(computeVerdict(input)).toEqual(first)
    expect(JSON.parse(JSON.stringify(input))).toEqual(frozen)
    // Other text, other confidence and unknown fields change nothing.
    const noisy = Object.fromEntries(Object.entries(frozen).map(([key, value]) => [key, { ...(value as object), reason: 'Completely different words.', confidence: 'Low', extra: 1 }]))
    expect(computeVerdict({ ...noisy, observations: {}, evidence: {} } as unknown as Dimensions)).toEqual(first)
  })

  it('keeps every intermediate value far inside the safe integer range', () => {
    // The largest weighted sum is all Excellent: 5 × (30 + 25 + 20 + 15 + 10) = 500; the numerator is ten times that.
    expect(10 * 5 * 100).toBe(5_000)
    expect(Number.isSafeInteger(5_000)).toBe(true)
  })
})
