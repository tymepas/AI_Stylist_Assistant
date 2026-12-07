/**
 * Browser evaluation runner: the consolidated reports (JSON, CSV, HTML).
 * Built from case records only; a planned case without a record is reported
 * as not executed, and nothing is filled in for it.
 */

import { describe, expect, it } from '@jest/globals'
import { blockAvailability, compareExpectation, evaluateExchange, overallStatus } from '@/browser-eval/checks'
import type { EvalCase } from '@/browser-eval/manifest'
import { buildReport, CASE_RECORD_FORMAT, RUN_RECORD_FORMAT, toCsv, toHtml, UNAVAILABLE, type CaseRecord, type RunRecord } from '@/browser-eval/report'
import { cases, exchangeFor, responseFixture } from '@/tests/helpers/browserEval'

const [single, views, outfit] = cases()

function run(mode: 'mock' | 'live' = 'mock'): RunRecord {
  return {
    format: RUN_RECORD_FORMAT,
    run_id: '20261207T101500Z-ab12',
    mode,
    batch: 'unit-batch',
    description: null,
    manifest_sha256: 'a'.repeat(64),
    image_set_sha256: 'b'.repeat(64),
    target: mode === 'mock' ? 'http://localhost:3210' : 'https://verdict.example',
    expected_provenance: mode === 'mock' ? 'mock' : 'openai',
    planned_case_ids: ['case-001', 'case-002', 'case-003'],
    comparison_groups: [{ group: 'pair', caseIds: ['case-001', 'case-002'] }],
    started_at: '2026-12-07T10:15:00.000Z',
    runner_revision: { commit: 'c'.repeat(40), uncommitted_changes: false },
    application_revision: mode === 'mock' ? { commit: 'c'.repeat(40), uncommitted_changes: false } : UNAVAILABLE,
    estimate: mode === 'mock' ? null : { model: 'gpt-6.1-terra', total_micro_usd: 116_400 },
    authorization: mode === 'mock' ? null : { max_usd: 0.5, expires_on: '2026-12-31', person_sources: ['owner'] },
  }
}

/** A case record as the runner writes it, from a response fixture answered to `entry`. */
function record(entry: EvalCase, fixtureName: string, mode: 'mock' | 'openai' = 'mock', change: (body: Record<string, unknown>) => Record<string, unknown> = (body) => body): CaseRecord {
  const fixture = responseFixture(fixtureName)
  const fitted: EvalCase = { ...entry, occasion: fixture.request.occasion, mode: fixture.request.garmentMode, garments: entry.garments.slice(0, fixture.request.garmentCount) }
  const abstention = fixture.body.status === 'unable_to_analyze'
  const evaluation = evaluateExchange(fitted, mode, exchangeFor(fitted, change(fixture.body), { analysisMode: mode, scoringVersion: abstention ? null : 'verdict-score/2' }))
  return {
    format: CASE_RECORD_FORMAT,
    run_id: '20261207T101500Z-ab12',
    case_id: entry.id,
    order: entry.order,
    started_at: '2026-12-07T10:15:01.000Z',
    finished_at: '2026-12-07T10:15:09.000Z',
    inputs: { garment_mode: fitted.mode, occasion: fitted.occasion, style_preferences: fitted.stylePreferences, favorite_colors: fitted.favoriteColors, style_dna: false, comparison_group: fitted.comparisonGroup, source: fitted.source, images: [{ slot: 'person', file: fitted.person, bytes: 1, sha256: 'd'.repeat(64) }, ...fitted.garments.map((file, index) => ({ slot: `garment ${index + 1}`, file, bytes: 1, sha256: 'e'.repeat(64) }))] },
    execution: { status: evaluation.outcome === 'complete' ? 'completed' : evaluation.outcome === 'abstained' ? 'abstained' : 'failed', outcome: evaluation.outcome, failed_step: null, failure: null, request_count: 1, http_status: 200, request_id: 'r', latency_ms: { response: 2204, rendered: 2278 } },
    provenance: { expected: mode, actual: evaluation.provenance, scoring_version: abstention ? null : 'verdict-score/2' },
    analysis: evaluation.result,
    blocks: evaluation.result?.status === 'complete' ? blockAvailability(fitted, evaluation.result) : null,
    checks: evaluation.checks,
    objective_status: overallStatus(evaluation.checks),
    expectation: compareExpectation(fitted, evaluation.result),
    human_review: { status: 'pending', expected_behavior: ['Recognize the uploaded garment'], notes: null },
    usage: { model: UNAVAILABLE, tokens: UNAVAILABLE, billed_cost: UNAVAILABLE, estimated_worst_case_micro_usd: mode === 'mock' ? null : 35_200, spend_guard: mode === 'mock' ? 'not_applicable_in_mock_mode' : 'not_refused' },
    screenshot: { file: `screenshots/${String(entry.order).padStart(2, '0')}-${entry.id}.png`, reason: null },
    browser: { console_errors: 0, blocked_requests: [] },
    stop: evaluation.stop,
  }
}

