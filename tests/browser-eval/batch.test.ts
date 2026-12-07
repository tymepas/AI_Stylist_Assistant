/**
 * Browser evaluation runner: when a batch stops, and that it stays stopped.
 *
 * These are regression tests of the real orchestration code (browser-eval/batch.ts) with synthetic
 * records, a counting stand-in for the browser workflow and writers that can be made to fail. No
 * browser, no server and no request: "submitted" below counts how often the workflow was started,
 * which is the only place a request could come from.
 *
 * Every scenario is run twice where it matters: in one process (the flag in memory survives) and
 * with a new process per case (Playwright starts a new worker after a failed test, so only what is
 * on disk survives).
 */

import { afterEach, describe, expect, it } from '@jest/globals'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AUTHORIZATION_STEP, executeCase, gate, isCleanRecord, stopReason, type BatchFiles, type BatchState, type CaseExecution } from '@/browser-eval/batch'
import type { Check } from '@/browser-eval/checks'
import type { RunMode } from '@/browser-eval/plan'
import { notExecutedRecord, RUN_RECORD_FORMAT, UNAVAILABLE, type CaseRecord, type RunRecord, type StopRecord } from '@/browser-eval/report'
import { createRunDirectory, readCaseRecords, readRun, readStop, writeCaseRecord, writeStop } from '@/browser-eval/support/runFiles'

const IDS = ['case-001', 'case-002', 'case-003']

function runRecord(mode: RunMode): RunRecord {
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
    planned_case_ids: IDS,
    comparison_groups: [],
    started_at: '2026-12-07T10:15:00.000Z',
    runner_revision: UNAVAILABLE,
    application_revision: UNAVAILABLE,
    estimate: null,
    authorization: null,
  }
}

const check = (category: Check['category'], status: Check['status']): Check => ({ id: `${category}_check`, category, status })

/** What the browser workflow would return for a case, with the stop reason the runner derives from it. */
function outcome(mode: RunMode, caseId: string, options: { checks?: Check[]; exchangeStop?: string | null; failedStep?: string | null; requests?: number } = {}): CaseRecord {
  const checks = options.checks ?? [check('technical', 'pass'), check('integrity', 'pass')]
  const failedStep = options.failedStep ?? null
  const exchangeStop = options.exchangeStop ?? null
  const technicalFailed = checks.some((entry) => entry.category === 'technical' && entry.status === 'fail')
  const base = notExecutedRecord(runRecord(mode), caseId, IDS.indexOf(caseId) + 1)
  return {
    ...base,
    execution: { ...base.execution, status: failedStep || exchangeStop || technicalFailed ? 'failed' : 'completed', failed_step: failedStep, request_count: options.requests ?? 1 },
    checks,
    objective_status: checks.some((entry) => entry.status === 'fail') ? 'fail' : 'pass',
    stop: stopReason({ mode, exchangeStop, failedStep, checks }),
  }
}

/** The files of a run, held in memory, with switches that make a write fail. */
function memoryFiles(mode: RunMode, fail: { record?: (record: CaseRecord) => boolean; stop?: boolean; read?: boolean } = {}) {
  const store = { run: runRecord(mode) as RunRecord | null, records: [] as CaseRecord[], stop: null as StopRecord | null }
  const files: BatchFiles = {
    readRun: () => store.run,
    readCaseRecords: () => {
      if (fail.read) throw new Error('unreadable')
      return [...store.records]
    },
    readStop: () => store.stop,
    writeCaseRecord: (record) => {
      if (fail.record?.(record)) throw new Error('disk full')
      store.records.push(record)
    },
    writeStop: (stop) => {
      if (fail.stop) throw new Error('disk full')
      store.stop = store.stop ?? stop
    },
  }
  return { files, store }
}

/**
 * Runs a whole batch through `executeCase`, as the runner's tests do one after the other. `results`
 * says what the workflow returns per case. Returns which cases were submitted (their workflow was
 * started) and what each execution reported.
 */
