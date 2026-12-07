/**
 * The records a browser evaluation run writes, and the three consolidated
 * reports built from them: `results.json`, `results.csv` and `report.html`.
 *
 * Each case writes its own record as soon as it ends, so a run that stops
 * early still leaves what it did. The consolidated reports are built from
 * those records afterwards. A planned case with no record is reported as not
 * executed; nothing is filled in for it.
 *
 * Three kinds of finding are kept apart everywhere: whether the browser
 * workflow ran (technical), whether the answer is valid and complete
 * (integrity), and whether the advice is good (a human's review, always
 * `pending` here: the runner never writes a human judgment).
 *
 * Pure logic, unit tested with Jest (tests/browser-eval).
 */

import { DIMENSION_DISPLAY } from '@/lib/services/evidenceSummary'
import type { AnalysisMode } from '@/lib/services/analysisProvenance'
import type { AnalysisResult, CompleteAnalysisResult } from '@/types/schema'
import type { BlockAvailability, Check, ExchangeOutcome, ExpectationStatus } from './checks'
import type { RunMode } from './plan'

export const CASE_RECORD_FORMAT = 'verdict-browser-eval-case/1'
export const RUN_RECORD_FORMAT = 'verdict-browser-eval-run/1'
export const REPORT_FORMAT = 'verdict-browser-eval-report/1'

export const UNAVAILABLE = 'unavailable'

export type ExecutionStatus = 'completed' | 'abstained' | 'failed' | 'not_executed'

export interface CaseRecord {
  format: typeof CASE_RECORD_FORMAT
  run_id: string
  case_id: string
  order: number
  started_at: string
  finished_at: string
  inputs: {
    garment_mode: string
    occasion: string
    style_preferences: string[]
    favorite_colors: string[]
    style_dna: false
    comparison_group: string | null
    source: { person: string; garments: string }
    images: Array<{ slot: string; file: string; bytes: number; sha256: string }>
  }
  execution: {
    status: ExecutionStatus
    /** What the API answered, when the request was sent and answered. */
    outcome: ExchangeOutcome | null
    /** The step of the browser workflow that failed, or null. */
    failed_step: string | null
    /** A fixed code or an error class. In a live run never a message, which could quote page text. */
    failure: string | null
    request_count: number
    http_status: number | null
    /** X-Request-Id of the response: random, stored nowhere by the application, useful for finding the server log line. */
    request_id: string | null
    latency_ms: { response: number | null; rendered: number | null }
  }
  provenance: {
    expected: 'mock' | 'openai'
    actual: AnalysisMode | 'none'
    scoring_version: string | null
  }
  /** The validated result exactly as the application accepts it, or null. */
  analysis: AnalysisResult | null
  blocks: BlockAvailability | null
  checks: Check[]
  objective_status: 'pass' | 'fail' | 'not_evaluated'
  expectation: { status: ExpectationStatus; detail: string }
  human_review: { status: 'pending'; expected_behavior: string[]; notes: string | null }
  usage: {
    /** The API response carries no model, token or cost information; these are stated as unavailable, never guessed. */
    model: typeof UNAVAILABLE
    tokens: typeof UNAVAILABLE
    billed_cost: typeof UNAVAILABLE
    /** What the application's spend guard would reserve for this case (an estimate from configured bounds), or null in a mock run. */
    estimated_worst_case_micro_usd: number | null
    spend_guard: 'not_applicable_in_mock_mode' | 'not_refused' | 'refused' | 'unknown'
  }
  screenshot: { file: string | null; reason: string | null }
  browser: { console_errors: number; blocked_requests: string[] }
  /** Why the batch stopped after this case, or null. */
  stop: string | null
}

export interface RunRecord {
  format: typeof RUN_RECORD_FORMAT
  run_id: string
  mode: RunMode
  batch: string
  description: string | null
  manifest_sha256: string
  image_set_sha256: string
  target: string
  expected_provenance: 'mock' | 'openai'
  planned_case_ids: string[]
  comparison_groups: Array<{ group: string; caseIds: string[] }>
  started_at: string
  /** The checkout the runner ran from. In a mock run this is also the application under test. */
  runner_revision: { commit: string; uncommitted_changes: boolean } | typeof UNAVAILABLE
  /** The revision of the application that answered. A deployed target does not expose it. */
  application_revision: { commit: string; uncommitted_changes: boolean } | typeof UNAVAILABLE
  estimate: { model: string; total_micro_usd: number } | null
  authorization: { max_usd: number; expires_on: string; person_sources: string[] } | null
}

