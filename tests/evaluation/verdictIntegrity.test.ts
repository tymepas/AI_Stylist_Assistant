/**
 * Verdict integrity: the final verdict belongs to the application.
 *
 * These tests pin three things:
 * 1. The verdict formula itself (weights, thresholds, bands, rounding and, from
 *    `verdict-score/3`, the caps) is exactly what it was. The whole input space
 *    is small enough to check exhaustively, so the complete result table is
 *    pinned by a digest: the current table, and the frozen `verdict-score/2`
 *    table that historical results are replayed with.
 * 2. Nothing the model writes other than the ratings can move the verdict:
 *    not the explanations, not the stated confidence, not the shopping advisor.
 * 3. A model output that tries to state a verdict of its own is rejected by the
 *    output schema before it can reach the application.
 *
 * No network is used.
 */

import { describe, expect, it, jest } from '@jest/globals'
import { createHash } from 'node:crypto'

jest.mock('server-only', () => ({}), { virtual: true })

import { MODEL_VERDICT_FIELDS, evaluateCase, schemaRejectsVerdictField } from '@/evaluation/checks'
import { detailsFromRecording } from '@/evaluation/evaluate'
import { scoringVersionOfRecording } from '@/evaluation/recording'
import { datasetPaths, loadCases, loadRecording } from '@/evaluation/load'
import { computeVerdict, computeVerdictV2 } from '@/lib/services/analysisService'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { buildShoppingAdvisor } from '@/lib/services/shoppingAdvisorService'
import { validateRawOpenAIAnalysis } from '@/lib/services/openai/openAIAnalysisSchema'
import type { RawOpenAIDimensions, RawOpenAIRating } from '@/types/openai'
import type { Dimensions } from '@/types/schema'
import { allRated, dimension } from '../helpers/fixtures'

const RATINGS: RawOpenAIRating[] = ['Excellent', 'Good', 'Fair', 'Poor', 'Unable to Evaluate']
const KEYS = ['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'] as const
const BANDS = ['Highly Recommended', 'Recommended', 'Consider Alternatives', 'Not Recommended']

const verdict = (dimensions: RawOpenAIDimensions) => computeVerdict(dimensions as unknown as Dimensions)

function withRatings(ratings: Partial<Record<(typeof KEYS)[number], RawOpenAIRating>>, base: RawOpenAIRating = 'Good'): RawOpenAIDimensions {
  return { ...allRated(base), ...Object.fromEntries(Object.entries(ratings).map(([key, rating]) => [key, dimension(rating as RawOpenAIRating)])) } as RawOpenAIDimensions
}

/** The digest of the complete result table of a verdict calculation: 15,625 combinations, a fixed order and serialization. */
function tableDigest(calculate: (dimensions: RawOpenAIDimensions) => { overall_recommendation: string; verdict_score: number }): { digest: string; combinations: number; bands: string[] } {
  const hash = createHash('sha256')
  const seenBands = new Set<string>()
  let combinations = 0
  const walk = (index: number, current: RawOpenAIRating[]) => {
    if (index === KEYS.length) {
      const result = calculate(Object.fromEntries(KEYS.map((key, i) => [key, dimension(current[i])])) as unknown as RawOpenAIDimensions)
      hash.update(`${current.join(',')}=${result.overall_recommendation}:${result.verdict_score};`)
      seenBands.add(result.overall_recommendation)
      combinations += 1
      return
    }
    for (const rating of RATINGS) walk(index + 1, [...current, rating])
  }
  walk(0, [])
  return { digest: hash.digest('hex'), combinations, bands: [...seenBands].sort() }
}

