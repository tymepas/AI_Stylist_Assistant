/**
 * Block-level validity of a recording (backlog B), as a companion to the
 * evaluation report.
 *
 * Why a companion and not more fields in `verdict-evaluation-report/6`: the
 * committed baselines and the self-test snapshot are compared with freshly
 * produced reports byte for byte, and committed baselines are never rewritten
 * to make room for a new figure. A separate file with its own format leaves
 * every /6 report, every baseline and the regression rules exactly as they
 * were, and gives the new figures a contract of their own.
 *
 * The runs are read with `detailsFromRecording`, the same function the
 * evaluation report uses, so a run is complete, abstained, invalid or withheld
 * here exactly when it is there. Each block is then judged by the production
 * builders (benchmark/blockValidity.ts), the same adapter the live benchmark
 * uses.
 *
 * What this measures: whether the optional blocks of each run survive the
 * application's validation. Not whether they are right: a valid block can
 * still describe the wrong garment. Nothing here calls a model or the network.
 */

import { GARMENT_MODES } from '@/lib/constants/garmentModes'
import type { BenchmarkCase } from '@/benchmark/harness'
import {
  BLOCK_IDS,
  BLOCK_VALIDITY_FAILURE,
  blockSupported,
  measureRunBlocks,
  summarizeBlockValidity,
  type BlockAggregate,
  type BlockId,
  type BlockValiditySummary,
  type RunBlockValidity,
  type RunOutput,
} from '@/benchmark/blockValidity'
import { detailsFromRecording, type EvaluationMode } from './evaluate'
import type { RunDetail } from './metrics'
import { datasetFingerprint, stableStringify, type Recording } from './recording'
import { describeSelection, selectCases, type CaseSelection, type SelectionReport } from './selection'

export const BLOCK_VALIDITY_REPORT_FORMAT = 'verdict-block-validity-report/1'

export interface BlockValidityRun extends RunBlockValidity {
  /** The prompt version this call was sent with, when the recording names it (entries made before that metadata existed do not). */
  prompt_version: string | null
}

export interface BlockValidityReport {
  report_format: typeof BLOCK_VALIDITY_REPORT_FORMAT
  mode: EvaluationMode
  provenance: Recording['provenance']
  /** What may and may not be concluded from this report. */
  interpretation: string
  subject: {
    model: string
    reasoning_effort: string | null
    /** The recording's top-level version: the single-garment prompt. A call in another garment mode has its own, under `runs`. */
    prompt_version: string
    schema_version: string
  }
  /** How many runs were sent with each prompt version, from the recording entries; `unrecorded` for entries without one. */
  entry_prompt_versions: Record<string, number>
  dataset: {
    fingerprint: string
    cases: number
    /** False when the manifest is not the one the recording was made with. Every figure is then about a different manifest. */
    matches_recording: boolean
  }
  selection: SelectionReport
  /** Whether the recording's output schema can carry each block at all. A block it cannot carry is never counted as missing. */
  schema_support: Record<BlockId, boolean>
  summary: BlockValiditySummary
  runs: BlockValidityRun[]
}

const INTERPRETATION: Record<Recording['provenance'], string> = {
  synthetic_fixture:
    'Hand-written fixture outputs. This checks that block validation and its reporting behave as intended. It says nothing about any model.',
  model:
    'Recorded model outputs. Each figure says whether optional blocks survived the application\'s validation for this model, prompt and dataset. It is structural: a valid block is not shown to be correct, grounded or useful, and repeated runs of one case are not independent examples.',
}

function runOutputOf(detail: RunDetail): RunOutput {
  if (detail.outcome === 'withheld') return { outcome: 'withheld' }
  if (detail.outcome === 'error') return { outcome: 'error', error_code: detail.error_code }
  if (detail.outcome === 'unable_to_analyze') return { outcome: 'unable_to_analyze' }
  if (!detail.dimensions) throw new Error(`Run ${detail.case_id}#${detail.run} is complete but has no ratings.`)
  return {
    outcome: 'complete',
    result: {
      dimensions: detail.dimensions,
      ...(detail.observations !== undefined ? { observations: detail.observations } : {}),
      ...(detail.evidence !== undefined ? { evidence: detail.evidence } : {}),
      ...(detail.outfit_components !== undefined ? { outfit_components: detail.outfit_components } : {}),
      ...(detail.shopping_advisor !== undefined ? { shopping_advisor: detail.shopping_advisor } : {}),
    },
  }
}