export interface StopRecord {
  case_id: string
  reason: string
}

export interface RunSummary {
  planned: number
  executed: number
  completed: number
  abstained: number
  technical_failures: number
  not_executed: number
  responses_with_integrity_findings: number
  provenance: Record<string, number>
  objective_pass: number
  objective_fail: number
  human_review_pending: number
  analysis_requests_sent: number
  stopped: StopRecord | null
}

export interface PairedComparison {
  group: string
  case_ids: string[]
  rows: Array<{ field: string; values: string[]; differs: boolean }>
  note: string
}

export interface ConsolidatedReport {
  format: typeof REPORT_FORMAT
  generated_at: string
  run: RunRecord
  summary: RunSummary
  cases: CaseRecord[]
  comparisons: PairedComparison[]
  limitations: string[]
}

const NOT_EXECUTED = 'not executed'

function complete(record: CaseRecord | undefined): CompleteAnalysisResult | null {
  return record?.analysis && record.analysis.status === 'complete' ? record.analysis : null
}

/** A planned case that left no record: the batch stopped before it, or the runner did. */
export function notExecutedRecord(run: RunRecord, caseId: string, order: number): CaseRecord {
  return {
    format: CASE_RECORD_FORMAT,
    run_id: run.run_id,
    case_id: caseId,
    order,
    started_at: '',
    finished_at: '',
    inputs: { garment_mode: '', occasion: '', style_preferences: [], favorite_colors: [], style_dna: false, comparison_group: null, source: { person: '', garments: '' }, images: [] },
    execution: { status: 'not_executed', outcome: null, failed_step: null, failure: null, request_count: 0, http_status: null, request_id: null, latency_ms: { response: null, rendered: null } },
    provenance: { expected: run.expected_provenance, actual: 'none', scoring_version: null },
    analysis: null,
    blocks: null,
    checks: [],
    objective_status: 'not_evaluated',
    expectation: { status: 'not_comparable', detail: 'The case was not executed.' },
    human_review: { status: 'pending', expected_behavior: [], notes: null },
    usage: { model: UNAVAILABLE, tokens: UNAVAILABLE, billed_cost: UNAVAILABLE, estimated_worst_case_micro_usd: null, spend_guard: run.mode === 'mock' ? 'not_applicable_in_mock_mode' : 'unknown' },
    screenshot: { file: null, reason: 'The case was not executed.' },
    browser: { console_errors: 0, blocked_requests: [] },
    stop: null,
  }
}

export function summarize(run: RunRecord, cases: readonly CaseRecord[], stopped: StopRecord | null): RunSummary {
  const executed = cases.filter((record) => record.execution.status !== 'not_executed')
  const provenance: Record<string, number> = {}
  for (const record of executed) provenance[record.provenance.actual] = (provenance[record.provenance.actual] ?? 0) + 1
  return {
    planned: run.planned_case_ids.length,
    executed: executed.length,
    completed: executed.filter((record) => record.execution.status === 'completed').length,
    abstained: executed.filter((record) => record.execution.status === 'abstained').length,
    technical_failures: executed.filter((record) => record.execution.status === 'failed').length,
    not_executed: cases.length - executed.length,
    responses_with_integrity_findings: executed.filter((record) => record.checks.some((check) => check.category === 'integrity' && check.status === 'fail')).length,
    provenance,
    objective_pass: executed.filter((record) => record.objective_status === 'pass').length,
    objective_fail: executed.filter((record) => record.objective_status === 'fail').length,
    human_review_pending: executed.filter((record) => record.execution.status === 'completed' || record.execution.status === 'abstained').length,
    analysis_requests_sent: executed.reduce((sum, record) => sum + record.execution.request_count, 0),
    stopped,
  }
}

