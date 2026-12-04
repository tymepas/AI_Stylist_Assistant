import { z } from 'zod'
import { GARMENT_MODES, type GarmentMode } from '@/lib/constants/garmentModes'
import { OCCASION_OPTIONS } from '@/lib/constants/options'
import type { AnalysisMode } from '@/lib/services/analysisProvenance'
import { readStorage, removeStorage, storageReadable, writeStorage } from '@/lib/services/browserStorage'
import { summarizeEvidence } from '@/lib/services/evidenceSummary'
import type { CompleteAnalysisResult, Dimensions, OverallRecommendation, Rating } from '@/types/schema'

/**
 * Saved summaries: an opt-in, local-only record of past decisions.
 *
 * WHAT IS KEPT. A short, fixed-shape summary per decision: a random local id,
 * when it was saved, the occasion (one of the canonical labels), the garment
 * mode, the verdict and score exactly as the application calculated them, the
 * six rating labels, and where the analysis came from (`analysisMode`: the
 * execution mode the server reported for that report, or `unknown`). Nothing else.
 *
 * VERSIONS. Version 2 (written) adds `analysisMode` to version 1 (PR #26).
 * A version-1 document is still read: each valid entry is returned with
 * `analysisMode: 'unknown'`, its other values unchanged, and nothing is written
 * by reading. It is stored as version 2 only when the user next saves or
 * deletes a summary. Any other version is unreadable and never written over.
 *
 * WHAT IS NEVER KEPT. Photos or their data, object URLs, the request, the
 * prompt, the full response, rating explanations, observations, evidence,
 * Style DNA, Shopping Advisor text, or any other free text. Every summary is
 * built field by field from fixed vocabularies, so no model-written text can
 * reach storage.
 *
 * WHERE. This browser's localStorage only. There is no account, no server
 * copy, no sync and no telemetry. Clearing the browser's site data removes it.
 *
 * CONSENT. Automatic saving is off by default and turned on only by the user.
 * Saving one decision by pressing "Save summary" is its own explicit action.
 *
 * Nothing here logs: a summary is personal.
 */

export const SAVED_SUMMARIES_KEY = 'verdict_saved_summaries'
export const AUTO_SAVE_KEY = 'verdict_saved_summaries_auto'
/** The version every write uses. */
export const SAVED_SUMMARIES_VERSION = 2
/** The first stored format (PR #26): read and converted in memory, never written. */
export const LEGACY_SAVED_SUMMARIES_VERSION = 1
export const MAX_SAVED_SUMMARIES = 30

const RATINGS = ['Excellent', 'Good', 'Fair', 'Poor', 'Unable to Evaluate'] as const
const RECOMMENDATIONS = ['Highly Recommended', 'Recommended', 'Consider Alternatives', 'Not Recommended'] as const
/** Exactly the values of AnalysisMode. A summary stores one of these and nothing else about its source. */
const ANALYSIS_MODES = ['mock', 'openai', 'unknown'] as const satisfies readonly AnalysisMode[]
const ratingSchema = z.enum(RATINGS)

export interface SavedSummary {
  /** A random local id. It identifies the summary on this device only. */
  id: string
  /** ISO 8601 time the summary was saved. */
  savedAt: string
  /** One of the canonical occasion labels. */
  occasion: string
  garmentMode: GarmentMode
  verdict: OverallRecommendation
  /** The calculated score, or null when the report showed none (nothing weighted could be evaluated). */
  score: number | null
  ratings: Record<keyof Dimensions, Rating>
  /**
   * Where the analysis came from: the execution mode the server reported for that report
   * (`mock` or `openai`), or `unknown` when it was not reported and for every summary saved
   * before version 2. It names the server path that ran, not whether the analysis was accurate.
   */
  analysisMode: AnalysisMode
}