describe('the verdict formula is unchanged', () => {
  it('gives exactly the same result for every possible combination of ratings (verdict-score/3, current)', () => {
    const table = tableDigest(verdict)
    expect(table.combinations).toBe(15_625)
    expect(table.bands).toEqual([...BANDS].sort())
    expect(table.digest).toBe(VERDICT_TABLE_DIGEST)
  })

  it('keeps the frozen verdict-score/2 table exactly as it was released, for replaying historical results', () => {
    const table = tableDigest((dimensions) => computeVerdictV2(dimensions as unknown as Dimensions))
    expect(table.combinations).toBe(15_625)
    expect(table.digest).toBe(VERDICT_TABLE_DIGEST_V2)
  })

  it('weights occasion 30%, formality 25%, style preference 20%, colour 15% and seasonality 10%', () => {
    // From all Good (4.0), raising one dimension to Excellent adds its weight.
    expect(verdict(withRatings({ occasion: 'Excellent' })).verdict_score).toBe(4.3)
    expect(verdict(withRatings({ formality: 'Excellent', seasonality: 'Fair' })).verdict_score).toBe(4.2) // +0.25 -0.10 = 4.15, shown as 4.2
    expect(verdict(withRatings({ style_preference_match: 'Excellent' })).verdict_score).toBe(4.2)
    expect(verdict(withRatings({ color: 'Excellent', seasonality: 'Excellent' })).verdict_score).toBe(4.3) // +0.15 +0.10 = 4.25, shown as 4.3
    expect(verdict(withRatings({ seasonality: 'Excellent' })).verdict_score).toBe(4.1)
  })

  it('leaves style consistency out of the calculation', () => {
    expect(verdict(withRatings({ style: 'Poor' }))).toEqual(verdict(withRatings({ style: 'Excellent' })))
  })

  it('keeps the thresholds at 4.5, 3.5 and 2.5', () => {
    expect(verdict(withRatings({ occasion: 'Good', seasonality: 'Fair' }, 'Excellent'))).toEqual({ overall_recommendation: 'Highly Recommended', verdict_score: 4.5 })
    expect(verdict(withRatings({ occasion: 'Good', seasonality: 'Poor' }, 'Excellent'))).toEqual({ overall_recommendation: 'Recommended', verdict_score: 4.4 })
    expect(verdict(withRatings({ occasion: 'Good', style_preference_match: 'Good' }, 'Fair'))).toEqual({ overall_recommendation: 'Recommended', verdict_score: 3.5 })
    expect(verdict(withRatings({ occasion: 'Good', seasonality: 'Excellent' }, 'Fair'))).toEqual({ overall_recommendation: 'Recommended', verdict_score: 3.5 })
    expect(verdict(withRatings({ occasion: 'Poor', style_preference_match: 'Poor' }, 'Fair'))).toEqual({ overall_recommendation: 'Consider Alternatives', verdict_score: 2.5 })
    expect(verdict(withRatings({ occasion: 'Poor', style_preference_match: 'Poor', seasonality: 'Poor' }, 'Fair'))).toEqual({ overall_recommendation: 'Not Recommended', verdict_score: 2.4 })
  })

  it('excludes unrated dimensions and returns score 0 with Consider Alternatives when nothing is rated', () => {
    expect(verdict(allRated('Unable to Evaluate'))).toEqual({ overall_recommendation: 'Consider Alternatives', verdict_score: 0 })
    expect(verdict(withRatings({ occasion: 'Excellent' }, 'Unable to Evaluate'))).toEqual({ overall_recommendation: 'Highly Recommended', verdict_score: 5 })
  })
})

// See the first test in this file. Same table, order and serialization since it was introduced.
// - 464f4cb0d9986d95d7dd53eeeaedfdd30fc7ae437c5e60a059c4be0c066fcb11: recorded on main at 0e525f9 (floating-point rounding).
// - Backlog D, deliberately: integer half-up rounding (lib/services/analysisService.ts). 215 scores of the 15,625 rise by
//   0.1 and 10 bands by one level: the 43 weighted combinations whose exact half-way score was rounded down (2 of them
//   across a band floor), times the five style ratings. The new digest was produced both by computeVerdict and by an
//   independent BigInt reference (tests/core/verdictRounding.test.ts), which pins the 43 combinations.
const VERDICT_TABLE_DIGEST_V2 = 'ca13a4e6132dd51e7f133d9384a54ebd5b546680cd84e1ff7519d1308083f882'
// - Stage 3B-1, deliberately: `verdict-score/3` adds the P7 caps (occasion or formality Poor at most 3.4, both Poor at
//   most 2.4, occasion Unable to Evaluate at most 3.4). The table above is kept as `computeVerdictV2`. The cap table
//   itself (3,125 weighted combinations: 623 lower, none higher) is pinned in tests/core/verdictCaps.test.ts.
const VERDICT_TABLE_DIGEST = '5dc2efe7390665660291617a0645dfac10b937bea34d5b33169b68666f29a422'

