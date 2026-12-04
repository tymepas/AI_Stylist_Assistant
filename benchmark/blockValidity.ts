/**
 * Block-level validity: does each optional analysis block of a run survive the
 * application's own validation, and if not, why not?
 *
 * The benchmark's `valid_output_rate` says whether the CORE output (status plus
 * the six ratings) was valid. It never looks at the optional blocks: a run whose
 * outfit notes were refused as a whole still counts as valid. This module
 * measures those blocks, additively. Nothing here changes `valid_output_rate`,
 * any other existing metric, the verdict or a validator.
 *
 * How a block is judged: by the PRODUCTION builders, called in the order the
 * analysis route calls them and with the context the route passes:
 *
 *   buildVisualEvidence   observations, then rating evidence (which may cite only validated observations)
 *   buildShoppingAdvisor  needs Style DNA; without it the block does not apply
 *   buildOutfitComponents per-item notes and their contributions, checked against the validated observations;
 *                         called only for a multi-image garment mode, as the route does
 *
 * What the builders return is the status. Why a block was refused is read from
 * the structured warning each builder already logs when it drops something
 * (fixed problem codes and schema paths, never model text). No second
 * validation system is implemented here, and the builders are not changed.
 *
 * Developer tooling only: it calls no model and no network service.
 */

import type { RawOpenAIAnalysisResult } from '@/types/openai'
import type { StyleProfile } from '@/types/schema'
import { GARMENT_MODES, type GarmentMode } from '@/lib/constants/garmentModes'
import { buildVisualEvidence } from '@/lib/services/visualEvidenceService'
import { buildOutfitComponents } from '@/lib/services/outfitComponentsService'
import { buildShoppingAdvisor } from '@/lib/services/shoppingAdvisorService'
import { schemaCapabilities } from '@/lib/services/openai/openAIAnalysisSchema'
import { OBSERVATION_PROBLEMS } from '@/lib/services/openai/observationsSchema'
import { EVIDENCE_PROBLEMS } from '@/lib/services/openai/ratingEvidenceSchema'
import { CONTRIBUTION_PROBLEMS } from '@/lib/services/openai/outfitComponentsSchema'
import type { BenchmarkCase } from './harness'

/** Version of the block-validity contract below. Bump it when a field changes meaning. */
export const BLOCK_VALIDITY_FORMAT = 'verdict-block-validity/1'

export const BLOCK_IDS = ['observations', 'rating_evidence', 'outfit_components', 'outfit_contributions', 'shopping_advisor'] as const
export type BlockId = (typeof BLOCK_IDS)[number]

/**
 * Blocks whose production contract has a partial state. Every other block is either
 * usable as a whole or not at all; a partial state is never invented for it.
 */
export const PARTIAL_BLOCKS: ReadonlySet<BlockId> = new Set<BlockId>(['rating_evidence', 'outfit_contributions'])

/** What the production builders made of a block. */
export const BLOCK_STATUSES = ['available', 'partial', 'unavailable', 'not_applicable'] as const
export type BlockStatus = (typeof BLOCK_STATUSES)[number]

/**
 * Why a block that applies to the case could not be judged in this run. None of
 * these counts as a block failure:
 * - `unsupported_schema`: the output schema of the run predates the block.
 * - `abstained`: the model returned `unable_to_analyze`, which carries no blocks by design.
 * - `core_invalid`: the core output failed the production schema (`invalid_response`); nothing was built from it.
 * - `request_failed`: any other error (timeout, refusal by the provider, incomplete response, ...).
 * - `output_withheld`: the call happened but its output may not be stored (photos of real people).
 * - `measurement_error`: this tooling could not judge the blocks of a complete output (a builder threw, or
 *   reported something this adapter does not recognise, such as a problem code outside the validators'
 *   lists). Counted and shown, never a block failure, and never allowed to change the run's core outcome.
 */
export const UNMEASURABLE_REASONS = ['unsupported_schema', 'abstained', 'core_invalid', 'request_failed', 'output_withheld', 'measurement_error'] as const
export type UnmeasurableReason = (typeof UNMEASURABLE_REASONS)[number]

export interface BlockResult {
  status: BlockStatus | 'unmeasurable'
  /** Set exactly when status is `unmeasurable`. */
  reason?: UnmeasurableReason
  /** Refusal diagnostics, sorted. Empty unless the status is `unavailable` or `partial`. See DIAGNOSTICS. */
  diagnostics: string[]
}