/** The fields both versions share, with the same rules. */
const SUMMARY_FIELDS = {
  id: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  savedAt: z.string().datetime(),
  occasion: z.string().refine((value) => OCCASION_OPTIONS.includes(value)),
  garmentMode: z.enum(GARMENT_MODES),
  verdict: z.enum(RECOMMENDATIONS),
  score: z.number().finite().min(0).max(5).nullable(),
  ratings: z
    .object({
      occasion: ratingSchema,
      color: ratingSchema,
      formality: ratingSchema,
      seasonality: ratingSchema,
      style: ratingSchema,
      style_preference_match: ratingSchema,
    })
    .strict(),
}

/** Version 2: the eight fields, `analysisMode` required. */
const summarySchema = z.object({ ...SUMMARY_FIELDS, analysisMode: z.enum(ANALYSIS_MODES) }).strict()

/** Version 1: the seven fields, nothing else (an `analysisMode` in a version-1 entry is not valid). */
const legacySummarySchema = z.object(SUMMARY_FIELDS).strict()

/** Any value that is not exactly one of the three modes becomes `unknown`; nothing is inferred. */
export function summaryAnalysisMode(value: unknown): AnalysisMode {
  return (ANALYSIS_MODES as readonly unknown[]).includes(value) ? (value as AnalysisMode) : 'unknown'
}

/** One stored entry of the given version, as a version-2 summary, or null when it is not valid for that version. */
function parseEntry(entry: unknown, version: number): SavedSummary | null {
  if (version === SAVED_SUMMARIES_VERSION) {
    const parsed = summarySchema.safeParse(entry)
    return parsed.success ? (parsed.data as SavedSummary) : null
  }
  const parsed = legacySummarySchema.safeParse(entry)
  // A version-1 summary keeps every value it had; only the source is added, and it is never guessed.
  return parsed.success ? ({ ...(parsed.data as Omit<SavedSummary, 'analysisMode'>), analysisMode: 'unknown' }) : null
}

const documentSchema = z.object({ version: z.number().int(), summaries: z.array(z.unknown()) })

export type SavedSummariesStatus =
  /** Storage works and what was there (possibly nothing) was read. */
  | 'ok'
  /** The browser does not allow this site to store anything. */
  | 'storage_unavailable'
  /** Something was stored but could not be read: damaged, or written by an unsupported version. */
  | 'unreadable'

export interface SavedSummariesRead {
  status: SavedSummariesStatus
  /** Newest first. */
  summaries: SavedSummary[]
  /** Entries that were stored but failed validation and are not shown. */
  skipped: number
}

export function readSavedSummaries(): SavedSummariesRead {
  if (!storageReadable()) return { status: 'storage_unavailable', summaries: [], skipped: 0 }
  const raw = readStorage(SAVED_SUMMARIES_KEY)
  if (raw === null) return { status: 'ok', summaries: [], skipped: 0 }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { status: 'unreadable', summaries: [], skipped: 0 }
  }
  const document = documentSchema.safeParse(parsed)
  // Reading never writes, whatever the version: a version-1 document stays as it is until the user changes it.
  const version = document.success ? document.data.version : null
  if (!document.success || (version !== SAVED_SUMMARIES_VERSION && version !== LEGACY_SAVED_SUMMARIES_VERSION)) {
    return { status: 'unreadable', summaries: [], skipped: 0 }
  }

  const summaries: SavedSummary[] = []
  let skipped = 0
  const seen = new Set<string>()
  for (const entry of document.data.summaries) {
    const summary = parseEntry(entry, document.data.version)
    if (!summary || seen.has(summary.id)) {
      skipped += 1
      continue
    }
    seen.add(summary.id)
    summaries.push(summary)
  }
  summaries.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  return { status: 'ok', summaries: summaries.slice(0, MAX_SAVED_SUMMARIES), skipped }
}

/**
 * Writes a version-2 document. Called only by an explicit change (saving or deleting a summary),
 * with summaries that were read and validated: a version-1 document is converted here, keeping
 * every value of every valid entry. Entries that were skipped on read are not written back, as
 * before version 2.
 */
