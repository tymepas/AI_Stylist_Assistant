/**
 * Recordings: model outputs captured once and replayed any number of times.
 *
 * A recording stores, for each case and run, the JSON the model returned (or the
 * error it produced), tied to the model, prompt version, schema version and
 * dataset it was produced with. Replaying it costs nothing and gives the same
 * result every time.
 *
 * Privacy rules enforced here:
 * - A recording never contains images, file names, prompts or credentials.
 * - Model text is stored only for cases whose images are synthetic or publicly
 *   licensed. For photos of real people (`owned`, `approved_volunteer`) the
 *   output is withheld, because model text describes the person in the photo.
 * - The one exception (backlog H1-A3): a `consented_evaluation` case whose
 *   private authorization ledger authorizes retaining its output at the moment
 *   the output arrives (`authorizeRecording`). Without that check, or when it
 *   fails, the output is withheld and is not returned to the run either (the call fails with
 *   `output_not_retained`), so no verdict, score, rating or block detail is derived from it. Such a recording is marked `private_dataset`,
 *   so it can only be replayed with the same dataset's ledger. It never holds a
 *   participant id, an authorization id, a file path or a permission record.
 */

import { z } from 'zod'
import { utf16Max } from '@/lib/services/validation/utf16Length'
import type { RawOpenAIAnalysisResult } from '@/types/openai'
import { REASONING_EFFORTS, SUPPORTED_MODEL_IDS, type NormalizedUsage } from '@/lib/services/openai/modelConfig'
import { fingerprint } from '@/lib/services/openai/promptVersion'
import { CURRENT_SCORING_VERSION, HISTORICAL_SCORING_VERSIONS } from '@/lib/services/scoringVersion'
import type { ReproducibleScoringVersion } from '@/lib/services/analysisService'
import type { AnalyzeFn, BenchmarkCase, PromptVersionsByMode, RunOptions } from '@/benchmark/harness'

export const RECORDING_FORMAT = 'verdict-recording/1'

/** Image sources whose model outputs may be stored. */
export const RECORDABLE_SOURCES: ReadonlyArray<BenchmarkCase['source']> = ['synthetic', 'public_license']

const usageSchema = z
  .object({
    input_tokens: z.number().int().min(0),
    output_tokens: z.number().int().min(0),
    total_tokens: z.number().int().min(0),
    cached_tokens: z.number().int().min(0),
    reasoning_tokens: z.number().int().min(0),
  })
  .strict()

const entrySchema = z
  .object({
    case_id: z.string().regex(/^[a-z0-9_-]{1,40}$/),
    run: z.number().int().min(1).max(5),
    /** `withheld`: the call happened but its output may not be stored (see RECORDABLE_SOURCES). */
    outcome: z.enum(['returned', 'error', 'withheld']),
    /** The model's JSON output exactly as returned, before validation. Present only for `returned`. */
    output: z.unknown().optional(),
    error_code: z.string().regex(/^[a-z_]{1,40}$/).optional(),
    latency_ms: z.number().min(0),
    usage: usageSchema.optional(),
    /**
     * Version of the prompt that was sent for THIS call: the one of the case's garment mode. Additive
     * metadata, optional so that every earlier recording stays valid; absent when the recorder was not
     * told the versions. Each garment mode has its own prompt version, so a recording of several modes
     * cannot be described by the single `prompt_version` of the recording alone.
     */
    prompt_version: z.string().regex(/^[0-9a-f]{12}$/).optional(),
  })
  .strict()