/**
 * The diagnostics a refused block can carry. Every one comes from the validation path itself:
 *
 * - `absent`                          the output did not contain the block at all.
 * - `problem.<code>`                  a problem code the production builder logged (observations, evidence,
 *                                     contributions). The codes are the validators' own fixed lists.
 * - `issue_path.<path>`               a schema path the builder logged for a block of the wrong shape, array
 *                                     indices written as `*` (for example `issue_path.*.garment_type`). The
 *                                     production log names the field, not the kind of issue.
 * - `no_detail`                       the builder refused or reduced the block but logged no code and no path.
 *                                     For outfit components this is the item-numbering check, which throws a
 *                                     plain error; for contributions, items that stated none.
 * - `parent.outfit_components_unavailable`  contributions are part of the outfit components; when those are
 *                                     refused, no contribution exists (the route's dependency order).
 */
export const DIAGNOSTIC_PATTERN = /^(absent|no_detail|parent\.outfit_components_unavailable|problem\.[a-z_]{1,40}|issue_path\.[a-z_*.()]{1,120})$/

/** Run-level outcome, as the existing metrics count it. `complete` and `abstained` together are the core-valid runs of `valid_output_rate`. */
export const CORE_OUTCOMES = ['complete', 'abstained', 'core_invalid', 'request_failed', 'output_withheld'] as const
export type CoreOutcome = (typeof CORE_OUTCOMES)[number]

export interface RunBlockValidity {
  case_id: string
  run: number
  garment_mode: GarmentMode
  core: CoreOutcome
  blocks: Record<BlockId, BlockResult>
}

/** The model output of one run, as far as it got. Only the blocks of a complete output are read. */
export type RunOutput =
  | { outcome: 'complete'; result: Pick<Extract<RawOpenAIAnalysisResult, { status: 'complete' }>, 'dimensions' | 'observations' | 'evidence' | 'outfit_components' | 'shopping_advisor'> }
  | { outcome: 'unable_to_analyze' }
  | { outcome: 'error'; error_code?: string }
  | { outcome: 'withheld' }

/** The error code with which a core output that fails the production schema is reported, live and in replay. */
export const CORE_INVALID_ERROR_CODE = 'invalid_response'

/** What the analysis route knows about a request, derived from a benchmark case exactly as the benchmark sends it. */
export interface BlockCaseContext {
  garmentMode: GarmentMode
  garmentCount: number
  /** True when the case sends a Style DNA profile. The manifest accepts only profiles the production validator accepts. */
  hasStyleDna: boolean
  styleProfile: StyleProfile
}

export function blockContextOf(benchmarkCase: BenchmarkCase): BlockCaseContext {
  return {
    garmentMode: benchmarkCase.garment_mode ?? 'single',
    garmentCount: 1 + (benchmarkCase.extra_garments?.length ?? 0),
    hasStyleDna: benchmarkCase.style_dna !== undefined,
    styleProfile: benchmarkCase.style_profile,
  }
}

// ---------------------------------------------------------------------------
// Schema support
// ---------------------------------------------------------------------------

/**
 * The first output schema whose outputs can carry each block. `outfit_components` exists from
 * analysis-output/2; observations and evidence from /3 and contributions from /4, as the
 * production `schemaCapabilities` states. The shopping advisor exists in every version.
 */
const FIRST_SCHEMA: Record<BlockId, number> = { observations: 3, rating_evidence: 3, outfit_components: 2, outfit_contributions: 4, shopping_advisor: 1 }

/** The major number of an `analysis-output/<major>` version, or 0 when it is not one. The same reading as the production schema module. */
export function outputSchemaMajor(version: string): number {
  const match = /^analysis-output\/(\d+)(\.\d+)*$/.exec(version)
  return match === null ? 0 : Number(match[1])
}

export function blockSupported(block: BlockId, schemaVersion: string): boolean {
  // Where the production module already states a capability, it decides.
  const capabilities = schemaCapabilities(schemaVersion)
  if (block === 'observations' || block === 'rating_evidence') return capabilities.visualEvidence
  if (block === 'outfit_contributions') return capabilities.phase4
  return outputSchemaMajor(schemaVersion) >= FIRST_SCHEMA[block]
}