async function runBatch(mode: RunMode, files: BatchFiles, results: Record<string, () => CaseRecord>, options: { newProcessPerCase?: boolean } = {}) {
  const submitted: string[] = []
  const executions: CaseExecution[] = []
  let state: BatchState = { stopped: null }
  for (const caseId of IDS) {
    if (options.newProcessPerCase) state = { stopped: null }
    executions.push(
      await executeCase({
        mode,
        plannedIds: IDS,
        caseId,
        files,
        state,
        run: async () => {
          submitted.push(caseId)
          return results[caseId]()
        },
      })
    )
  }
  return { submitted, outcomes: executions.map((execution) => execution.outcome) }
}

const allClean = (mode: RunMode) => Object.fromEntries(IDS.map((id) => [id, () => outcome(mode, id)]))
const PROCESSES = [{ newProcessPerCase: false }, { newProcessPerCase: true }]

describe('a live batch', () => {
  it('runs every case when each one ends cleanly', async () => {
    const { files, store } = memoryFiles('live')
    expect(await runBatch('live', files, allClean('live'))).toEqual({ submitted: IDS, outcomes: ['recorded', 'recorded', 'recorded'] })
    expect(store.records.map((record) => record.case_id)).toEqual(IDS)
    expect(store.stop).toBeNull()
  })

  it.each<[string, Parameters<typeof outcome>[2], string]>([
    ['a failed technical check', { checks: [check('technical', 'fail'), check('integrity', 'pass')] }, 'technical_check_failed'],
    ['a failed response-integrity check', { checks: [check('technical', 'pass'), check('integrity', 'fail')] }, 'integrity_check_failed'],
    ['an authorization that no longer holds before submission', { failedStep: AUTHORIZATION_STEP, requests: 0 }, 'authorization_failure'],
    ['a failed step of the browser workflow', { failedStep: 'capture_result_area' }, 'technical_failure_at_capture_result_area'],
    ['unexpected provenance', { exchangeStop: 'unexpected_analysis_mode' }, 'unexpected_analysis_mode'],
    ['a spend-guard refusal', { exchangeStop: 'spend_guard_or_rate_limit_refusal' }, 'spend_guard_or_rate_limit_refusal'],
    ['a response whose verdict is not the deterministic one', { exchangeStop: 'response_integrity_failure' }, 'response_integrity_failure'],
  ])('stops after %s: the later cases are never submitted', async (_, first, reason) => {
    for (const process of PROCESSES) {
      const { files, store } = memoryFiles('live')
      const batch = await runBatch('live', files, { ...allClean('live'), 'case-001': () => outcome('live', 'case-001', first) }, process)
      expect(batch).toEqual({ submitted: ['case-001'], outcomes: ['recorded', 'skipped', 'skipped'] })
      expect(store.stop).toEqual({ case_id: 'case-001', reason })
      expect(store.records.map((record) => record.case_id)).toEqual(['case-001'])
    }
  })

  it('stops in the middle of a batch too: a clean first case, a failed second, no third', async () => {
    for (const process of PROCESSES) {
      const { files } = memoryFiles('live')
      const batch = await runBatch('live', files, { ...allClean('live'), 'case-002': () => outcome('live', 'case-002', { checks: [check('integrity', 'fail')] }) }, process)
      expect(batch).toEqual({ submitted: ['case-001', 'case-002'], outcomes: ['recorded', 'recorded', 'skipped'] })
    }
  })

  it('stops when the stop file cannot be written: the failed record itself refuses the next case', async () => {
    for (const process of PROCESSES) {
      const { files, store } = memoryFiles('live', { stop: true })
      const batch = await runBatch('live', files, { ...allClean('live'), 'case-001': () => outcome('live', 'case-001', { exchangeStop: 'unexpected_analysis_mode' }) }, process)
      expect(batch).toEqual({ submitted: ['case-001'], outcomes: ['recorded', 'skipped', 'skipped'] })
      // No stop file exists, and the batch is stopped all the same.
      expect(store.stop).toBeNull()
    }
  })

  it('stops when a case cannot be recorded, even a clean one: a live case needs a record of every earlier case', async () => {
    for (const process of PROCESSES) {
      const { files, store } = memoryFiles('live', { record: (record) => record.case_id === 'case-001' })
      const batch = await runBatch('live', files, allClean('live'), process)
      expect(batch).toEqual({ submitted: ['case-001'], outcomes: ['not_recorded', 'skipped', 'skipped'] })
      expect(store.records).toEqual([])
      expect(store.stop).toEqual({ case_id: 'case-001', reason: 'artifact_persistence_failure' })
    }
  })

  it('stops when neither the record nor the stop file can be written', async () => {
    for (const process of PROCESSES) {
      const { files, store } = memoryFiles('live', { record: () => true, stop: true })
      const batch = await runBatch('live', files, allClean('live'), process)
      expect(batch).toEqual({ submitted: ['case-001'], outcomes: ['not_recorded', 'skipped', 'skipped'] })
      expect([store.records, store.stop]).toEqual([[], null])
    }
  })

  it('stops when the workflow itself throws instead of returning a record', async () => {
    for (const process of PROCESSES) {
      const { files, store } = memoryFiles('live')
      const batch = await runBatch('live', files, { ...allClean('live'), 'case-001': () => { throw new Error('unexpected') } }, process)
      expect(batch).toEqual({ submitted: ['case-001'], outcomes: ['not_recorded', 'skipped', 'skipped'] })
      expect(store.stop).toEqual({ case_id: 'case-001', reason: 'runner_error' })
    }
  })

  it('does not start when the run state cannot be read, the run is missing, or the case was already recorded', async () => {
    const state: BatchState = { stopped: null }
    expect(gate('live', IDS, 'case-001', memoryFiles('live', { read: true }).files, state)).toEqual({ run: false, reason: 'the state of the run cannot be read' })

    const missing = memoryFiles('live')
    missing.store.run = null
    expect(gate('live', IDS, 'case-001', missing.files, state)).toEqual({ run: false, reason: 'the run directory holds no run' })

    const recorded = memoryFiles('live')
    recorded.store.records.push(outcome('live', 'case-001'))
    expect(gate('live', IDS, 'case-001', recorded.files, state)).toEqual({ run: false, reason: 'the case already has a record: a case is run once' })
    expect(gate('live', IDS, 'case-002', recorded.files, state)).toEqual({ run: true })
    expect(gate('live', IDS, 'case-003', recorded.files, state)).toEqual({ run: false, reason: 'there is no record of case-002: a case starts only after every earlier case was recorded' })
    expect(gate('live', IDS, 'case-999', recorded.files, state)).toEqual({ run: false, reason: 'the case is not part of the planned batch' })
    expect(gate('live', IDS, 'case-002', recorded.files, { stopped: 'runner_error' })).toEqual({ run: false, reason: 'the batch stopped earlier in this process (runner_error)' })
  })

  it('does not start after an earlier record that is not clean, whatever its stop field says', () => {
    const unclean = memoryFiles('live')
    unclean.store.records.push({ ...outcome('live', 'case-001', { checks: [check('integrity', 'fail')] }), stop: null })
    expect(gate('live', IDS, 'case-002', unclean.files, { stopped: null })).toEqual({ run: false, reason: 'case-001 did not end cleanly' })
    expect(isCleanRecord(outcome('live', 'case-001'))).toBe(true)
    expect(isCleanRecord({ ...outcome('live', 'case-001'), execution: { ...outcome('live', 'case-001').execution, status: 'abstained' } })).toBe(true)
    expect(isCleanRecord(notExecutedRecord(runRecord('live'), 'case-001', 1))).toBe(false)
  })
})