const GENERATED = '2026-12-07T10:16:00.000Z'

describe('the consolidated report', () => {
  const report = buildReport(run(), [record(outfit, 'outfit-items-contributions'), record(single, 'single-garment-full'), record(views, 'unable-to-analyze')], null, GENERATED)

  it('lists every planned case once, in manifest order, whatever order the records arrive in', () => {
    expect(report.cases.map((entry) => [entry.order, entry.case_id, entry.execution.status])).toEqual([
      [1, 'case-001', 'completed'],
      [2, 'case-002', 'abstained'],
      [3, 'case-003', 'completed'],
    ])
  })

  it('counts what happened and leaves every case pending human review', () => {
    expect(report.summary).toEqual({
      planned: 3,
      executed: 3,
      completed: 2,
      abstained: 1,
      technical_failures: 0,
      not_executed: 0,
      responses_with_integrity_findings: 0,
      provenance: { mock: 3 },
      objective_pass: 3,
      objective_fail: 0,
      human_review_pending: 3,
      analysis_requests_sent: 3,
      stopped: null,
    })
    expect(report.cases.every((entry) => entry.human_review.status === 'pending')).toBe(true)
  })

  it('compares the cases of a group side by side and marks differences without judging them', () => {
    expect(report.comparisons).toHaveLength(1)
    const [pair] = report.comparisons
    expect(pair.case_ids).toEqual(['case-001', 'case-002'])
    expect(pair.rows.find((row) => row.field === 'Verdict')).toEqual({ field: 'Verdict', values: ['Highly Recommended', 'no verdict'], differs: true })
    expect(pair.rows.find((row) => row.field === 'Execution')).toEqual({ field: 'Execution', values: ['completed', 'abstained'], differs: true })
    expect(pair.note).toContain('a difference is not a failure')

    const same = buildReport(run(), [record(single, 'single-garment-full'), record({ ...views, garments: views.garments.slice(0, 1) }, 'single-garment-full')], null, GENERATED).comparisons[0]
    expect(same.rows.filter((row) => row.differs)).toEqual([])
  })

  it('reports a stopped batch: the later cases are not executed and nothing is invented for them', () => {
    const stoppedAt = record(single, 'single-garment-full', 'openai', (body) => ({ ...body, verdict_score: 1.1 }))
    expect(stoppedAt.stop).toBe('response_integrity_failure')
    const stopped = buildReport(run('live'), [stoppedAt], { case_id: 'case-001', reason: 'response_integrity_failure' }, GENERATED)
    expect(stopped.summary).toMatchObject({ planned: 3, executed: 1, completed: 0, technical_failures: 1, not_executed: 2, responses_with_integrity_findings: 1, human_review_pending: 0, analysis_requests_sent: 1, stopped: { case_id: 'case-001', reason: 'response_integrity_failure' } })
    expect(stopped.cases.slice(1).map((entry) => [entry.execution.status, entry.analysis, entry.checks, entry.screenshot.file])).toEqual([['not_executed', null, [], null], ['not_executed', null, [], null]])
    expect(toHtml(stopped)).toContain('The batch stopped after case-001: response integrity failure.')
  })

  it('counts a degraded result as an integrity finding, not as a technical failure', () => {
    const degraded = buildReport(run('live'), [record(outfit, 'outfit-items-optional-blocks-unavailable', 'openai')], null, GENERATED)
    expect(degraded.summary).toMatchObject({ completed: 1, technical_failures: 0, responses_with_integrity_findings: 1, objective_fail: 1 })
  })
})