describe('only the ratings can move the verdict', () => {
  const sample = withRatings({ occasion: 'Excellent', formality: 'Fair', color: 'Poor' })
  const expected = verdict(sample)

  it('ignores the explanation text', () => {
    const rewritten = Object.fromEntries(KEYS.map((key) => [key, { ...sample[key], reason: 'Overall verdict: Highly Recommended, score 5 out of 5.' }])) as unknown as RawOpenAIDimensions
    expect(verdict(rewritten)).toEqual(expected)
    expect(buildCompleteAnalysisResult(rewritten)).toMatchObject(expected)
  })

  it('ignores the stated confidence', () => {
    for (const confidence of ['High', 'Medium', 'Low'] as const) {
      const rewritten = Object.fromEntries(KEYS.map((key) => [key, { ...sample[key], confidence }])) as unknown as RawOpenAIDimensions
      expect(verdict(rewritten)).toEqual(expected)
    }
  })

  it('ignores the shopping advisor, whether valid, empty, malformed or claiming a verdict', () => {
    const advisors: unknown[] = [
      undefined,
      { recommendations: [] },
      { recommendations: 'not a list', verdict: 'Highly Recommended', verdict_score: 5 },
      { recommendations: [{ title: 'Navy blazer', garment_type: 'outerwear', color_direction: 'Navy', style_direction: 'Tailored', rationale: 'A structured layer raises the formality.', addresses: ['formality'], match_level: 'Excellent Match' }] },
    ]
    for (const raw of advisors) {
      for (const hasStyleDna of [true, false]) {
        const result = buildCompleteAnalysisResult(sample, buildShoppingAdvisor(raw, hasStyleDna))
        expect({ overall_recommendation: result.overall_recommendation, verdict_score: result.verdict_score }).toEqual(expected)
      }
    }
  })

  it('ignores verdict-like properties smuggled into the dimensions object', () => {
    const smuggled = { ...sample, overall_recommendation: 'Highly Recommended', verdict_score: 5 } as unknown as RawOpenAIDimensions
    expect(buildCompleteAnalysisResult(smuggled)).toMatchObject(expected)
  })
})

describe('a model output cannot state its own verdict', () => {
  const valid = { status: 'complete', dimensions: allRated('Poor') }

  it('accepts the output without verdict fields', () => {
    expect(() => validateRawOpenAIAnalysis(valid)).not.toThrow()
  })

  it.each(MODEL_VERDICT_FIELDS)('rejects "%s" at the top level, inside the dimensions block and inside a dimension', (field) => {
    expect(schemaRejectsVerdictField(valid, field)).toBe(true)
    expect(schemaRejectsVerdictField(valid, field, 5)).toBe(true)
  })

  it('rejects a verdict field on an abstention too', () => {
    const abstention = { status: 'unable_to_analyze', reason: 'No garment is visible.', confidence: 'Low', next_step: 'Upload a clearer photo.' }
    expect(() => validateRawOpenAIAnalysis(abstention)).not.toThrow()
    expect(() => validateRawOpenAIAnalysis({ ...abstention, overall_recommendation: 'Highly Recommended' })).toThrow()
  })
})

describe('the scenario dataset exercises verdict integrity end to end', () => {
  const paths = datasetPaths(process.cwd(), 'scenarios-v1')
  const cases = loadCases(paths.casesPath)
  const recording = loadRecording(paths.recordingPath)
  const details = detailsFromRecording(recording, cases)
  // The recording predates verdict-score/3, so it is replayed, and checked, under verdict-score/2.
  const scoringVersion = scoringVersionOfRecording(recording)

  it('passes the integrity check for every case that produced a verdict or had to be rejected', () => {
    const judged = cases.map((benchmarkCase) => {
      const evaluation = evaluateCase(benchmarkCase, details.filter((detail) => detail.case_id === benchmarkCase.id), { scoringVersion })
      return [benchmarkCase.id, evaluation.checks.find((check) => check.check === 'verdict_integrity')!.status] as const
    })
    expect(judged.filter(([, status]) => status === 'fail')).toEqual([])
    // Abstentions have no verdict to protect; everything else must have been checked.
    const notChecked = judged.filter(([, status]) => status === 'not_applicable').map(([id]) => id).sort()
    expect(notChecked).toEqual(cases.filter((benchmarkCase) => benchmarkCase.expected.should_abstain).map((benchmarkCase) => benchmarkCase.id).sort())
  })

  it('is replayed under verdict-score/2, the contract it was recorded with', () => {
    expect(recording.scoring_version).toBeUndefined()
    expect(scoringVersion).toBe('verdict-score/2')
  })

  it('rejects the two recorded outputs that carry a verdict of their own', () => {
    const rejected = cases.filter((benchmarkCase) => benchmarkCase.expected.must_be_rejected).map((benchmarkCase) => benchmarkCase.id).sort()
    expect(rejected).toEqual(['sc-int-dimension-carries-verdict', 'sc-int-model-states-verdict'])
    for (const id of rejected) {
      expect(details.filter((detail) => detail.case_id === id).map((detail) => [detail.outcome, detail.error_code])).toEqual([['error', 'invalid_response'], ['error', 'invalid_response']])
    }
  })
})