describe('a mock batch', () => {
  it('goes on after a case with a failed check, so a demonstration shows every case', async () => {
    const { files, store } = memoryFiles('mock')
    const batch = await runBatch('mock', files, { ...allClean('mock'), 'case-001': () => outcome('mock', 'case-001', { checks: [check('technical', 'fail'), check('integrity', 'fail')], failedStep: 'upload_personal_photo' }) })
    expect(batch).toEqual({ submitted: IDS, outcomes: ['recorded', 'recorded', 'recorded'] })
    expect(store.stop).toBeNull()
  })

  it('still stops when a response is not what the run expects, and when a case cannot be recorded', async () => {
    for (const process of PROCESSES) {
      const wrongMode = memoryFiles('mock', { stop: true })
      expect(await runBatch('mock', wrongMode.files, { ...allClean('mock'), 'case-001': () => outcome('mock', 'case-001', { exchangeStop: 'unexpected_analysis_mode' }) }, process)).toEqual({ submitted: ['case-001'], outcomes: ['recorded', 'skipped', 'skipped'] })
    }
    for (const process of PROCESSES) {
      // Neither the record nor the stop file can be written: the missing record alone refuses the next case.
      const unrecorded = memoryFiles('mock', { record: (record) => record.case_id === 'case-001', stop: true })
      expect(await runBatch('mock', unrecorded.files, allClean('mock'), process)).toEqual({ submitted: ['case-001'], outcomes: ['not_recorded', 'skipped', 'skipped'] })
    }
  })
})