// ---------------------------------------------------------------------------
// Reading the builders' own warnings
// ---------------------------------------------------------------------------

interface BuilderWarning {
  event: string
  validation?: string
  problem_codes: string[]
  issue_paths: string[]
  /** True when the event carried a problem code outside the validator's own list. The run is then not judged. */
  unrecognized_code: boolean
}

/**
 * The builders' warning events, and the problem codes each may carry: exactly the validators' exported
 * lists. The other events carry schema paths only. A code outside its list is never turned into a key.
 */
const BUILDER_EVENTS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['observations_unavailable', new Set<string>(OBSERVATION_PROBLEMS)],
  ['rating_evidence_unavailable', new Set<string>(EVIDENCE_PROBLEMS)],
  ['outfit_contributions_unavailable', new Set<string>(CONTRIBUTION_PROBLEMS)],
  ['outfit_components_unavailable', new Set<string>()],
  ['shopping_advisor_unavailable', new Set<string>()],
])

/**
 * Runs one production builder and collects the warnings it logs.
 *
 * Safety rules, each covered by a test:
 * - Only synchronous builders: a builder that returned a promise would log after the console is
 *   restored, so a promise is refused (and the run counted as `measurement_error`).
 * - The console is replaced only for the duration of `build()` and restored in `finally`, whether the
 *   builder returns or throws. Nothing stays replaced across an await, a run or a case.
 * - The collected warnings live in a list local to this call; nothing is shared between calls.
 * - Only the builders' own events (BUILDER_EVENTS) are captured, and from them only the event name, the
 *   validation label, the problem codes and the schema paths. Every other console line, including
 *   other JSON log events and calls with several arguments, is passed to the original console unchanged.
 * - The override never throws: the safe logger swallows exceptions from the console, so a throw here
 *   would lose a warning silently. Anything unexpected is flagged on the warning instead.
 *
 * Developer tooling only: nothing under app/, lib/ or components/ imports this module.
 */
function withBuilderWarnings<T>(build: () => T): { value: T; warnings: BuilderWarning[] } {
  const original = console.warn
  const warnings: BuilderWarning[] = []
  console.warn = (...args: unknown[]) => {
    const parsed = args.length === 1 && typeof args[0] === 'string' ? parseWarning(args[0]) : null
    if (parsed) warnings.push(parsed)
    else original(...args)
  }
  let value: T
  try {
    value = build()
  } finally {
    console.warn = original
  }
  if (value !== null && typeof value === 'object' && typeof (value as { then?: unknown }).then === 'function') {
    throw new Error('Block validity: a builder returned a promise; only synchronous builders can be measured.')
  }
  return { value, warnings }
}

function parseWarning(line: string): BuilderWarning | null {
  let record: unknown
  try {
    record = JSON.parse(line)
  } catch {
    return null
  }
  if (!record || typeof record !== 'object') return null
  const { event, validation, problem_codes: codes, issue_paths: paths } = record as Record<string, unknown>
  if (typeof event !== 'string') return null
  const known = BUILDER_EVENTS.get(event)
  if (!known) return null
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [])
  const stated = strings(codes)
  return {
    event,
    ...(typeof validation === 'string' ? { validation } : {}),
    problem_codes: stated.filter((code) => known.has(code)),
    issue_paths: strings(paths),
    unrecognized_code: stated.some((code) => !known.has(code)),
  }
}

/**
 * A logged schema path as a diagnostic: array indices become `*`, so the same field of different
 * items counts as one diagnostic; any segment that is not a plain lower-case field name (the logger
 * writes `?` for those) becomes `other`. The schemas involved have no free-form keys, so a path names
 * schema fields only.
 */
function pathDiagnostic(path: string): string {
  if (path === '(root)') return 'issue_path.(root)'
  const segments = path.split('.').slice(0, 6).map((segment) => (/^\d+$/.test(segment) ? '*' : /^[a-z_]{1,40}$/.test(segment) ? segment : 'other'))
  return `issue_path.${segments.join('.')}`
}

