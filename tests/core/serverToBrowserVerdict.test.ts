/**
 * Backlog E: no false rejection, exhaustively.
 *
 * Every one of the 15,625 combinations of the six ratings (5 ratings for each
 * of 6 dimensions: the 3,125 weighted combinations times the five style
 * consistency ratings) is assembled by the server's own result builder,
 * carried as JSON, and checked by the browser's response validator, both with
 * the current scoring version and with none. Each must be accepted with the
 * server's score and band exactly. With an unsupported version each must be
 * refused.
 *
 * This complements, and does not replace, the independent mathematical
 * reference (tests/core/verdictRounding.test.ts) and the verdict-table digest
 * (tests/evaluation/verdictIntegrity.test.ts): those pin what the server
 * calculates; this pins that the browser accepts all of it and nothing else.
 *
 * Deterministic and network-free.
 */

import { checkAnalysisResponse } from '@/lib/services/analysisResponseValidation'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import type { RawOpenAIDimensions, RawOpenAIRating } from '@/types/openai'
import { dimension } from '../helpers/fixtures'

const RATINGS: RawOpenAIRating[] = ['Excellent', 'Good', 'Fair', 'Poor', 'Unable to Evaluate']
// The order of verdictIntegrity.test.ts.
const KEYS = ['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'] as const
const WEIGHTED = KEYS.filter((key) => key !== 'style')

function* everyCombination(): Generator<RawOpenAIRating[]> {
  const total = RATINGS.length ** KEYS.length
  for (let n = 0; n < total; n += 1) {
    let rest = n
    const ratings: RawOpenAIRating[] = []
    for (let i = 0; i < KEYS.length; i += 1) {
      ratings.unshift(RATINGS[rest % RATINGS.length])
      rest = Math.floor(rest / RATINGS.length)
    }
    yield ratings
  }
}

const toDimensions = (ratings: RawOpenAIRating[]) => Object.fromEntries(KEYS.map((key, i) => [key, dimension(ratings[i])])) as unknown as RawOpenAIDimensions

interface Tally {
  combinations: number
  weightedCombinations: Set<string>
  styleRatings: Set<string>
  accepted: { current: number; unversioned: number }
  refusedUnsupported: number
  falseRejections: string[]
  changedOnAcceptance: string[]
  noScore: number
  renormalised: number
  bands: Record<string, number>
  dCrossings: Record<string, string>
}

function run(): Tally {
  const tally: Tally = {
    combinations: 0,
    weightedCombinations: new Set(),
    styleRatings: new Set(),
    accepted: { current: 0, unversioned: 0 },
    refusedUnsupported: 0,
    falseRejections: [],
    changedOnAcceptance: [],
    noScore: 0,
    renormalised: 0,
    bands: {},
    dCrossings: {},
  }
  for (const ratings of everyCombination()) {
    tally.combinations += 1
    const label = ratings.join(',')
    const weighted = WEIGHTED.map((key) => ratings[KEYS.indexOf(key)])
    tally.weightedCombinations.add(weighted.join(','))
    tally.styleRatings.add(ratings[KEYS.indexOf('style')])

    const server = buildCompleteAnalysisResult(toDimensions(ratings))
    const wire = JSON.stringify(server)
    tally.bands[server.overall_recommendation] = (tally.bands[server.overall_recommendation] ?? 0) + 1
    const unrated = weighted.filter((rating) => rating === 'Unable to Evaluate').length
    if (unrated === WEIGHTED.length) tally.noScore += 1
    else if (unrated > 0) tally.renormalised += 1

    for (const version of ['current', 'unversioned'] as const) {
      const checked = checkAnalysisResponse(JSON.parse(wire), version)
      if (!checked.ok) {
        tally.falseRejections.push(`${version} ${label}: ${checked.problem}`)
        continue
      }
      tally.accepted[version] += 1
      if (checked.result.status !== 'complete' || checked.result.verdict_score !== server.verdict_score || checked.result.overall_recommendation !== server.overall_recommendation) {
        tally.changedOnAcceptance.push(`${version} ${label}`)
      }
    }
    const unsupported = checkAnalysisResponse(JSON.parse(wire), 'unsupported')
    if (!unsupported.ok && unsupported.problem === 'unsupported_scoring_version') tally.refusedUnsupported += 1

    // The two backlog D band crossings, in the order occasion, formality, style preference, colour, seasonality.
    const ordered = ['occasion', 'formality', 'style_preference_match', 'color', 'seasonality'].map((key) => ratings[KEYS.indexOf(key as (typeof KEYS)[number])][0]).join('')
    if ((ordered === 'EEGGF' || ordered === 'PFPPG') && ratings[KEYS.indexOf('style')] === 'Good') {
      tally.dCrossings[ordered] = `${server.overall_recommendation} ${server.verdict_score}`
    }
  }
  return tally
}

describe('every server result is accepted by the browser exactly as the server sent it', () => {
  const tally = run()

  it('covers all 15,625 combinations: all 3,125 weighted combinations with every style consistency rating', () => {
    expect(tally.combinations).toBe(15_625)
    expect(tally.weightedCombinations.size).toBe(3_125)
    expect([...tally.styleRatings].sort()).toEqual([...RATINGS].sort())
    expect(Object.keys(tally.bands).sort()).toEqual(['Consider Alternatives', 'Highly Recommended', 'Not Recommended', 'Recommended'])
  })

  it('has no false rejection, under the current version or without one', () => {
    expect(tally.falseRejections).toEqual([])
    expect(tally.accepted).toEqual({ current: 15_625, unversioned: 15_625 })
  })

  it('returns the score and band exactly as the server sent them', () => {
    expect(tally.changedOnAcceptance).toEqual([])
  })

  it('accepts every legitimate no-score result and every renormalised result', () => {
    // Nothing weighted rated: one weighted combination, times five style ratings.
    expect(tally.noScore).toBe(5)
    // At least one but not all five weighted dimensions unrated: (5^5 − 4^5 − 1) × 5.
    expect(tally.renormalised).toBe((3_125 - 1_024 - 1) * 5)
  })

  it('accepts both corrected backlog D band crossings', () => {
    expect(tally.dCrossings).toEqual({ EEGGF: 'Highly Recommended 4.5', PFPPG: 'Consider Alternatives 2.5' })
  })

  it('refuses every complete result under an unsupported scoring version', () => {
    expect(tally.refusedUnsupported).toBe(15_625)
  })
})