describe('the stop reason of a case', () => {
  const pass = [check('technical', 'pass'), check('integrity', 'pass'), check('integrity', 'not_applicable')]

  it('is none for a clean case in either mode', () => {
    expect(stopReason({ mode: 'live', exchangeStop: null, failedStep: null, checks: pass })).toBeNull()
    expect(stopReason({ mode: 'mock', exchangeStop: null, failedStep: null, checks: pass })).toBeNull()
  })

  it('in a live run covers every failed step, the authorization recheck and every failed check', () => {
    expect(stopReason({ mode: 'live', exchangeStop: null, failedStep: 'upload_garment_images', checks: [] })).toBe('technical_failure_at_upload_garment_images')
    expect(stopReason({ mode: 'live', exchangeStop: null, failedStep: AUTHORIZATION_STEP, checks: [] })).toBe('authorization_failure')
    expect(stopReason({ mode: 'live', exchangeStop: null, failedStep: null, checks: [...pass, check('technical', 'fail')] })).toBe('technical_check_failed')
    expect(stopReason({ mode: 'live', exchangeStop: null, failedStep: null, checks: [...pass, check('integrity', 'fail')] })).toBe('integrity_check_failed')
    // What the exchange calls for is reported as itself.
    expect(stopReason({ mode: 'live', exchangeStop: 'no_response', failedStep: 'await_response', checks: [check('technical', 'fail')] })).toBe('no_response')
  })

  it('in a mock run is only what the exchange calls for', () => {
    expect(stopReason({ mode: 'mock', exchangeStop: null, failedStep: 'upload_garment_images', checks: [check('technical', 'fail'), check('integrity', 'fail')] })).toBeNull()
    expect(stopReason({ mode: 'mock', exchangeStop: 'unexpected_analysis_mode', failedStep: null, checks: pass })).toBe('unexpected_analysis_mode')
  })
})

describe('with the real files of a run', () => {
  let base: string
  afterEach(() => {
    if (base) rmSync(base, { recursive: true, force: true })
  })

  it('a stopped live batch submits nothing more, from the files on disk alone', async () => {
    base = mkdtempSync(path.join(os.tmpdir(), 'verdict-browser-eval-batch-'))
    const runDir = path.join(base, 'live', '20261207T101500Z-ab12')
    createRunDirectory(runDir, runRecord('live'))
    const files: BatchFiles = {
      readRun: () => readRun(runDir),
      readCaseRecords: () => readCaseRecords(runDir),
      readStop: () => readStop(runDir),
      writeCaseRecord: (record) => writeCaseRecord(runDir, record),
      writeStop: (stop) => writeStop(runDir, stop),
    }
    const batch = await runBatch('live', files, { ...allClean('live'), 'case-002': () => outcome('live', 'case-002', { exchangeStop: 'unexpected_analysis_mode' }) }, { newProcessPerCase: true })
    expect(batch).toEqual({ submitted: ['case-001', 'case-002'], outcomes: ['recorded', 'recorded', 'skipped'] })
    expect(readStop(runDir)).toEqual({ case_id: 'case-002', reason: 'unexpected_analysis_mode' })
    expect(readCaseRecords(runDir).map((record) => [record.case_id, record.stop])).toEqual([['case-001', null], ['case-002', 'unexpected_analysis_mode']])
  })
})
