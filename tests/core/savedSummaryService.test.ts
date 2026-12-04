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
  SAVED_SUMMARIES_VERSION,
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
import * as legacyService from '../helpers/savedSummaryServiceV1'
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
  it('holds exactly the fixed fields: id, time, occasion, garment mode, verdict, score, six rating labels and analysis source', () => {
    const built = summary()
    expect(Object.keys(built).sort()).toEqual(['analysisMode', 'garmentMode', 'id', 'occasion', 'ratings', 'savedAt', 'score', 'verdict'])
    // No source was given: it is unknown, never guessed.
    expect(built.analysisMode).toBe('unknown')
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
    // Version 3 does not exist: it stands for a newer build than this one.
    const newer = JSON.stringify({ version: 3, summaries: [summary()] })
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
    window.localStorage.setItem(SAVED_SUMMARIES_KEY, JSON.stringify({ version: 2, summaries: [good, { ...good }, { id: 'x' }, { ...summary(), verdict: 'Buy now' }, 'text'] }))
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

// ---------------------------------------------------------------------------
// Version 2 (A2): the analysis source, version-1 compatibility and migration.
// Synthetic summaries only. Numbers in the test names follow the A2 task list.
// ---------------------------------------------------------------------------

/** A stored version-1 entry exactly as PR #26 wrote it: seven fields, no source. */
function legacyEntry(index: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `legacy-summary-${String(index).padStart(2, '0')}`,
    savedAt: new Date(Date.UTC(2026, 10, 20, 9) - index * 3_600_000).toISOString(),
    occasion: index % 2 === 0 ? 'Office Work' : 'Wedding Guest',
    garmentMode: index % 3 === 0 ? 'outfit_items' : 'single',
    verdict: 'Recommended',
    score: 3.8,
    ratings: { occasion: 'Good', color: 'Good', formality: 'Excellent', seasonality: 'Fair', style: 'Good', style_preference_match: 'Unable to Evaluate' },
    ...overrides,
  }
}

function storeDocument(version: number, summaries: unknown[]): string {
  const raw = JSON.stringify({ version, summaries })
  window.localStorage.setItem(SAVED_SUMMARIES_KEY, raw)
  return raw
}

const storedDocument = () => JSON.parse(window.localStorage.getItem(SAVED_SUMMARIES_KEY) as string) as { version: number; summaries: Array<Record<string, unknown>> }

/** Every value of a version-1 entry, as read back, apart from the added source. */
const withoutSource = (entry: SavedSummary) => {
  const { analysisMode: _source, ...rest } = entry
  return rest
}

describe('version 2 schema', () => {
  it('1, 2. accepts a valid version-1 document and returns every entry with an unknown source', () => {
    const entries = [legacyEntry(1), legacyEntry(2)]
    storeDocument(1, entries)
    const read = readSavedSummaries()
    expect(read.status).toBe('ok')
    expect(read.skipped).toBe(0)
    expect(read.summaries.map((entry) => entry.analysisMode)).toEqual(['unknown', 'unknown'])
    expect(read.summaries.map(withoutSource)).toEqual(entries)
  })

  it.each(['mock', 'openai', 'unknown'] as const)('3. accepts %s as a version-2 source, and keeps it', (mode) => {
    const entry = summary({ analysisMode: mode })
    expect(saveSummary(entry)).toBe('saved')
    expect(storedDocument().version).toBe(SAVED_SUMMARIES_VERSION)
    expect(readSavedSummaries().summaries).toEqual([entry])
  })

  it.each([
    ['an arbitrary string', 'live'],
    ['a combined value', 'mock, openai'],
    ['another case', 'MOCK'],
    ['padding', ' mock'],
    ['an empty string', ''],
    ['null', null],
    ['a number', 1],
    ['a provider object', { provider: 'openai', model: 'gpt-4.1' }],
  ])('4. rejects %s as a source, on save and on read', (_label, value) => {
    expect(saveSummary({ ...summary(), analysisMode: value } as unknown as SavedSummary)).toBe('invalid')
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBeNull()
    storeDocument(2, [{ ...summary(), analysisMode: value }, summary({ analysisMode: 'mock' })])
    const read = readSavedSummaries()
    expect(read.summaries.map((entry) => entry.analysisMode)).toEqual(['mock'])
    expect(read.skipped).toBe(1)
  })

  it('5. does not accept a version-2 entry without a source as if it were a legacy one', () => {
    const { analysisMode: _source, ...missing } = summary({ analysisMode: 'openai' })
    storeDocument(2, [missing])
    expect(readSavedSummaries()).toEqual({ status: 'ok', summaries: [], skipped: 1 })
    expect(saveSummary(missing as SavedSummary)).toBe('invalid')
  })

  it('6. still refuses any other field, in either version', () => {
    storeDocument(2, [{ ...summary({ analysisMode: 'openai' }), model: 'gpt-4.1' }, { ...summary(), requestId: 'abc' }])
    expect(readSavedSummaries().skipped).toBe(2)
    // A source inside a version-1 document is not part of version 1.
    storeDocument(1, [legacyEntry(1, { analysisMode: 'mock' })])
    expect(readSavedSummaries()).toEqual({ status: 'ok', summaries: [], skipped: 1 })
    expect(saveSummary({ ...summary(), model: 'gpt-4.1' } as SavedSummary)).toBe('invalid')
  })

  it('7. keeps the score and rating rules of version 1', () => {
    storeDocument(2, [
      summary({ score: 5.5 }),
      summary({ score: -0.1 }),
      { ...summary(), ratings: { ...summary().ratings, color: 'Great' } },
      summary({ score: null, analysisMode: 'mock' }),
    ])
    const read = readSavedSummaries()
    expect(read.skipped).toBe(3)
    expect(read.summaries.map((entry) => [entry.score, entry.analysisMode])).toEqual([[null, 'mock']])
  })
})

describe('reading and migrating version 1', () => {
  it('8. reads a version-1 document without writing anything, from any page', () => {
    const raw = storeDocument(1, [legacyEntry(1), legacyEntry(2)])
    const setItem = jest.spyOn(Storage.prototype, 'setItem')
    const removeItem = jest.spyOn(Storage.prototype, 'removeItem')
    readSavedSummaries()
    hasSavedSummary('legacy-summary-01')
    expect(setItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe(raw)
  })

  it('9, 10. preserves every value of a legacy entry, null scores included', () => {
    const entries = [legacyEntry(1), legacyEntry(2, { score: null, verdict: 'Consider Alternatives' }), legacyEntry(3, { garmentMode: 'same_garment_views', occasion: 'College' })]
    storeDocument(1, entries)
    const read = readSavedSummaries()
    for (const entry of entries) {
      const found = read.summaries.find((summaryRead) => summaryRead.id === entry.id) as SavedSummary
      expect(withoutSource(found)).toEqual(entry)
      expect(found.analysisMode).toBe('unknown')
    }
    expect(read.summaries.find((entry) => entry.id === 'legacy-summary-02')?.score).toBeNull()
  })

  it.each(['mock', 'openai', 'unknown'] as const)('11-14. saving a new %s summary writes version 2 and keeps every legacy entry, unknown', (mode) => {
    const entries = [legacyEntry(1), legacyEntry(2, { score: null, verdict: 'Consider Alternatives' })]
    storeDocument(1, entries)
    const added = summary({ analysisMode: mode, savedAt: '2026-12-03T10:00:00.000Z' })

    expect(saveSummary(added)).toBe('saved')

    const written = storedDocument()
    expect(written.version).toBe(2)
    expect(written.summaries[0]).toEqual(added)
    expect(written.summaries.slice(1)).toEqual(entries.map((entry) => ({ ...entry, analysisMode: 'unknown' })))
    expect(Object.keys(written.summaries[1]).sort()).toEqual(['analysisMode', 'garmentMode', 'id', 'occasion', 'ratings', 'savedAt', 'score', 'verdict'])
  })

  it('13. stores unknown for a report whose source was missing or not a known mode', () => {
    const missing = buildSavedSummary(FULL, { id: createSummaryId(), occasion: 'Corporate Interview', garmentMode: 'single' })
    const invalid = buildSavedSummary(FULL, { id: createSummaryId(), occasion: 'Corporate Interview', garmentMode: 'single', analysisMode: 'production' as never })
    expect(missing?.analysisMode).toBe('unknown')
    expect(invalid?.analysisMode).toBe('unknown')
  })

  it('15. deleting one legacy summary writes version 2 with the others unchanged and unknown', () => {
    const entries = [legacyEntry(1), legacyEntry(2), legacyEntry(3)]
    storeDocument(1, entries)
    expect(deleteSummary('legacy-summary-02')).toBe(true)
    const written = storedDocument()
    expect(written.version).toBe(2)
    expect(written.summaries).toEqual([entries[0], entries[2]].map((entry) => ({ ...entry, analysisMode: 'unknown' })))
  })

  it('16. a second save of the same report never changes the stored source', () => {
    const mock = summary({ analysisMode: 'mock' })
    expect(saveSummary(mock)).toBe('saved')
    const before = window.localStorage.getItem(SAVED_SUMMARIES_KEY)
    expect(saveSummary({ ...mock, analysisMode: 'openai' })).toBe('duplicate')
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe(before)
    expect(readSavedSummaries().summaries[0].analysisMode).toBe('mock')

    // The same for a legacy entry: it stays unknown.
    storeDocument(1, [legacyEntry(1)])
    expect(saveSummary({ ...legacyEntry(1), analysisMode: 'openai' } as SavedSummary)).toBe('duplicate')
    expect(readSavedSummaries().summaries[0].analysisMode).toBe('unknown')
  })

  it(`17. keeps at most ${MAX_SAVED_SUMMARIES}, newest first, across the migration`, () => {
    const entries = Array.from({ length: MAX_SAVED_SUMMARIES }, (_, index) => legacyEntry(index))
    storeDocument(1, entries)
    const newest = summary({ analysisMode: 'openai', savedAt: '2026-12-03T10:00:00.000Z' })

    expect(saveSummary(newest)).toBe('saved')

    const written = storedDocument()
    expect(written.summaries).toHaveLength(MAX_SAVED_SUMMARIES)
    expect(written.summaries[0]).toEqual(newest)
    // The oldest legacy entry (the largest index) is the one that no longer fits.
    expect(written.summaries.slice(1)).toEqual(entries.slice(0, MAX_SAVED_SUMMARIES - 1).map((entry) => ({ ...entry, analysisMode: 'unknown' })))
  })

  it('18. reads an empty version-1 document, and the first save writes version 2', () => {
    storeDocument(1, [])
    expect(readSavedSummaries()).toEqual({ status: 'ok', summaries: [], skipped: 0 })
    expect(saveSummary(summary({ analysisMode: 'mock' }))).toBe('saved')
    expect(storedDocument().version).toBe(2)
  })

  it('19. follows the existing policy for invalid and duplicate legacy entries: skipped and counted, then not written back by a later change', () => {
    const good = legacyEntry(1)
    storeDocument(1, [good, { ...good }, { id: 'x' }, legacyEntry(2, { verdict: 'Buy now' }), 'text', legacyEntry(3)])
    const read = readSavedSummaries()
    expect(read.summaries.map((entry) => entry.id)).toEqual(['legacy-summary-01', 'legacy-summary-03'])
    expect(read.skipped).toBe(4)

    // As in version 1: the next save writes what was read and validated. The skipped entries are not kept.
    expect(saveSummary(summary({ analysisMode: 'mock', savedAt: '2026-12-03T10:00:00.000Z' }))).toBe('saved')
    expect(storedDocument().summaries.map((entry) => entry.id)).toEqual([expect.any(String), 'legacy-summary-01', 'legacy-summary-03'])
  })

  it('19. still treats a damaged document as unreadable and never saves over it', () => {
    for (const raw of ['{not json', JSON.stringify({ summaries: [] }), JSON.stringify({ version: '1', summaries: [] }), JSON.stringify([legacyEntry(1)])]) {
      window.localStorage.setItem(SAVED_SUMMARIES_KEY, raw)
      expect(readSavedSummaries().status).toBe('unreadable')
      expect(saveSummary(summary())).toBe('unreadable')
      expect(deleteSummary('legacy-summary-01')).toBe(false)
      expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe(raw)
    }
  })

  it('20. never overwrites a document of a newer, unsupported version', () => {
    for (const version of [0, 3, 99]) {
      const raw = storeDocument(version, [summary({ analysisMode: 'mock' })])
      expect(readSavedSummaries()).toEqual({ status: 'unreadable', summaries: [], skipped: 0 })
      expect(saveSummary(summary())).toBe('unreadable')
      expect(deleteSummary('anything')).toBe(false)
      expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe(raw)
    }
  })

  it('21. a failed write reports failure and leaves the version-1 document as it was', () => {
    const raw = storeDocument(1, [legacyEntry(1)])
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Quota exceeded', 'QuotaExceededError') })
    expect(saveSummary(summary({ analysisMode: 'mock' }))).toBe('storage_failed')
    expect(deleteSummary('legacy-summary-01')).toBe(false)
    jest.restoreAllMocks()
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe(raw)
  })

  it('22. turning automatic saving on or off does not migrate stored summaries', () => {
    const raw = storeDocument(1, [legacyEntry(1)])
    expect(setAutoSaveEnabled(true)).toBe(true)
    expect(setAutoSaveEnabled(false)).toBe(true)
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe(raw)
  })

  it('23. clearing removes the version-1 document, as before, and leaves automatic saving alone', () => {
    storeDocument(1, [legacyEntry(1)])
    setAutoSaveEnabled(true)
    expect(clearSavedSummaries()).toBe(true)
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBeNull()
    expect(isAutoSaveEnabled()).toBe(true)
  })
})

describe('version 2 privacy', () => {
  it('24, 25. stores exactly the eight fields, and nothing from the response or the request', () => {
    expect(saveSummary(summary({ analysisMode: 'openai' }))).toBe('saved')
    const raw = window.localStorage.getItem(SAVED_SUMMARIES_KEY) as string
    const written = storedDocument()
    expect(Object.keys(written)).toEqual(['version', 'summaries'])
    expect(Object.keys(written.summaries[0]).sort()).toEqual(['analysisMode', 'garmentMode', 'id', 'occasion', 'ratings', 'savedAt', 'score', 'verdict'])
    for (const dimension of Object.values(FULL.dimensions)) expect(raw).not.toContain(dimension.reason)
    expect(raw).not.toContain(FULL.next_step)
    expect(raw).not.toMatch(/request|provider|model|gpt|prompt|observations|evidence|confidence|shopping|blob:|data:image|base64/i)
  })

  it('26. never takes the source from the report text', () => {
    const mockLooking = { ...FULL, next_step: 'Example result: mock mode. No photo was analysed.', things_to_consider: ['openai live analysis'] }
    expect(buildSavedSummary(mockLooking, { id: createSummaryId(), occasion: 'Corporate Interview', garmentMode: 'single' })?.analysisMode).toBe('unknown')
    expect(buildSavedSummary(mockLooking, { id: createSummaryId(), occasion: 'Corporate Interview', garmentMode: 'single', analysisMode: 'openai' })?.analysisMode).toBe('openai')
  })

  it('27. never recalculates a stored verdict or score, even one that does not match its ratings', () => {
    // Deliberately inconsistent: these ratings would not calculate to this verdict or score.
    const inconsistent = legacyEntry(1, { verdict: 'Highly Recommended', score: 4.9, ratings: { occasion: 'Poor', color: 'Poor', formality: 'Poor', seasonality: 'Poor', style: 'Poor', style_preference_match: 'Poor' } })
    storeDocument(1, [inconsistent])
    expect(withoutSource(readSavedSummaries().summaries[0])).toEqual(inconsistent)
    expect(saveSummary(summary({ analysisMode: 'mock', savedAt: '2026-12-03T10:00:00.000Z' }))).toBe('saved')
    expect(storedDocument().summaries[1]).toEqual({ ...inconsistent, analysisMode: 'unknown' })
  })
})

describe('rollback to an older build (version-1 reader)', () => {
  it('28. an older build reads a version-2 document as unreadable, so it shows nothing rather than guessing', () => {
    storeDocument(2, [summary({ analysisMode: 'mock' })])
    expect(legacyService.readSavedSummaries()).toEqual({ status: 'unreadable', summaries: [], skipped: 0 })
  })

  it('29. an older build refuses ordinary saves and deletes over it; only its explicit clear removes it', () => {
    const raw = storeDocument(2, [summary({ analysisMode: 'mock' }), summary({ analysisMode: 'openai' })])
    const legacySummary = legacyService.buildSavedSummary(FULL, { id: createSummaryId(), occasion: 'Corporate Interview', garmentMode: 'single', now: NOW })
    expect(legacySummary).not.toBeNull()
    expect(legacyService.saveSummary(legacySummary as legacyService.SavedSummary)).toBe('unreadable')
    expect(legacyService.deleteSummary(storedDocument().summaries[0].id as string)).toBe(false)
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe(raw)
    // The older build's "Clear unreadable data", which History asks the user to confirm, does remove it.
    expect(legacyService.clearSavedSummaries()).toBe(true)
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBeNull()
  })
})