function observedGarments(result: CompleteAnalysisResult | null): string {
  if (!result) return 'no result'
  const observations = result.observations
  if (!observations) return 'observations absent'
  if (observations.availability !== 'available') return 'observations unavailable'
  return observations.images.map((image) => `image ${image.image}: ${image.garment ?? 'not named'} (${image.category}; ${image.colours.dominant.join('/') || 'no dominant colour'}; ${image.pattern})`).join(' | ')
}

/**
 * Cases of one comparison group side by side. Differences are marked so a
 * reviewer can find them; none is a failure, and equal values are not required.
 */
export function buildComparisons(run: RunRecord, cases: readonly CaseRecord[]): PairedComparison[] {
  const byId = new Map(cases.map((record) => [record.case_id, record]))
  return run.comparison_groups.map(({ group, caseIds }) => {
    const records = caseIds.map((id) => byId.get(id))
    const row = (field: string, read: (record: CaseRecord | undefined, result: CompleteAnalysisResult | null) => string) => {
      const values = records.map((record) => read(record, complete(record)))
      return { field, values, differs: new Set(values).size > 1 }
    }
    const rows = [
      row('Execution', (record) => record?.execution.status.replace('_', ' ') ?? NOT_EXECUTED),
      row('Garment mode', (record) => record?.inputs.garment_mode || NOT_EXECUTED),
      row('Garment images', (record) => (record ? String(record.inputs.images.filter((image) => image.slot !== 'person').length) : NOT_EXECUTED)),
      row('Verdict', (_, result) => result?.overall_recommendation ?? 'no verdict'),
      row('Score', (_, result) => (result ? result.verdict_score.toFixed(1) : 'no score')),
      ...DIMENSION_DISPLAY.flatMap((dimension) => [
        row(`${dimension.label}: rating`, (_, result) => result?.dimensions[dimension.key].rating ?? 'none'),
        row(`${dimension.label}: confidence`, (_, result) => result?.dimensions[dimension.key].confidence ?? 'none'),
      ]),
      row('Observed garments', (_, result) => observedGarments(result)),
      row('Views judged to show one garment', (_, result) => result?.observations?.views?.same_garment ?? 'not stated'),
      row('Rating evidence', (record) => record?.blocks?.evidence ?? 'none'),
      row('Consistency flags', (record) => (record?.blocks ? String(record.blocks.consistency_flags) : 'none')),
    ]
    return {
      group,
      case_ids: caseIds,
      rows,
      note: 'Differences are listed for review. The cases are not required to agree, and a difference is not a failure.',
    }
  })
}

export function limitationsOf(run: RunRecord): string[] {
  const common = [
    'Objective checks show that the browser workflow ran and that each answer is valid and internally consistent. They do not show that a rating or an explanation is correct.',
    'Every case is marked as pending human review. The runner writes no human judgment and uses no model output as a reference.',
    'Token usage, the model identifier and the billed cost are not part of the API response and are reported as unavailable. The reservation estimate is what the application spend guard would reserve, from configured token bounds: not a bill, not a guaranteed maximum and not an enforced limit.',
    'One run per case: a single result says nothing about how much the answer varies between runs.',
    'Chromium only, at a desktop viewport.',
  ]
  if (run.mode === 'mock') {
    return [
      'MOCK RUN. The application returned canned example results chosen at random by its mock service. No image was analysed and no model was called. Nothing in this report is evidence about AI quality.',
      'Synthetic drawings were uploaded. They show no real person and no real garment.',
      ...common,
    ]
  }
  return [
    'The analysis mode is read from the X-Verdict-Analysis-Mode header of each response. It names the server path that ran; it does not prove that the model read the photos correctly.',
    'The revision of the deployed application is not exposed to the browser and is reported as unavailable.',
    'A few cases cannot measure accuracy. This run is practical product validation, not a human-reviewed benchmark.',
    ...common,
  ]
}