function diagnosticsOf(warnings: BuilderWarning[], event: string, absent: boolean): string[] {
  const found = new Set<string>()
  if (absent) found.add('absent')
  for (const warning of warnings.filter((entry) => entry.event === event)) {
    if (warning.unrecognized_code) throw new Error('Block validity: a builder reported a problem code outside its validator\'s list.')
    if (warning.validation === 'absent') found.add('absent')
    for (const code of warning.problem_codes) found.add(`problem.${code}`)
    // A missing block is reported once, as `absent`: its only schema issue is the root.
    for (const path of warning.issue_paths) if (!(absent && path === '(root)')) found.add(pathDiagnostic(path))
  }
  if (found.size === 0) found.add('no_detail')
  const sorted = [...found].sort()
  for (const diagnostic of sorted) if (!DIAGNOSTIC_PATTERN.test(diagnostic)) throw new Error('Block validity: a diagnostic does not have the documented form.')
  return sorted
}

// ---------------------------------------------------------------------------
// One run
// ---------------------------------------------------------------------------

function applies(block: BlockId, context: BlockCaseContext): boolean {
  if (block === 'outfit_components' || block === 'outfit_contributions') return context.garmentMode === 'outfit_items'
  if (block === 'shopping_advisor') return context.hasStyleDna
  return true
}

function coreOf(output: RunOutput): CoreOutcome {
  if (output.outcome === 'complete') return 'complete'
  if (output.outcome === 'unable_to_analyze') return 'abstained'
  if (output.outcome === 'withheld') return 'output_withheld'
  return output.error_code === CORE_INVALID_ERROR_CODE ? 'core_invalid' : 'request_failed'
}

const NOT_APPLICABLE: BlockResult = { status: 'not_applicable', diagnostics: [] }
const judged = (status: BlockStatus, diagnostics: string[] = []): BlockResult => ({ status, diagnostics: status === 'available' || status === 'not_applicable' ? [] : diagnostics })

/**
 * Measures every block of one run. `schemaVersion` is the output schema the run was made
 * with: the recording's for a replay, the current one for a live benchmark run.
 */
export function measureRunBlocks(benchmarkCase: BenchmarkCase, run: number, output: RunOutput, schemaVersion: string): RunBlockValidity {
  const context = blockContextOf(benchmarkCase)
  const core = coreOf(output)
  const blocks = {} as Record<BlockId, BlockResult>

  // A block that does not apply to the case does not apply whatever the run produced.
  const pending = BLOCK_IDS.filter((block) => {
    if (applies(block, context)) return true
    blocks[block] = NOT_APPLICABLE
    return false
  })
  const unmeasurable = (reason: UnmeasurableReason): BlockResult => ({ status: 'unmeasurable', reason, diagnostics: [] })

  if (output.outcome !== 'complete') {
    for (const block of pending) blocks[block] = unmeasurable(core as UnmeasurableReason)
    return { case_id: benchmarkCase.id, run, garment_mode: context.garmentMode, core, blocks }
  }

  for (const block of pending) if (!blockSupported(block, schemaVersion)) blocks[block] = unmeasurable('unsupported_schema')
  try {
    judgeCompleteOutput(output.result, context, blocks)
  } catch {
    // The run's core outcome stays what it is; only the blocks this tooling could not judge are marked, all of them,
    // so that a half-finished judgement is never reported. No error text is kept: it could echo model output.
    for (const block of pending) if (blocks[block]?.reason !== 'unsupported_schema') blocks[block] = unmeasurable('measurement_error')
  }
  for (const block of BLOCK_IDS) if (!blocks[block]) blocks[block] = unmeasurable('measurement_error')
  return { case_id: benchmarkCase.id, run, garment_mode: context.garmentMode, core, blocks }
}

