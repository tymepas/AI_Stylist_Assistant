/**
 * @jest-environment jsdom
 *
 * Saved summaries and the verdict caps (Stage 3B-1, verdict-score/3).
 *
 * A saved summary records the decision the application made when it was saved.
 * A summary saved under verdict-score/2 keeps its score and verdict even when its
 * ratings would now be capped: nothing is recomputed, relabelled, migrated or
 * guessed, on reading, saving or deleting. A report calculated now is saved with
 * the capped result.
 */

import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { computeVerdict } from '@/lib/services/analysisService'
import { SAVED_SUMMARIES_KEY, buildSavedSummary, deleteSummary, readSavedSummaries, saveSummary } from '@/lib/services/savedSummaryService'
import type { Dimensions } from '@/types/schema'
import { makeDimensions } from '../helpers/fixtures'

/** Occasion and formality Poor: Consider Alternatives 2.7 under verdict-score/2, Not Recommended 2.4 under /3. */
const BOTH_POOR = { occasion: 'Poor', formality: 'Poor', style_preference_match: 'Fair', color: 'Good', seasonality: 'Good' } as const
/** Occasion not evaluated, the rest Excellent: Highly Recommended 5.0 under /2, Consider Alternatives 3.4 under /3. */
const OCCASION_UNRATED = { occasion: 'Unable to Evaluate', formality: 'Excellent', style_preference_match: 'Excellent', color: 'Excellent', seasonality: 'Excellent' } as const

const SAVED_UNDER_V2 = [
  { id: 'v2-both-poor-1', savedAt: '2026-12-08T10:00:00.000Z', occasion: 'Award Ceremony', garmentMode: 'single', verdict: 'Consider Alternatives', score: 2.7, analysisMode: 'openai', ratings: { ...BOTH_POOR, style: 'Good' } },
  { id: 'v2-occasion-unrated-1', savedAt: '2026-12-08T09:00:00.000Z', occasion: 'Office Work', garmentMode: 'single', verdict: 'Highly Recommended', score: 5, analysisMode: 'mock', ratings: { ...OCCASION_UNRATED, style: 'Good' } },
]

const storeRaw = (document: unknown) => window.localStorage.setItem(SAVED_SUMMARIES_KEY, JSON.stringify(document))
const stored = () => window.localStorage.getItem(SAVED_SUMMARIES_KEY)
const valuesOf = (entries: Array<{ id: string; verdict: string; score: number | null }>) => Object.fromEntries(entries.map((entry) => [entry.id, [entry.verdict, entry.score]]))
const V2_VALUES = { 'v2-both-poor-1': ['Consider Alternatives', 2.7], 'v2-occasion-unrated-1': ['Highly Recommended', 5] }

beforeEach(() => window.localStorage.clear())

describe('a summary saved under verdict-score/2 whose ratings verdict-score/3 would cap', () => {
  it('really would be capped now (so the tests below prove something)', () => {
    expect(computeVerdict(makeDimensions(BOTH_POOR) as Dimensions)).toEqual({ overall_recommendation: 'Not Recommended', verdict_score: 2.4 })
    expect(computeVerdict(makeDimensions(OCCASION_UNRATED) as Dimensions)).toEqual({ overall_recommendation: 'Consider Alternatives', verdict_score: 3.4 })
  })

  it('is read with its original score and verdict, and reading writes nothing', () => {
    storeRaw({ version: 2, summaries: SAVED_UNDER_V2 })
    const before = stored()
    const read = readSavedSummaries()
    expect(read.status).toBe('ok')
    expect(valuesOf(read.summaries)).toEqual(V2_VALUES)
    expect(stored()).toBe(before)
  })

  it('keeps its original values when another summary is saved or deleted', () => {
    storeRaw({ version: 2, summaries: [...SAVED_UNDER_V2, { ...SAVED_UNDER_V2[0], id: 'to-be-deleted-1' }] })
    const fresh = buildSavedSummary(buildCompleteAnalysisResult(makeDimensions(BOTH_POOR)), { id: 'v3-both-poor-1', occasion: 'Award Ceremony', garmentMode: 'single', analysisMode: 'openai', now: new Date('2026-12-10T10:00:00.000Z') })
    expect(saveSummary(fresh!)).toBe('saved')
    expect(deleteSummary('to-be-deleted-1')).toBe(true)
    const written = JSON.parse(stored() as string)
    expect(valuesOf(written.summaries)).toEqual({ 'v3-both-poor-1': ['Not Recommended', 2.4], ...V2_VALUES })
    expect(written.summaries.find((entry: { id: string }) => entry.id === 'v2-both-poor-1').ratings).toEqual(SAVED_UNDER_V2[0].ratings)
  })
})

describe('a report calculated under verdict-score/3', () => {
  it('is saved with the capped score and verdict', () => {
    expect(buildSavedSummary(buildCompleteAnalysisResult(makeDimensions(BOTH_POOR)), { id: 'new-capped-1', occasion: 'Award Ceremony', garmentMode: 'single' })).toMatchObject({ verdict: 'Not Recommended', score: 2.4 })
    expect(buildSavedSummary(buildCompleteAnalysisResult(makeDimensions(OCCASION_UNRATED)), { id: 'new-capped-2', occasion: 'Office Work', garmentMode: 'single' })).toMatchObject({ verdict: 'Consider Alternatives', score: 3.4 })
  })
})