function writeSummaries(summaries: SavedSummary[]): boolean {
  return writeStorage(SAVED_SUMMARIES_KEY, JSON.stringify({ version: SAVED_SUMMARIES_VERSION, summaries }))
}

export function isAutoSaveEnabled(): boolean {
  return readStorage(AUTO_SAVE_KEY) === 'true'
}

/** False when the browser refused the change. Turning it off keeps existing summaries; they are cleared separately. */
export function setAutoSaveEnabled(enabled: boolean): boolean {
  return enabled ? writeStorage(AUTO_SAVE_KEY, 'true') : removeStorage(AUTO_SAVE_KEY)
}

export function createSummaryId(): string {
  const cryptoApi = typeof globalThis !== 'undefined' ? (globalThis.crypto as Crypto | undefined) : undefined
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

/**
 * Builds the summary of one validated complete result. Returns null when the
 * occasion is not a canonical label or the garment mode is unknown: such a
 * summary is not saved rather than saved with something made up.
 */
export function buildSavedSummary(
  result: CompleteAnalysisResult,
  details: {
    id: string
    occasion: string
    garmentMode: GarmentMode | null
    /** The validated execution mode of this report (A1). Anything missing or not exactly a known mode is stored as `unknown`. */
    analysisMode?: AnalysisMode
    now?: Date
  }
): SavedSummary | null {
  const occasion = result.occasion_context?.occasion ?? details.occasion
  const garmentMode = result.garment_mode ?? details.garmentMode
  if (!OCCASION_OPTIONS.includes(occasion) || !garmentMode) return null
  // The report shows no score when nothing weighted could be evaluated; the summary says the same.
  const score = summarizeEvidence(result.dimensions).level === 'insufficient' ? null : result.verdict_score
  const summary = {
    id: details.id,
    savedAt: (details.now ?? new Date()).toISOString(),
    occasion,
    garmentMode,
    verdict: result.overall_recommendation,
    score,
    ratings: {
      occasion: result.dimensions.occasion.rating,
      color: result.dimensions.color.rating,
      formality: result.dimensions.formality.rating,
      seasonality: result.dimensions.seasonality.rating,
      style: result.dimensions.style.rating,
      style_preference_match: result.dimensions.style_preference_match.rating,
    },
    // From the response that carried this report, never from the report's own content.
    analysisMode: summaryAnalysisMode(details.analysisMode),
  }
  return summarySchema.safeParse(summary).success ? (summary as SavedSummary) : null
}

export type SaveOutcome = 'saved' | 'duplicate' | 'storage_failed' | 'unreadable' | 'invalid'

/**
 * Saves one summary, newest first, keeping at most MAX_SAVED_SUMMARIES. Saving
 * the same id twice is a no-op, so an existing summary's values, its source
 * included, are never changed by a second save. Stored data that could not be
 * read (damaged, or written by an unsupported version of the app) is never
 * overwritten here: the user clears it explicitly in History first.
 */
export function saveSummary(summary: SavedSummary): SaveOutcome {
  if (!summarySchema.safeParse(summary).success) return 'invalid'
  const current = readSavedSummaries()
  if (current.status === 'storage_unavailable') return 'storage_failed'
  if (current.status === 'unreadable') return 'unreadable'
  if (current.summaries.some((entry) => entry.id === summary.id)) return 'duplicate'
  const next = [summary, ...current.summaries].slice(0, MAX_SAVED_SUMMARIES)
  return writeSummaries(next) ? 'saved' : 'storage_failed'
}

export function hasSavedSummary(id: string): boolean {
  return readSavedSummaries().summaries.some((entry) => entry.id === id)
}

/** False when the browser refused the change. */
export function deleteSummary(id: string): boolean {
  const current = readSavedSummaries()
  if (current.status !== 'ok') return false
  return writeSummaries(current.summaries.filter((entry) => entry.id !== id))
}

/** Removes every saved summary (and anything unreadable under the same key). Automatic saving is left as it is. */
export function clearSavedSummaries(): boolean {
  return removeStorage(SAVED_SUMMARIES_KEY)
}