export function buildReport(run: RunRecord, records: readonly CaseRecord[], stopped: StopRecord | null, generatedAt: string): ConsolidatedReport {
  const byId = new Map(records.map((record) => [record.case_id, record]))
  // Manifest order, whatever order the records were found in.
  const cases = run.planned_case_ids.map((id, index) => byId.get(id) ?? notExecutedRecord(run, id, index + 1))
  return {
    format: REPORT_FORMAT,
    generated_at: generatedAt,
    run,
    summary: summarize(run, cases, stopped),
    cases,
    comparisons: buildComparisons(run, cases),
    limitations: limitationsOf(run),
  }
}

// --- CSV -------------------------------------------------------------------

const CSV_COLUMNS = [
  'case_id',
  'order',
  'comparison_group',
  'occasion',
  'garment_mode',
  'execution_status',
  'api_outcome',
  'analysis_mode',
  'verdict',
  'score',
  ...DIMENSION_DISPLAY.map((dimension) => `rating_${dimension.key}`),
  'latency_response_ms',
  'latency_rendered_ms',
  'analysis_requests',
  'objective_checks',
  'failed_checks',
  'expected_outcome',
  'human_review',
  'estimated_worst_case_usd',
  'billed_cost',
  'tokens',
  'model',
  'screenshot',
] as const