export function evaluateBlockValidity(recording: Recording, allCases: BenchmarkCase[], mode: EvaluationMode, options: { selection?: CaseSelection } = {}): BlockValidityReport {
  const fingerprint = datasetFingerprint(allCases)
  const cases = selectCases(allCases, options.selection)
  const byId = new Map(cases.map((benchmarkCase) => [benchmarkCase.id, benchmarkCase]))
  const versions = new Map(recording.entries.map((entry) => [`${entry.case_id}#${entry.run}`, entry.prompt_version ?? null]))

  const runs: BlockValidityRun[] = detailsFromRecording(recording, cases).map((detail) => ({
    ...measureRunBlocks(byId.get(detail.case_id) as BenchmarkCase, detail.run, runOutputOf(detail), recording.schema_version),
    prompt_version: versions.get(`${detail.case_id}#${detail.run}`) ?? null,
  }))

  const entryVersions = new Map<string, number>()
  for (const run of runs) entryVersions.set(run.prompt_version ?? 'unrecorded', (entryVersions.get(run.prompt_version ?? 'unrecorded') ?? 0) + 1)

  return {
    report_format: BLOCK_VALIDITY_REPORT_FORMAT,
    mode,
    provenance: recording.provenance,
    interpretation: INTERPRETATION[recording.provenance],
    subject: {
      model: recording.model,
      reasoning_effort: recording.reasoning_effort,
      prompt_version: recording.prompt_version,
      schema_version: recording.schema_version,
    },
    entry_prompt_versions: Object.fromEntries([...entryVersions.keys()].sort().map((key) => [key, entryVersions.get(key) as number])),
    dataset: { fingerprint, cases: allCases.length, matches_recording: fingerprint === recording.dataset_fingerprint },
    selection: describeSelection(options.selection, cases.length),
    schema_support: Object.fromEntries(BLOCK_IDS.map((block) => [block, blockSupported(block, recording.schema_version)])) as Record<BlockId, boolean>,
    summary: summarizeBlockValidity(runs),
    runs,
  }
}

/** Written instead of the report when block validity could not be computed at all. Says so; carries no error text. */
export interface BlockValidityReportFailure {
  report_format: typeof BLOCK_VALIDITY_REPORT_FORMAT
  status: 'measurement_failed'
  detail: string
}

export function isBlockValidityReportFailure(value: BlockValidityReport | BlockValidityReportFailure): value is BlockValidityReportFailure {
  return (value as BlockValidityReportFailure).status === 'measurement_failed'
}

/**
 * The companion report, or an explicit `measurement_failed` marker. The evaluation runner uses this, so a
 * failure in block measurement never loses the evaluation report or its run record, and never produces a
 * companion file that looks complete.
 */
export function evaluateBlockValidityOrFailure(recording: Recording, allCases: BenchmarkCase[], mode: EvaluationMode, options: { selection?: CaseSelection } = {}): BlockValidityReport | BlockValidityReportFailure {
  try {
    return evaluateBlockValidity(recording, allCases, mode, options)
  } catch {
    return { report_format: BLOCK_VALIDITY_REPORT_FORMAT, status: 'measurement_failed', detail: BLOCK_VALIDITY_FAILURE.detail }
  }
}