/** Judges the blocks of a complete output in the route's order. Fills in every block not yet set; throws on anything unexpected. */
function judgeCompleteOutput(raw: Extract<RunOutput, { outcome: 'complete' }>['result'], context: BlockCaseContext, blocks: Record<BlockId, BlockResult>): void {
  // 1. Observations and evidence, as the route builds them.
  const visual = withBuilderWarnings(() => buildVisualEvidence({
    rawObservations: raw.observations,
    rawEvidence: raw.evidence,
    dimensions: raw.dimensions,
    garmentMode: context.garmentMode,
    garmentCount: context.garmentCount,
    hasStyleDna: context.hasStyleDna,
    styleProfile: context.styleProfile,
  }))
  if (!blocks.observations) {
    const status = visual.value.observations.availability
    blocks.observations = judged(status, diagnosticsOf(visual.warnings, 'observations_unavailable', raw.observations === undefined))
  }
  if (!blocks.rating_evidence) {
    const status = visual.value.evidence.availability
    blocks.rating_evidence = judged(status, diagnosticsOf(visual.warnings, 'rating_evidence_unavailable', raw.evidence === undefined))
  }

  // 2. The shopping advisor, with the Style DNA condition the route uses.
  if (!blocks.shopping_advisor) {
    const advisor = withBuilderWarnings(() => buildShoppingAdvisor(raw.shopping_advisor, context.hasStyleDna))
    const status = advisor.value.availability
    if (status === 'requires_style_dna') throw new Error('Block validity: the advisor was judged for a case without Style DNA.')
    blocks.shopping_advisor = judged(status, diagnosticsOf(advisor.warnings, 'shopping_advisor_unavailable', raw.shopping_advisor === undefined))
  }

  // 3. Outfit components and their contributions, against the observations validated in step 1.
  if (!blocks.outfit_components || !blocks.outfit_contributions) {
    const outfit = withBuilderWarnings(() => buildOutfitComponents(raw.outfit_components, context.garmentMode, context.garmentCount, undefined, visual.value.observations))
    const components = outfit.value
    if (components.availability === 'not_applicable') throw new Error('Block validity: outfit components were judged for a case outside the outfit mode.')
    if (!blocks.outfit_components) {
      blocks.outfit_components = judged(components.availability, diagnosticsOf(outfit.warnings, 'outfit_components_unavailable', raw.outfit_components === undefined))
    }
    if (!blocks.outfit_contributions) {
      blocks.outfit_contributions = components.availability === 'unavailable'
        ? judged('unavailable', ['parent.outfit_components_unavailable'])
        : judged(components.contributions ?? 'unavailable', diagnosticsOf(outfit.warnings, 'outfit_contributions_unavailable', false))
    }
  }

  for (const block of BLOCK_IDS) {
    if (blocks[block]?.status === 'partial' && !PARTIAL_BLOCKS.has(block)) throw new Error(`Block validity: ${block} has no partial state in production.`)
  }
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

/**
 * Fewest distinct cases behind a rate before it supports any conclusion. The same number as
 * MIN_SAMPLE (evaluation/quality.ts) and MIN_CASES_PER_MODE (harness.ts); a test keeps them equal.
 */
export const MIN_CASES_FOR_CONCLUSION = 10

export type FigureStatus = 'unavailable' | 'insufficient_sample' | 'measured'

export interface BlockAggregate {
  /** Whether the production contract of this block has a partial state. When false, no partial figure exists. */
  partial_supported: boolean
  /** Every run counted here, whatever its outcome. */
  attempted_runs: number
  /** Runs of cases the block does not apply to (outfit blocks outside the outfit mode, the advisor without Style DNA). */
  not_applicable_runs: number
  /** Runs where the block applies but could not be judged, by reason. Never counted as a failure. */
  unmeasurable_runs: Record<UnmeasurableReason, number>
  /** The denominator of every rate below: runs where the block applies and was judged. */
  eligible_runs: number
  /** Distinct cases behind `eligible_runs`. Repeated runs of one case are not independent examples. */
  eligible_cases: number
  available_runs: number
  partial_runs?: number
  unavailable_runs: number
  /** available / eligible; null when nothing was eligible. */
  available_rate: number | null
  /** partial / eligible; only for blocks with a partial state. */
  partial_rate?: number | null
  unavailable_rate: number | null
  /** `unavailable` with no eligible run; `insufficient_sample` with fewer than MIN_CASES_FOR_CONCLUSION eligible cases. */
  figure_status: FigureStatus
  /** Eligible runs carrying each diagnostic. A run counts a diagnostic once. */
  diagnostics: Record<string, number>
}

export interface RunCounts {
  attempted: number
  /** Complete plus abstained: the numerator of `valid_output_rate`. */
  core_valid: number
  complete: number
  abstained: number
  core_invalid: number
  request_failed: number
  output_withheld: number
}

export interface BlockValiditySection {
  runs: RunCounts
  /** Distinct cases among the runs. */
  cases: number
  blocks: Record<BlockId, BlockAggregate>
}

export interface BlockValiditySummary extends BlockValiditySection {
  format: typeof BLOCK_VALIDITY_FORMAT
  min_cases_for_conclusion: number
  by_mode: Record<GarmentMode, BlockValiditySection>
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000
}

function rate(part: number, whole: number): number | null {
  return whole === 0 ? null : round(part / whole)
}

function sortedCounts(counts: Map<string, number>): Record<string, number> {
  return Object.fromEntries([...counts.keys()].sort().map((key) => [key, counts.get(key) as number]))
}

function aggregateBlock(block: BlockId, runs: RunBlockValidity[]): BlockAggregate {
  const unmeasurable = Object.fromEntries(UNMEASURABLE_REASONS.map((reason) => [reason, 0])) as Record<UnmeasurableReason, number>
  let notApplicable = 0
  let available = 0
  let partial = 0
  let unavailable = 0
  const cases = new Set<string>()
  const diagnostics = new Map<string, number>()
  for (const run of runs) {
    const result = run.blocks[block]
    if (result.status === 'not_applicable') { notApplicable += 1; continue }
    if (result.status === 'unmeasurable') { unmeasurable[result.reason as UnmeasurableReason] += 1; continue }
    cases.add(run.case_id)
    if (result.status === 'available') available += 1
    else if (result.status === 'partial') partial += 1
    else unavailable += 1
    for (const diagnostic of new Set(result.diagnostics)) diagnostics.set(diagnostic, (diagnostics.get(diagnostic) ?? 0) + 1)
  }
  const eligible = available + partial + unavailable
  const partialSupported = PARTIAL_BLOCKS.has(block)
  return {
    partial_supported: partialSupported,
    attempted_runs: runs.length,
    not_applicable_runs: notApplicable,
    unmeasurable_runs: unmeasurable,
    eligible_runs: eligible,
    eligible_cases: cases.size,
    available_runs: available,
    ...(partialSupported ? { partial_runs: partial } : {}),
    unavailable_runs: unavailable,
    available_rate: rate(available, eligible),
    ...(partialSupported ? { partial_rate: rate(partial, eligible) } : {}),
    unavailable_rate: rate(unavailable, eligible),
    figure_status: eligible === 0 ? 'unavailable' : cases.size < MIN_CASES_FOR_CONCLUSION ? 'insufficient_sample' : 'measured',
    diagnostics: sortedCounts(diagnostics),
  }
}

function section(runs: RunBlockValidity[]): BlockValiditySection {
  const count = (core: CoreOutcome) => runs.filter((run) => run.core === core).length
  return {
    runs: {
      attempted: runs.length,
      core_valid: count('complete') + count('abstained'),
      complete: count('complete'),
      abstained: count('abstained'),
      core_invalid: count('core_invalid'),
      request_failed: count('request_failed'),
      output_withheld: count('output_withheld'),
    },
    cases: new Set(runs.map((run) => run.case_id)).size,
    blocks: Object.fromEntries(BLOCK_IDS.map((block) => [block, aggregateBlock(block, runs)])) as Record<BlockId, BlockAggregate>,
  }
}

/**
 * What is written in place of a summary when block validity could not be computed at all. It says so
 * explicitly, so a results file or report never looks complete with the block figures silently missing.
 * No error text is kept: it could echo model output.
 */
export interface BlockValidityFailure {
  format: typeof BLOCK_VALIDITY_FORMAT
  status: 'measurement_failed'
  detail: string
}

export const BLOCK_VALIDITY_FAILURE: BlockValidityFailure = {
  format: BLOCK_VALIDITY_FORMAT,
  status: 'measurement_failed',
  detail: 'Block validity could not be computed for this run. No block figure exists; every other figure is unaffected.',
}

export function isBlockValidityFailure(value: BlockValiditySummary | BlockValidityFailure): value is BlockValidityFailure {
  return (value as BlockValidityFailure).status === 'measurement_failed'
}

/** Counts and rates per block, overall and per garment mode. Deterministic: the order of the runs does not matter. */
export function summarizeBlockValidity(runs: RunBlockValidity[]): BlockValiditySummary {
  const ordered = [...runs].sort((a, b) => a.case_id.localeCompare(b.case_id) || a.run - b.run)
  return {
    format: BLOCK_VALIDITY_FORMAT,
    min_cases_for_conclusion: MIN_CASES_FOR_CONCLUSION,
    ...section(ordered),
    by_mode: Object.fromEntries(GARMENT_MODES.map((mode) => [mode, section(ordered.filter((run) => run.garment_mode === mode))])) as Record<GarmentMode, BlockValiditySection>,
  }
}