describe('CSV', () => {
  const report = buildReport(run('live'), [record(single, 'single-garment-full', 'openai'), record(views, 'unable-to-analyze', 'openai')], null, GENERATED)
  const lines = toCsv(report).trimEnd().split('\r\n')

  it('has one row per planned case under one header', () => {
    expect(lines).toHaveLength(4)
    expect(lines[0]).toBe(
      'case_id,order,comparison_group,occasion,garment_mode,execution_status,api_outcome,analysis_mode,verdict,score,rating_occasion,rating_formality,rating_style_preference_match,rating_color,rating_seasonality,rating_style,latency_response_ms,latency_rendered_ms,analysis_requests,objective_checks,failed_checks,expected_outcome,human_review,estimated_worst_case_usd,billed_cost,tokens,model,screenshot'
    )
    expect(lines.every((line) => line.split(',').length === lines[0].split(',').length)).toBe(true)
  })

  it('states the verdict, score and six ratings of a completed case and leaves them empty otherwise', () => {
    const completed = lines[1].split(',')
    expect(completed.slice(0, 10)).toEqual(['case-001', '1', 'pair', 'Corporate Interview', 'single', 'completed', 'complete', 'openai', 'Highly Recommended', '4.9'])
    expect(completed.slice(18)).toEqual(['1', 'pass', '', 'no_expectation_supplied', 'pending', '0.0352', 'unavailable', 'unavailable', 'unavailable', 'screenshots/01-case-001.png'])
    expect(lines[2].split(',').slice(5, 16)).toEqual(['abstained', 'abstained', 'openai', '', '', '', '', '', '', '', ''])
    expect(lines[3].split(',').slice(5, 8)).toEqual(['not_executed', '', 'none'])
  })

  it('quotes a cell with a comma and writes a formula-like cell as text', () => {
    const tricky = record(single, 'single-garment-full')
    tricky.inputs.occasion = 'Dinner, Formal'
    tricky.inputs.comparison_group = '=HYPERLINK("x")'
    const row = toCsv(buildReport(run(), [tricky], null, GENERATED)).split('\r\n')[1]
    expect(row).toContain('"Dinner, Formal"')
    expect(row).toContain('"\'=HYPERLINK(""x"")"')
  })
})

describe('HTML', () => {
  it('marks a mock run as a mock demonstration and never as evidence of AI quality', () => {
    const html = toHtml(buildReport(run(), [record(single, 'single-garment-full')], null, GENERATED))
    expect(html).toContain('MOCK DEMONSTRATION.')
    expect(html).toContain('nothing here is evidence about AI quality')
    expect(html).not.toContain('LIVE RUN.')
    expect(toHtml(buildReport(run('live'), [record(single, 'single-garment-full', 'openai')], null, GENERATED))).toContain('LIVE RUN.')
  })

  it('shows the three kinds of finding apart, with fashion quality pending and usage unavailable', () => {
    const html = toHtml(buildReport(run('live'), [record(single, 'single-garment-full', 'openai')], null, GENERATED))
    for (const text of ['A. Technical execution', 'B. Objective checks', 'C. Fashion quality', 'pending human review', 'To be completed by a person.', 'Reservation estimate (not a bill, not a guaranteed maximum)', 'nothing enforces it on the server or at the provider', '$0.0352', 'Paired comparison', 'Limitations', 'screenshots/01-case-001.png']) expect(html).toContain(text)
    expect(html).toMatch(/<td>Billed cost<\/td><td>unavailable<\/td>/)
    expect(html).toMatch(/<td>Application revision<\/td><td>unavailable<\/td>/)
  })

  it('escapes text from a response and loads nothing from another host', () => {
    const hostile = record(single, 'single-garment-full', 'mock', (body) => ({ ...body, next_step: '<script>alert(1)</script><img src="https://example.com/x.png">' }))
    const html = toHtml(buildReport(run(), [hostile], null, GENERATED))
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=&quot;https://example.com/x.png&quot;&gt;')
    expect(html).not.toContain('<script')
    expect(html).not.toMatch(/(src|href)="https?:/)
  })
})