/** Stable JSON: sorted keys, no timestamps, so two reports of the same input are identical. */
export function serializeBlockValidityReport(report: BlockValidityReport | BlockValidityReportFailure): string {
  return stableStringify(report)
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

const LABEL: Record<BlockId, string> = {
  observations: 'Observations',
  rating_evidence: 'Rating evidence',
  outfit_components: 'Outfit components',
  outfit_contributions: 'Outfit contributions',
  shopping_advisor: 'Shopping Advisor',
}

function share(part: number, whole: number, value: number | null): string {
  return value === null ? `${part} of ${whole} (no figure)` : `${part} of ${whole} (${value})`
}

function unmeasurable(figures: BlockAggregate): string {
  const parts = Object.entries(figures.unmeasurable_runs).filter(([, count]) => count > 0).map(([reason, count]) => `${reason} ${count}`)
  return parts.length === 0 ? '0' : parts.join(', ')
}

function diagnostics(figures: BlockAggregate): string {
  const parts = Object.entries(figures.diagnostics).map(([code, count]) => `\`${code}\` ${count}`)
  return parts.length === 0 ? '-' : parts.join(', ')
}

function blockRows(blocks: Record<BlockId, BlockAggregate>): string[] {
  return BLOCK_IDS.map((block) => {
    const figures = blocks[block]
    const partial = figures.partial_supported ? share(figures.partial_runs ?? 0, figures.eligible_runs, figures.partial_rate ?? null) : 'no partial state'
    return `| ${LABEL[block]} | ${figures.eligible_runs} (${figures.eligible_cases} case(s)) | ${share(figures.available_runs, figures.eligible_runs, figures.available_rate)} | ${partial} | ${share(figures.unavailable_runs, figures.eligible_runs, figures.unavailable_rate)} | ${figures.not_applicable_runs} | ${unmeasurable(figures)} | ${figures.figure_status} | ${diagnostics(figures)} |`
  })
}

const HEADER = [
  '| Block | Eligible runs | Available | Partial | Unavailable | Not applicable | Unmeasurable | Figure | Refusal diagnostics |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
]

/** The report as Markdown. Counts are always shown with their denominators; a rate with no denominator reads "no figure". */
export function renderBlockValidityMarkdown(report: BlockValidityReport | BlockValidityReportFailure): string {
  if (isBlockValidityReportFailure(report)) return ['## Block validity (companion report, backlog B)', '', `MEASUREMENT FAILED. ${report.detail}`, ''].join('\n')
  const { summary } = report
  const lines = [
    '## Block validity (companion report, backlog B)',
    '',
    `Format ${report.report_format}. ${report.interpretation}`,
    '',
    `- Subject: ${report.subject.model}, output schema ${report.subject.schema_version}, top-level prompt ${report.subject.prompt_version}; prompt versions sent: ${Object.entries(report.entry_prompt_versions).map(([version, count]) => `${version} (${count} run(s))`).join(', ') || 'none'}.`,
    `- Dataset ${report.dataset.fingerprint}: ${report.dataset.matches_recording ? 'the manifest is the one the recording was made with' : 'WARNING: the manifest differs from the one this recording was made with'}.${report.selection.partial ? ` Partial: ${report.selection.cases_evaluated} of ${report.dataset.cases} cases.` : ''}`,
    `- Runs: ${summary.runs.attempted} attempted, ${summary.runs.core_valid} core-valid (${summary.runs.complete} complete, ${summary.runs.abstained} abstained), ${summary.runs.core_invalid} core-invalid, ${summary.runs.request_failed} failed, ${summary.runs.output_withheld} withheld; ${summary.cases} distinct case(s). Runs are not cases: repeated runs of one case are not independent examples.`,
    `- Blocks the recording's schema cannot carry (counted as \`unsupported_schema\`, never as missing): ${BLOCK_IDS.filter((block) => !report.schema_support[block]).map((block) => LABEL[block]).join(', ') || 'none'}.`,
    `- A rate is the share of ELIGIBLE runs: runs where the block applies and that produced a complete output the block could be judged on. Figures from fewer than ${summary.min_cases_for_conclusion} distinct cases are marked insufficient_sample. No threshold applies to any of them.`,
    '',
    ...HEADER,
    ...blockRows(summary.blocks),
    '',
  ]
  for (const mode of GARMENT_MODES) {
    const section = summary.by_mode[mode]
    if (section.runs.attempted === 0) continue
    lines.push(`### Garment mode ${mode}: ${section.runs.attempted} run(s) of ${section.cases} case(s)`, '', ...HEADER, ...blockRows(section.blocks), '')
  }
  const refused = report.runs.filter((run) => BLOCK_IDS.some((block) => run.blocks[block].status === 'unavailable' || run.blocks[block].status === 'partial'))
  if (refused.length > 0) {
    lines.push('### Runs with a refused or partial block', '')
    for (const run of refused.slice(0, 50)) {
      const parts = BLOCK_IDS.filter((block) => run.blocks[block].status === 'unavailable' || run.blocks[block].status === 'partial')
        .map((block) => `${LABEL[block]} ${run.blocks[block].status} (${run.blocks[block].diagnostics.join(', ')})`)
      lines.push(`- ${run.case_id} run ${run.run} [${run.garment_mode}${run.prompt_version ? `, prompt ${run.prompt_version}` : ''}]: ${parts.join('; ')}`)
    }
    if (refused.length > 50) lines.push(`- and ${refused.length - 50} more run(s); see the JSON report.`)
    lines.push('')
  }
  return lines.join('\n')
}