export const recordingSchema = z
  .object({
    format: z.literal(RECORDING_FORMAT),
    /** `synthetic_fixture`: hand-written outputs for testing the harness. `model`: real model outputs. */
    provenance: z.enum(['synthetic_fixture', 'model']),
    model: z.enum(SUPPORTED_MODEL_IDS),
    reasoning_effort: z.enum(REASONING_EFFORTS as [string, ...string[]]).nullable(),
    max_output_tokens: z.number().int().min(1),
    /**
     * Version of the prompt for a single garment image. It names the recording as a whole. The version
     * sent for a call in another garment mode is that entry's own `prompt_version`.
     */
    prompt_version: z.string().regex(/^[0-9a-f]{12}$/),
    schema_version: z.string().regex(/^[a-z-]+\/[0-9.]+$/),
    dataset_fingerprint: z.string().regex(/^[0-9a-f]{12}$/),
    /** Informational only; never part of an evaluation report. */
    recorded_at: z.string().check(utf16Max(40)).optional(),
    /**
     * Set when any case of the run is `consented_evaluation` (backlog H1-A3): the recording may hold model text
     * about privately authorized images, and replaying it needs the same dataset's authorization ledger. Absent
     * from every earlier recording, which therefore reads and fingerprints exactly as before.
     */
    private_dataset: z.object({ dataset: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/) }).strict().optional(),
    /**
     * The scoring contract the recording's verdicts are calculated under (Stage 3B-1). Written into every new
     * recording as the current version. Absent from every recording made before `verdict-score/3` existed: those
     * are replayed under `verdict-score/2`, the rules they were made under, so their reports never change.
     */
    scoring_version: z.enum([...HISTORICAL_SCORING_VERSIONS, CURRENT_SCORING_VERSION]).optional(),
    entries: z.array(entrySchema).max(1000),
  })
  .strict()
  .superRefine((recording, ctx) => {
    const seen = new Set<string>()
    for (const entry of recording.entries) {
      const key = `${entry.case_id}#${entry.run}`
      if (seen.has(key)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate entry ${key}` })
      seen.add(key)
      if (entry.outcome === 'returned' && entry.output === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Entry ${key} has no output` })
      if (entry.outcome !== 'returned' && entry.output !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Entry ${key} must not carry an output` })
      if (entry.outcome === 'error' && !entry.error_code) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Entry ${key} has no error_code` })
    }
  })

export type Recording = z.infer<typeof recordingSchema>

/** Thrown for a recording that names a scoring version this code cannot reproduce. Never defaulted. */
export class UnsupportedRecordingScoringVersionError extends Error {
  constructor() {
    super('The recording names a scoring version this code cannot reproduce.')
    this.name = 'UnsupportedRecordingScoringVersionError'
  }
}

const REPRODUCIBLE_SCORING_VERSIONS: readonly string[] = [...HISTORICAL_SCORING_VERSIONS, CURRENT_SCORING_VERSION]

/**
 * The scoring version a recording's verdicts are replayed under (Stage 3B-1). The ONLY place where a missing
 * version means `verdict-score/2`: a recording without the field was made before `verdict-score/3` existed
 * (legacy compatibility). A version that is present but not exactly one this code reproduces fails closed,
 * even on data that did not go through `recordingSchema`: it is never read as `verdict-score/2`.
 */
export function scoringVersionOfRecording(recording: Pick<Recording, 'scoring_version'>): ReproducibleScoringVersion {
  if (!Object.prototype.hasOwnProperty.call(recording, 'scoring_version')) return 'verdict-score/2'
  const version: unknown = (recording as { scoring_version?: unknown }).scoring_version
  if (typeof version === 'string' && REPRODUCIBLE_SCORING_VERSIONS.includes(version)) return version as ReproducibleScoringVersion
  throw new UnsupportedRecordingScoringVersionError()
}
export type RecordingEntry = Recording['entries'][number]

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value as object).sort().map((key) => [key, sortKeys((value as Record<string, unknown>)[key])]))
  }
  return value
}

/** JSON with object keys sorted at every level, so equal data always serialises identically. */
export function stableStringify(value: unknown): string {
  return `${JSON.stringify(sortKeys(value), null, 2)}\n`
}

/** Identifies a dataset: the cases, their inputs and their expectations, independent of order. */
export function datasetFingerprint(cases: BenchmarkCase[]): string {
  const ordered = [...cases].sort((a, b) => a.id.localeCompare(b.id))
  return fingerprint([JSON.stringify(sortKeys(ordered))])
}

export interface RecordingMeta {
  options: RunOptions
  promptVersion: string
  /**
   * The prompt version of each garment mode the run can send. When given, every entry records the
   * version of its own mode. Optional: without it, entries carry no version, as before.
   */
  promptVersionsByMode?: PromptVersionsByMode
  schemaVersion: string
  cases: BenchmarkCase[]
  recordedAt?: string
  /** The manifest's dataset name; required for a run with `consented_evaluation` cases. */
  dataset?: string
  /**
   * Called when a `consented_evaluation` case returns, before its output is kept: true only if the private ledger
   * authorizes retaining it now. Absent means no consented output is ever kept.
   */
  authorizeRecording?: (caseId: string) => boolean
}

/** Error code of a consented call whose output arrived but may not be kept: only usage and cost survive it. */
export const OUTPUT_NOT_RETAINED = 'output_not_retained'

class OutputNotRetainedError extends Error {
  readonly code = OUTPUT_NOT_RETAINED
  constructor() {
    super('The output of a consented case was discarded: retaining it is not authorized.')
    this.name = 'OutputNotRetainedError'
  }
}

