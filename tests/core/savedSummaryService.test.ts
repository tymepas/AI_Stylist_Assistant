/**
 * @jest-environment jsdom
 *
 * Saved summaries (lib/services/savedSummaryService.ts): opt-in, local-only,
 * bounded, validated, and holding nothing but fixed-vocabulary fields.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import {
  AUTO_SAVE_KEY,
  MAX_SAVED_SUMMARIES,
  SAVED_SUMMARIES_KEY,
  buildSavedSummary,
  clearSavedSummaries,
  createSummaryId,
  deleteSummary,
  hasSavedSummary,
  isAutoSaveEnabled,
  readSavedSummaries,
  saveSummary,
  setAutoSaveEnabled,
  type SavedSummary,
} from '@/lib/services/savedSummaryService'
import type { CompleteAnalysisResult } from '@/types/schema'
import { allRated, makeDimensions, VALID_RECOMMENDATION } from '../helpers/fixtures'

const NOW = new Date('2026-12-02T10:00:00.000Z')
const FULL = JSON.parse(readFileSync(path.join(__dirname, '..', '..', 'e2e', 'fixtures', 'analysis-responses', 'single-garment-full.json'), 'utf8')).body as CompleteAnalysisResult

function summary(overrides: Partial<SavedSummary> = {}): SavedSummary {
  const built = buildSavedSummary(FULL, { id: createSummaryId(), occasion: 'Corporate Interview', garmentMode: 'single', now: NOW })
  if (!built) throw new Error('fixture should summarise')
  return { ...built, ...overrides }
}

beforeEach(() => {
  window.localStorage.clear()
  jest.restoreAllMocks()
})

describe('what a summary holds', () => {
  it('holds exactly the fixed fields: id, time, occasion, garment mode, verdict, score and six rating labels', () => {
    const built = summary()
    expect(Object.keys(built).sort()).toEqual(['garmentMode', 'id', 'occasion', 'ratings', 'savedAt', 'score', 'verdict'])
    expect(built).toMatchObject({ occasion: 'Corporate Interview', garmentMode: 'single', verdict: FULL.overall_recommendation, score: FULL.verdict_score, savedAt: NOW.toISOString() })
    expect(Object.keys(built.ratings).sort()).toEqual(['color', 'formality', 'occasion', 'seasonality', 'style', 'style_preference_match'])
  })

  it('stores no text from the analysis, no observations, evidence or advice, and nothing that looks like an image', () => {
    expect(saveSummary(summary())).toBe('saved')
    const stored = window.localStorage.getItem(SAVED_SUMMARIES_KEY) as string
    for (const dimension of Object.values(FULL.dimensions)) expect(stored).not.toContain(dimension.reason)
    for (const recommendation of FULL.shopping_advisor.recommendations) expect(stored).not.toContain(recommendation.title)
    expect(stored).not.toContain(FULL.next_step)
    expect(stored).not.toMatch(/observations|evidence|shopping|blob:|data:image|base64|notched lapel/)
    expect(stored.length).toBeLessThan(600)
  })

  it('records no score when nothing weighted could be evaluated, as the report shows none', () => {
    const result = buildCompleteAnalysisResult(allRated('Unable to Evaluate'))
    expect(buildSavedSummary(result, { id: createSummaryId(), occasion: 'College', garmentMode: 'single' })?.score).toBeNull()
  })

  it('is not built for an occasion outside the canonical list or without a garment mode', () => {
    const result = buildCompleteAnalysisResult(makeDimensions({ occasion: 'Good', formality: 'Good', style_preference_match: 'Good', color: 'Good', seasonality: 'Good' }), { availability: 'available', recommendations: [VALID_RECOMMENDATION] as never })
    expect(buildSavedSummary(result, { id: createSummaryId(), occasion: 'Sangeet', garmentMode: 'single' })).toBeNull()
    expect(buildSavedSummary(result, { id: createSummaryId(), occasion: 'College', garmentMode: null })).toBeNull()
  })
})

describe('consent', () => {
  it('has automatic saving off by default and remembers the choice in this browser only', () => {
    expect(isAutoSaveEnabled()).toBe(false)
    expect(setAutoSaveEnabled(true)).toBe(true)
    expect(window.localStorage.getItem(AUTO_SAVE_KEY)).toBe('true')
    expect(isAutoSaveEnabled()).toBe(true)
    expect(setAutoSaveEnabled(false)).toBe(true)
    expect(isAutoSaveEnabled()).toBe(false)
  })

  it('keeps existing summaries when automatic saving is turned off', () => {
    saveSummary(summary())
    setAutoSaveEnabled(true)
    setAutoSaveEnabled(false)
    expect(readSavedSummaries().summaries).toHaveLength(1)
  })
})

describe('saving, listing and deleting', () => {
  it('lists summaries newest first and saves the same decision only once', () => {
    const older = summary({ savedAt: '2026-11-01T09:00:00.000Z' })
    const newer = summary({ savedAt: '2026-12-01T09:00:00.000Z' })
    expect(saveSummary(older)).toBe('saved')
    expect(saveSummary(newer)).toBe('saved')
    expect(saveSummary(newer)).toBe('duplicate')
    expect(readSavedSummaries().summaries.map((entry) => entry.id)).toEqual([newer.id, older.id])
    expect(hasSavedSummary(older.id)).toBe(true)
  })

  it(`keeps at most ${MAX_SAVED_SUMMARIES}, dropping the oldest`, () => {
    const ids: string[] = []
    for (let index = 0; index < MAX_SAVED_SUMMARIES + 5; index += 1) {
      const entry = summary({ savedAt: new Date(NOW.getTime() + index * 60_000).toISOString() })
      ids.push(entry.id)
      expect(saveSummary(entry)).toBe('saved')
    }
    const kept = readSavedSummaries().summaries
    expect(kept).toHaveLength(MAX_SAVED_SUMMARIES)
    expect(kept[0].id).toBe(ids[ids.length - 1])
    expect(kept.map((entry) => entry.id)).not.toContain(ids[0])
  })

  it('deletes one summary and leaves the rest', () => {
    const first = summary()
    const second = summary()
    saveSummary(first)
    saveSummary(second)
    expect(deleteSummary(first.id)).toBe(true)
    expect(readSavedSummaries().summaries.map((entry) => entry.id)).toEqual([second.id])
  })

  it('clears every summary', () => {
    saveSummary(summary())
    saveSummary(summary())
    expect(clearSavedSummaries()).toBe(true)
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBeNull()
    expect(readSavedSummaries()).toEqual({ status: 'ok', summaries: [], skipped: 0 })
  })

  it('refuses a summary that does not have the fixed shape', () => {
    expect(saveSummary({ ...summary(), occasion: 'A free text occasion' })).toBe('invalid')
    expect(saveSummary({ ...summary(), reason: 'model text' } as SavedSummary)).toBe('invalid')
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBeNull()
  })
})

describe('damaged, older or unavailable storage', () => {
  it('reports stored data that is not JSON as unreadable, and never saves over it', () => {
    window.localStorage.setItem(SAVED_SUMMARIES_KEY, '{not json')
    expect(readSavedSummaries()).toEqual({ status: 'unreadable', summaries: [], skipped: 0 })
    expect(saveSummary(summary())).toBe('unreadable')
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe('{not json')
    // Only an explicit clear removes it; saving works again afterwards.
    expect(clearSavedSummaries()).toBe(true)
    expect(saveSummary(summary())).toBe('saved')
  })

  it('leaves summaries written by another version untouched, so a rollback cannot delete them', () => {
    const newer = JSON.stringify({ version: 2, summaries: [summary()] })
    window.localStorage.setItem(SAVED_SUMMARIES_KEY, newer)
    expect(readSavedSummaries().status).toBe('unreadable')
    expect(saveSummary(summary())).toBe('unreadable')
    expect(deleteSummary('anything')).toBe(false)
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe(newer)
  })

  it('finds out whether storage is blocked without writing anything', () => {
    const setItem = jest.spyOn(Storage.prototype, 'setItem')
    readSavedSummaries()
    expect(setItem).not.toHaveBeenCalled()
  })

  it('skips individual entries that fail validation, and duplicates, and counts them', () => {
    const good = summary()
    window.localStorage.setItem(SAVED_SUMMARIES_KEY, JSON.stringify({ version: 1, summaries: [good, { ...good }, { id: 'x' }, { ...summary(), verdict: 'Buy now' }, 'text'] }))
    const read = readSavedSummaries()
    expect(read.status).toBe('ok')
    expect(read.summaries.map((entry) => entry.id)).toEqual([good.id])
    expect(read.skipped).toBe(4)
  })

  it('says when the browser does not allow storage at all, and saves nothing', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('SecurityError') })
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
    expect(readSavedSummaries().status).toBe('storage_unavailable')
    expect(saveSummary(summary())).toBe('storage_failed')
    expect(deleteSummary('anything')).toBe(false)
  })

  it('reports a full quota as a failed save and keeps what was already stored', () => {
    const existing = summary()
    saveSummary(existing)
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Quota exceeded', 'QuotaExceededError') })
    expect(saveSummary(summary())).toBe('storage_failed')
    jest.restoreAllMocks()
    expect(readSavedSummaries().summaries.map((entry) => entry.id)).toEqual([existing.id])
  })
})