function csvCell(value: string | number | null): string {
  if (value === null) return ''
  let text = String(value)
  // A cell a spreadsheet would read as a formula is written as text.
  if (/^[=+\-@\t\r]/.test(text) && typeof value !== 'number') text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(report: ConsolidatedReport): string {
  const lines = [CSV_COLUMNS.join(',')]
  for (const record of report.cases) {
    const result = complete(record)
    const cells: Array<string | number | null> = [
      record.case_id,
      record.order,
      record.inputs.comparison_group,
      record.inputs.occasion,
      record.inputs.garment_mode,
      record.execution.status,
      record.execution.outcome,
      record.provenance.actual,
      result?.overall_recommendation ?? null,
      result ? result.verdict_score.toFixed(1) : null,
      ...DIMENSION_DISPLAY.map((dimension) => result?.dimensions[dimension.key].rating ?? null),
      record.execution.latency_ms.response,
      record.execution.latency_ms.rendered,
      record.execution.request_count,
      record.objective_status,
      record.checks.filter((check) => check.status === 'fail').map((check) => check.id).join(' '),
      record.expectation.status,
      record.execution.status === 'not_executed' ? null : record.human_review.status,
      record.usage.estimated_worst_case_micro_usd === null ? null : (record.usage.estimated_worst_case_micro_usd / 1_000_000).toFixed(4),
      record.usage.billed_cost,
      record.usage.tokens,
      record.usage.model,
      record.screenshot.file,
    ]
    lines.push(cells.map(csvCell).join(','))
  }
  return `${lines.join('\r\n')}\r\n`
}

// --- HTML ------------------------------------------------------------------

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const STYLE = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 1080px; padding: 32px 24px 64px; font: 15px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1c1f24; background: #fff; }
h1 { font-size: 26px; margin: 0 0 4px; }
h2 { font-size: 20px; margin: 40px 0 12px; padding-top: 16px; border-top: 2px solid #1c1f24; }
h3 { font-size: 17px; margin: 28px 0 8px; }
h4 { font-size: 14px; margin: 18px 0 6px; text-transform: uppercase; letter-spacing: .06em; color: #555c66; }
p { margin: 6px 0; }
.muted { color: #5b626c; }
.banner { margin: 16px 0; padding: 12px 16px; border-radius: 8px; border: 1px solid; font-weight: 600; }
.banner.mock { background: #f4effa; border-color: #a98fd0; }
.banner.live { background: #eef6f0; border-color: #6aa37c; }
.banner.stop { background: #fdf0ee; border-color: #d0796b; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 16px; font-size: 14px; }
th, td { border: 1px solid #d5d9df; padding: 6px 9px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
th { background: #f3f5f7; font-weight: 600; }
td.num, th.num { text-align: right; white-space: nowrap; }
.tag { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 12.5px; font-weight: 600; border: 1px solid; white-space: nowrap; }
.pass { background: #eaf5ec; border-color: #7db48b; color: #1d5a2e; }
.fail { background: #fdecea; border-color: #d98a7f; color: #8a2417; }
.pending { background: #fff6dd; border-color: #d9b655; color: #6f5306; }
.neutral { background: #f0f2f5; border-color: #b9c0c9; color: #3d444d; }
.differs { background: #fff6dd; }
.nw { white-space: nowrap; }
.case { break-before: page; }
.shot { max-width: 100%; border: 1px solid #d5d9df; border-radius: 6px; margin-top: 8px; }
.review { border: 1px dashed #9aa2ad; border-radius: 8px; padding: 10px 14px; margin: 8px 0; }
.review li { margin: 3px 0; }
.blank { display: inline-block; min-width: 280px; border-bottom: 1px solid #7d848e; height: 1.2em; }
ul { margin: 6px 0; padding-left: 22px; }
@media print { body { max-width: none; padding: 0; font-size: 12px; } h2 { break-after: avoid; } .shot { max-height: 230mm; } }
`

function tag(kind: 'pass' | 'fail' | 'pending' | 'neutral', text: string): string {
  return `<span class="tag ${kind}">${esc(text)}</span>`
}

function statusTag(status: string): string {
  if (status === 'pass' || status === 'completed' || status === 'within_accepted_bands') return tag('pass', status.replace(/_/g, ' '))
  if (status === 'fail' || status === 'failed' || status === 'outside_accepted_bands') return tag('fail', status.replace(/_/g, ' '))
  if (status === 'pending') return tag('pending', 'pending human review')
  return tag('neutral', status.replace(/_/g, ' '))
}

function table(headers: string[], rows: string[][], numeric: number[] = []): string {
  const cell = (tagName: 'th' | 'td', value: string, index: number) => `<${tagName}${numeric.includes(index) ? ' class="num"' : ''}>${value}</${tagName}>`
  return `<table><thead><tr>${headers.map((header, index) => cell('th', esc(header), index)).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((value, index) => cell('td', value, index)).join('')}</tr>`).join('')}</tbody></table>`
}

function list(items: readonly string[]): string {
  return items.length === 0 ? '<p class="muted">None.</p>' : `<ul>${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`
}

function ms(value: number | null): string {
  return value === null ? esc(UNAVAILABLE) : `${(value / 1000).toFixed(1)} s`
}

function usd(microUsd: number | null): string {
  return microUsd === null ? 'none (mock)' : `$${(microUsd / 1_000_000).toFixed(4)}`
}

function revision(value: RunRecord['runner_revision']): string {
  return value === UNAVAILABLE ? UNAVAILABLE : `${value.commit}${value.uncommitted_changes ? ' with uncommitted changes' : ''}`
}

function caseSection(record: CaseRecord, run: RunRecord): string {
  const result = complete(record)
  const parts: string[] = [`<section class="case" id="${esc(record.case_id)}"><h3>${esc(record.order)}. ${esc(record.case_id)}</h3>`]

  if (record.execution.status === 'not_executed') {
    parts.push('<p>This case was not executed.</p></section>')
    return parts.join('')
  }

  parts.push(
    table(
      ['Input', 'Value'],
      [
        ['Occasion', esc(record.inputs.occasion)],
        ['Garment mode', esc(record.inputs.garment_mode)],
        ['Images', esc(record.inputs.images.map((image) => `${image.slot}: ${image.file}`).join('; '))],
        ['Image source', esc(`person: ${record.inputs.source.person}; garments: ${record.inputs.source.garments}`)],
        ['Style preferences', esc(record.inputs.style_preferences.join(', ') || 'none')],
        ['Favourite colours', esc(record.inputs.favorite_colors.join(', ') || 'none')],
        ['Style DNA', 'not sent'],
        ['Comparison group', esc(record.inputs.comparison_group ?? 'none')],
      ]
    ),
    '<h4>A. Technical execution</h4>',
    table(
      ['Item', 'Value'],
      [
        ['Status', statusTag(record.execution.status)],
        ['API outcome', esc(record.execution.outcome?.replace(/_/g, ' ') ?? 'no request was answered')],
        ...(record.execution.failed_step ? [['Failed step', esc(`${record.execution.failed_step}${record.execution.failure ? ` (${record.execution.failure})` : ''}`)]] : []),
        ['Analysis requests sent', esc(record.execution.request_count)],
        ['HTTP status', esc(record.execution.http_status ?? UNAVAILABLE)],
        ['Analysis mode (X-Verdict-Analysis-Mode)', `${esc(record.provenance.actual)} ${record.provenance.actual === record.provenance.expected ? tag('pass', 'as expected') : tag('fail', `expected ${record.provenance.expected}`)}`],
        ['Scoring version', esc(record.provenance.scoring_version ?? 'no header')],
        ['Time to response', ms(record.execution.latency_ms.response)],
        ['Time to rendered result', ms(record.execution.latency_ms.rendered)],
        ['Request id', esc(record.execution.request_id ?? UNAVAILABLE)],
        ['Started', esc(record.started_at)],
        ['Browser console errors', esc(record.browser.console_errors)],
        ['Requests blocked by the runner', esc(record.browser.blocked_requests.join('; ') || 'none')],
        ...(record.stop ? [['Batch stopped here', tag('fail', record.stop.replace(/_/g, ' '))]] : []),
      ]
    ),
    `<h4>B. Objective checks ${statusTag(record.objective_status)}</h4>`,
    table(
      ['Check', 'Kind', 'Result', 'Detail'],
      record.checks.map((check) => [esc(check.id.replace(/_/g, ' ')), esc(check.category), statusTag(check.status), esc(check.detail ?? '')])
    )
  )

  if (result) {
    parts.push(
      '<h4>Result</h4>',
      table(
        ['Verdict', 'Score', 'Next step'],
        [[`<strong>${esc(result.overall_recommendation)}</strong>`, esc(`${result.verdict_score.toFixed(1)} of 5`), esc(result.next_step)]]
      ),
      table(
        ['Dimension', 'Weight', 'Rating', 'Confidence', 'Explanation'],
        DIMENSION_DISPLAY.map((dimension) => {
          const value = result.dimensions[dimension.key]
          return [esc(dimension.label), esc(dimension.weightPercent === null ? 'not weighted' : `${dimension.weightPercent}%`), esc(value.rating), esc(value.confidence), value.reason.trim() ? esc(value.reason) : '<span class="muted">No explanation was given.</span>']
        })
      )
    )

    const observations = result.observations
    parts.push('<h4>Garment observations</h4>')
    if (!observations) parts.push('<p class="muted">The response has no observations block.</p>')
    else if (observations.availability !== 'available') parts.push('<p class="muted">Observations are unavailable for this result.</p>')
    else {
      parts.push(
        table(
          ['Image', 'Garment', 'Category', 'Identification', 'Dominant colours', 'Secondary colours', 'Pattern', 'Details', 'Photo limits'],
          observations.images.map((image) => [
            esc(image.image),
            esc(image.garment ?? 'not named'),
            esc(image.category),
            esc(image.identification),
            esc(image.colours.dominant.join(', ') || 'none'),
            esc(image.colours.secondary.join(', ') || 'none'),
            esc(image.pattern),
            esc(image.details.join('; ') || 'none'),
            esc(image.limits.join(', ') || 'none'),
          ])
        )
      )
      if (observations.views) {
        parts.push(`<p>Views: same garment <strong>${esc(observations.views.same_garment)}</strong>${observations.views.differences?.length ? `; differences: ${esc(observations.views.differences.join(', '))}` : ''}${observations.views.conflicts ? `; ${esc(observations.views.conflicts)}` : ''}</p>`)
      }
    }

    if (record.inputs.garment_mode === 'outfit_items') {
      parts.push('<h4>Outfit items</h4>')
      const outfit = result.outfit_components
      if (!outfit || outfit.availability !== 'available') parts.push('<p class="muted">Per-item outfit notes are unavailable for this result.</p>')
      else parts.push(table(['Item', 'Garment type', 'Assessment', 'Note'], outfit.items.map((item) => [esc(item.item), esc(item.garment_type), esc(item.assessment), esc(item.note)])))
    }

    const flags = result.consistency?.flags ?? []
    parts.push(
      '<h4>Things to consider</h4>',
      list(result.things_to_consider.filter((item) => item.trim() !== '')),
      '<h4>Consistency flags</h4>',
      result.consistency === undefined ? '<p class="muted">No consistency block in this result.</p>' : list(flags.map((flag) => `${flag.dimension}: ${flag.code}${flag.detail ? ` (${flag.detail})` : ''}`))
    )
    if (record.blocks) {
      parts.push(
        '<h4>Blocks of the result</h4>',
        table(['Block', 'State'], Object.entries(record.blocks).map(([name, state]) => [esc(name.replace(/_/g, ' ')), esc(String(state).replace(/_/g, ' '))]))
      )
    }
  } else if (record.analysis?.status === 'unable_to_analyze') {
    parts.push('<h4>Result</h4>', `<p><strong>Unable to analyze</strong> (confidence ${esc(record.analysis.confidence)}).</p><p>${esc(record.analysis.reason)}</p><p>${esc(record.analysis.next_step)}</p>`)
  } else {
    parts.push('<h4>Result</h4><p class="muted">No valid result was received for this case.</p>')
  }

  parts.push(
    `<h4>Expected outcome ${statusTag(record.expectation.status)}</h4><p>${esc(record.expectation.detail)}</p>`,
    `<h4>C. Fashion quality ${statusTag('pending')}</h4><div class="review"><p>To be completed by a person. The runner records no judgment here.</p>`,
    record.human_review.expected_behavior.length > 0 ? `<p>What to look for:</p><ul>${record.human_review.expected_behavior.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>` : '',
    record.human_review.notes ? `<p>Notes from the manifest: ${esc(record.human_review.notes)}</p>` : '',
    '<p>Reasonable overall? <span class="blank"></span></p><p>Reviewer notes: <span class="blank"></span></p></div>',
    '<h4>Usage</h4>',
    table(
      ['Item', 'Value'],
      [
        ['Model', esc(record.usage.model)],
        ['Tokens', esc(record.usage.tokens)],
        ['Billed cost', esc(record.usage.billed_cost)],
        ['Reservation estimate (not a bill, not a guaranteed maximum)', esc(usd(record.usage.estimated_worst_case_micro_usd))],
        ['Spend guard', esc(record.usage.spend_guard.replace(/_/g, ' '))],
      ]
    ),
    '<h4>Screenshot</h4>',
    record.screenshot.file
      ? `<p class="muted">The result area only${run.mode === 'mock' ? ' (mock example)' : ''}.</p><img class="shot" src="${esc(record.screenshot.file)}" alt="Result area of ${esc(record.case_id)}">`
      : `<p class="muted">No screenshot: ${esc(record.screenshot.reason ?? 'not captured')}</p>`,
    '</section>'
  )
  return parts.join('')
}

export function toHtml(report: ConsolidatedReport): string {
  const { run, summary, cases, comparisons } = report
  const provenance = Object.entries(summary.provenance).map(([mode, count]) => `${mode}: ${count}`).join(', ') || 'none'
  const banner = run.mode === 'mock'
    ? '<div class="banner mock">MOCK DEMONSTRATION. The application returned canned example results. No image was analysed, no model was called, and nothing here is evidence about AI quality.</div>'
    : '<div class="banner live">LIVE RUN. Results come from the application at the target below. Contains personal evaluation material: keep this folder private.</div>'
  const stopped = summary.stopped ? `<div class="banner stop">The batch stopped after ${esc(summary.stopped.case_id)}: ${esc(summary.stopped.reason.replace(/_/g, ' '))}. Later cases were not executed and nothing was retried.</div>` : ''

  const overview = table(
    ['#', 'Case', 'Occasion', 'Mode', 'Execution', 'Analysis mode', 'Verdict', 'Score', 'Response', 'Objective checks', 'Expected outcome', 'Fashion quality'],
    cases.map((record) => {
      const result = complete(record)
      return [
        esc(record.order),
        `<a class="nw" href="#${esc(record.case_id)}">${esc(record.case_id)}</a>`,
        esc(record.inputs.occasion),
        `<span class="nw">${esc(record.inputs.garment_mode)}</span>`,
        statusTag(record.execution.status),
        esc(record.provenance.actual),
        esc(result?.overall_recommendation ?? (record.analysis?.status === 'unable_to_analyze' ? 'unable to analyze' : 'none')),
        esc(result ? result.verdict_score.toFixed(1) : ''),
        record.execution.status === 'not_executed' ? '' : ms(record.execution.latency_ms.response),
        statusTag(record.objective_status),
        statusTag(record.expectation.status),
        record.execution.status === 'not_executed' ? '' : statusTag('pending'),
      ]
    }),
    [0, 7, 8]
  )

  const ratings = table(
    ['Case', ...DIMENSION_DISPLAY.map((dimension) => dimension.label)],
    cases.map((record) => {
      const result = complete(record)
      return [esc(record.case_id), ...DIMENSION_DISPLAY.map((dimension) => esc(result?.dimensions[dimension.key].rating ?? ''))]
    })
  )

  const comparisonHtml = comparisons.length === 0
    ? '<p class="muted">No comparison group has two or more cases.</p>'
    : comparisons
        .map((comparison) => `<h3>Group ${esc(comparison.group)}</h3><p class="muted">${esc(comparison.note)} Highlighted rows differ.</p>${table(['Field', ...comparison.case_ids], comparison.rows.map((row) => [esc(row.field), ...row.values.map((value) => (row.differs ? `<span class="differs">${esc(value)}</span>` : esc(value)))]))}`)
        .join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Verdict browser evaluation: ${esc(run.batch)} (${esc(run.mode)}) ${esc(run.run_id)}</title>
<style>${STYLE}</style>
</head>
<body>
<h1>Verdict browser evaluation</h1>
<p class="muted">Batch <strong>${esc(run.batch)}</strong> · run ${esc(run.run_id)} · ${esc(run.mode)} · generated ${esc(report.generated_at)}</p>
${run.description ? `<p>${esc(run.description)}</p>` : ''}
${banner}
${stopped}

<h2>Run summary</h2>
${table(
  ['Item', 'Value'],
  [
    ['Cases planned', esc(summary.planned)],
    ['Cases executed', esc(summary.executed)],
    ['Completed with a verdict', esc(summary.completed)],
    ['Abstained (unable to analyze)', esc(summary.abstained)],
    ['Technical failures', esc(summary.technical_failures)],
    ['Not executed', esc(summary.not_executed)],
    ['Responses with an integrity finding (invalid, incomplete or degraded)', esc(summary.responses_with_integrity_findings)],
    ['Analysis mode of the responses', esc(provenance)],
    ['Objective checks', esc(`${summary.objective_pass} case(s) pass, ${summary.objective_fail} case(s) with a failed check`)],
    ['Fashion quality review', esc(`${summary.human_review_pending} case(s) pending human review`)],
    ['Analysis requests sent', esc(summary.analysis_requests_sent)],
    ['Target', esc(run.target)],
    ['Expected analysis mode', esc(run.expected_provenance)],
    ['Application revision', esc(revision(run.application_revision))],
    ['Runner revision', esc(revision(run.runner_revision))],
    ['Started', esc(run.started_at)],
    ['Reservation estimate for the batch (not a bill, not a guaranteed maximum)', esc(run.estimate ? `${usd(run.estimate.total_micro_usd)} with ${run.estimate.model} bounds` : 'none (mock)')],
    ['Authorized spending limit', esc(run.authorization ? `$${run.authorization.max_usd.toFixed(2)} (compared once with the estimate, before the run; nothing enforces it on the server or at the provider)` : 'not applicable (mock)')],
    ['Manifest SHA-256', esc(run.manifest_sha256)],
    ['Image set SHA-256', esc(run.image_set_sha256)],
  ]
)}

<h2>Cases</h2>
${overview}
<h3>Ratings</h3>
${ratings}

<h2>Paired comparison</h2>
${comparisonHtml}

<h2>Case details</h2>
${cases.map((record) => caseSection(record, run)).join('\n')}

<h2>Limitations</h2>
${list(report.limitations)}
</body>
</html>
`
}