/**
 * The same recording with every returned output of a case that `keep` rejects turned into `withheld` (no output).
 * Used immediately before a consented run's files are written, after the ledger has been read once more.
 */
export function withholdRecording(recording: Recording, keep: (caseId: string) => boolean): Recording {
  return recordingSchema.parse({
    ...recording,
    entries: recording.entries.map((entry) => {
      if (keep(entry.case_id) || entry.outcome !== 'returned') return entry
      const { output: _discarded, ...rest } = entry
      void _discarded
      return { ...rest, outcome: 'withheld' as const }
    }),
  })
}

export interface Recorder {
  /** Wraps an analyze function so every call is captured. The wrapped function behaves identically. */
  wrap: (analyze: AnalyzeFn) => AnalyzeFn
  recording: () => Recording
  /** Consented outputs withheld because their authorization no longer held when they arrived. Counts only. */
  refusedAtRecording: () => number
}

/**
 * Captures the outputs of an analyze function. Used by the live benchmark; the
 * recorder itself makes no calls.
 */
export function createRecorder(meta: RecordingMeta, now: () => number = Date.now): Recorder {
  const sources = new Map(meta.cases.map((benchmarkCase) => [benchmarkCase.id, benchmarkCase.source]))
  const entries: RecordingEntry[] = []
  const consented = meta.cases.some((benchmarkCase) => benchmarkCase.source === 'consented_evaluation')
  if (consented && !meta.dataset) throw new Error('A run with consented_evaluation cases needs the manifest dataset name.')
  let refused = 0
  /** Whether this case's output may be kept, decided at the moment it arrives. */
  const keepOutput = (caseId: string): boolean => {
    const source = sources.get(caseId)
    if (RECORDABLE_SOURCES.includes(source as BenchmarkCase['source'])) return true
    if (source !== 'consented_evaluation') return false
    const allowed = meta.authorizeRecording?.(caseId) === true
    if (!allowed) refused += 1
    return allowed
  }

  const wrap = (analyze: AnalyzeFn): AnalyzeFn => async (input) => {
    const started = now()
    let usage: NormalizedUsage | undefined
    const observed = { ...input, onUsage: (reported: NormalizedUsage) => { usage = reported; input.onUsage(reported) } }
    // The version of the prompt this call is sent with: the one of its garment mode, exactly as the service selects it.
    const sentVersion = meta.promptVersionsByMode?.[input.garmentMode ?? 'single']
    const sent = sentVersion ? { prompt_version: sentVersion } : {}
    let output: RawOpenAIAnalysisResult
    try {
      output = await analyze(observed)
    } catch (error) {
      const code = (error as { code?: unknown })?.code
      entries.push({
        case_id: input.caseId,
        run: input.run,
        outcome: 'error',
        error_code: typeof code === 'string' && /^[a-z_]{1,40}$/.test(code) ? code : 'unexpected',
        latency_ms: now() - started,
        usage,
        ...sent,
      })
      throw error
    }
    const kept = keepOutput(input.caseId)
    entries.push(kept
      ? { case_id: input.caseId, run: input.run, outcome: 'returned', output, latency_ms: now() - started, usage, ...sent }
      : { case_id: input.caseId, run: input.run, outcome: 'withheld', latency_ms: now() - started, usage, ...sent })
    // A consented output that may not be kept is not handed back either: nothing is derived from it. The call's
    // usage was already reported, so its cost is still counted. No retry, no second request. Owned and volunteer
    // outputs are returned exactly as before (their text is withheld from the recording only).
    if (!kept && sources.get(input.caseId) === 'consented_evaluation') throw new OutputNotRetainedError()
    return output
  }

  return {
    wrap,
    refusedAtRecording: () => refused,
    recording: () => recordingSchema.parse({
      format: RECORDING_FORMAT,
      provenance: 'model',
      model: meta.options.model,
      reasoning_effort: meta.options.reasoningEffort,
      max_output_tokens: meta.options.maxOutputTokens,
      prompt_version: meta.promptVersion,
      schema_version: meta.schemaVersion,
      dataset_fingerprint: datasetFingerprint(meta.cases),
      recorded_at: meta.recordedAt,
      ...(consented ? { private_dataset: { dataset: meta.dataset } } : {}),
      scoring_version: CURRENT_SCORING_VERSION,
      entries: [...entries].sort((a, b) => a.case_id.localeCompare(b.case_id) || a.run - b.run),
    }),
  }
}
