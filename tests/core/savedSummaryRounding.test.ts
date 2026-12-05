/**
 * @jest-environment jsdom
 *
 * Saved summaries and the rounding correction (backlog D).
 *
 * A saved summary records the decision the application made when it was saved.
 * Summaries saved before the correction keep their original score and verdict,
 * even for one of the 43 rating combinations whose result changed: nothing is
 * recomputed, relabelled, migrated or guessed. Reports calculated after the
 * correction are saved with the corrected result.
 */

import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { SAVED_SUMMARIES_KEY, buildSavedSummary, deleteSummary, readSavedSummaries, saveSummary } from '@/lib/services/savedSummaryService'
import { allRated, makeDimensions } from '../helpers/fixtures'

/** The two combinations whose band changed: their stored values from before the correction. */
const OLD_HIGH = {
  id: 'old-boundary-high-1',
  savedAt: '2026-12-01T10:00:00.000Z',
  occasion: 'Office Work',
  garmentMode: 'single',
  verdict: 'Recommended',
  score: 4.4,
  ratings: { occasion: 'Excellent', color: 'Good', formality: 'Excellent', seasonality: 'Fair', style: 'Good', style_preference_match: 'Good' },
}
const OLD_LOW = {
  id: 'old-boundary-low-1',
  savedAt: '2026-12-01T09:00:00.000Z',
  occasion: 'Office Work',
  garmentMode: 'single',
  verdict: 'Not Recommended',
  score: 2.4,
  ratings: { occasion: 'Poor', color: 'Poor', formality: 'Fair', seasonality: 'Good', style: 'Good', style_preference_match: 'Poor' },
}
const HIGH_RATINGS = makeDimensions({ occasion: 'Excellent', formality: 'Excellent', style_preference_match: 'Good', color: 'Good', seasonality: 'Fair' })

const storeRaw = (document: unknown) => window.localStorage.setItem(SAVED_SUMMARIES_KEY, JSON.stringify(document))
const stored = () => window.localStorage.getItem(SAVED_SUMMARIES_KEY)
const valuesOf = (entries: Array<{ id: string; verdict: string; score: number | null; analysisMode?: string }>) =>
  Object.fromEntries(entries.map((entry) => [entry.id, [entry.verdict, entry.score, entry.analysisMode]]))

beforeEach(() => {
  window.localStorage.clear()
})

describe.each([
  ['version 1', { version: 1, summaries: [OLD_HIGH, OLD_LOW] }, 'unknown', 'unknown'],
  ['version 2', { version: 2, summaries: [{ ...OLD_HIGH, analysisMode: 'openai' }, { ...OLD_LOW, analysisMode: 'mock' }] }, 'openai', 'mock'],
])('a %s summary saved before the correction', (_, document, highMode, lowMode) => {
  it('is read with its original score and verdict, and reading writes nothing', () => {
    storeRaw(document)
    const before = stored()
    const read = readSavedSummaries()
    expect(read.status).toBe('ok')
    expect(read.skipped).toBe(0)
    expect(valuesOf(read.summaries)).toEqual({ 'old-boundary-high-1': ['Recommended', 4.4, highMode], 'old-boundary-low-1': ['Not Recommended', 2.4, lowMode] })
    expect(stored()).toBe(before)
  })

  it('keeps its original values when another summary is saved', () => {
    storeRaw(document)
    const fresh = buildSavedSummary(buildCompleteAnalysisResult(HIGH_RATINGS), { id: 'new-corrected-1', occasion: 'Office Work', garmentMode: 'single', analysisMode: 'openai', now: new Date('2026-12-06T10:00:00.000Z') })
    expect(fresh).not.toBeNull()
    expect(saveSummary(fresh!)).toBe('saved')
    const written = JSON.parse(stored() as string)
    expect(written.version).toBe(2)
    expect(valuesOf(written.summaries)).toEqual({
      'new-corrected-1': ['Highly Recommended', 4.5, 'openai'],
      'old-boundary-high-1': ['Recommended', 4.4, highMode],
      'old-boundary-low-1': ['Not Recommended', 2.4, lowMode],
    })
    // The ratings of the old summaries are exactly as stored: nothing is rewritten from them.
    const oldHigh = written.summaries.find((entry: { id: string }) => entry.id === 'old-boundary-high-1')
    expect(oldHigh.ratings).toEqual(OLD_HIGH.ratings)
  })

  it('keeps its original values when another summary is deleted', () => {
    storeRaw({ ...document, summaries: [...document.summaries, { ...OLD_HIGH, id: 'to-be-deleted-1', ...(document.version === 2 ? { analysisMode: 'unknown' } : {}) }] })
    expect(deleteSummary('to-be-deleted-1')).toBe(true)
    expect(valuesOf(JSON.parse(stored() as string).summaries)).toEqual({ 'old-boundary-high-1': ['Recommended', 4.4, highMode], 'old-boundary-low-1': ['Not Recommended', 2.4, lowMode] })
  })
})

describe('a report calculated after the correction', () => {
  it('is saved with its corrected score and verdict, and with its analysis source', () => {
    const result = buildCompleteAnalysisResult(HIGH_RATINGS)
    expect([result.overall_recommendation, result.verdict_score]).toEqual(['Highly Recommended', 4.5])
    const summary = buildSavedSummary(result, { id: 'new-corrected-2', occasion: 'Office Work', garmentMode: 'single', analysisMode: 'mock' })
    expect(summary).toMatchObject({ verdict: 'Highly Recommended', score: 4.5, analysisMode: 'mock' })
    const low = buildSavedSummary(buildCompleteAnalysisResult(makeDimensions({ occasion: 'Poor', formality: 'Fair', style_preference_match: 'Poor', color: 'Poor', seasonality: 'Good' })), { id: 'new-corrected-3', occasion: 'Office Work', garmentMode: 'single' })
    expect(low).toMatchObject({ verdict: 'Consider Alternatives', score: 2.5, analysisMode: 'unknown' })
  })

  it('still records no score when nothing weighted could be rated', () => {
    const summary = buildSavedSummary(buildCompleteAnalysisResult(allRated('Unable to Evaluate')), { id: 'no-score-1', occasion: 'Office Work', garmentMode: 'single' })
    expect(summary).toMatchObject({ verdict: 'Consider Alternatives', score: null })
  })
})
