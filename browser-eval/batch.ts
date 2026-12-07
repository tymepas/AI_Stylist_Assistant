/**
 * When a case of a batch may start, when a batch must stop, and how one case
 * is run and recorded.
 *
 * A batch is a sequence of separate Playwright tests, and Playwright starts a
 * new worker process after a failed test. So "stop the batch" cannot rest on
 * one thing. Three independent mechanisms are used here, and a fourth in the
 * Playwright configuration:
 *
 * 1. POSITIVE EVIDENCE (the gate). A case starts only if every earlier case
 *    of the manifest left a record on disk, and in a live batch only if each
 *    of those records is clean: completed or abstained, no stop reason, no
 *    failed check. A missing record counts against starting. So a case whose
 *    record could not be written, or whose stop file could not be written,
 *    still stops the batch.
 * 2. The stop file (`stop.json`), written when a case calls for a stop.
 * 3. A flag in this process, set before any file is written.
 * 4. In a live run, Playwright itself stops scheduling tests after the first
 *    failed one (`maxFailures: 1` in playwright.browser-eval.config.ts).
 *
 * None of them retries anything, and nothing here submits a request: the
 * browser workflow is passed in as `run`.
 *
 * Pure apart from the file operations it is given; unit tested with Jest
 * (tests/browser-eval/batch.test.ts) with synthetic records and failing
 * writers.
 */

import type { Check } from './checks'
import type { RunMode } from './plan'
import type { CaseRecord, RunRecord, StopRecord } from './report'

/** The file operations of one run directory. Injected so a test can make one fail. */
export interface BatchFiles {
  readRun: () => RunRecord | null
  readCaseRecords: () => CaseRecord[]
  readStop: () => StopRecord | null
  writeCaseRecord: (record: CaseRecord) => void
  writeStop: (stop: StopRecord) => void
}

/** Set as soon as this process knows the batch must stop, before any file is written. */
export interface BatchState {
  stopped: string | null
}

export type GateDecision = { run: true } | { run: false; reason: string }

/** A record after which a live batch may continue. */
export function isCleanRecord(record: CaseRecord): boolean {
  return (record.execution.status === 'completed' || record.execution.status === 'abstained') && record.stop === null && record.objective_status !== 'fail'
}

/**
 * Whether the case `caseId` may start. Fails closed: anything that cannot be
 * read, or is not as expected, is a reason not to start.
 */
export function gate(mode: RunMode, plannedIds: readonly string[], caseId: string, files: Pick<BatchFiles, 'readRun' | 'readCaseRecords' | 'readStop'>, state: BatchState): GateDecision {
  if (state.stopped) return { run: false, reason: `the batch stopped earlier in this process (${state.stopped})` }
  const position = plannedIds.indexOf(caseId)
  if (position === -1) return { run: false, reason: 'the case is not part of the planned batch' }

  let run: RunRecord | null
  let records: CaseRecord[]
  let stop: StopRecord | null
  try {
    run = files.readRun()
    records = files.readCaseRecords()
    stop = files.readStop()
  } catch {
    return { run: false, reason: 'the state of the run cannot be read' }
  }

  if (!run) return { run: false, reason: 'the run directory holds no run' }
  if (stop) return { run: false, reason: `the batch stopped at ${stop.case_id} (${stop.reason})` }
  const byId = new Map(records.map((record) => [record.case_id, record]))
  if (byId.has(caseId)) return { run: false, reason: 'the case already has a record: a case is run once' }
  const stopping = records.find((record) => record.stop !== null)
  if (stopping) return { run: false, reason: `the batch stopped at ${stopping.case_id} (${stopping.stop})` }

  for (const earlier of plannedIds.slice(0, position)) {
    const record = byId.get(earlier)
    // In either mode: an earlier case without a record means recording failed or the order was broken.
    if (!record) return { run: false, reason: `there is no record of ${earlier}: a case starts only after every earlier case was recorded` }
    // A mock demonstration goes on past a case that failed without calling for a stop; a live batch does not.
    if (mode === 'live' && !isCleanRecord(record)) return { run: false, reason: `${earlier} did not end cleanly` }
  }
  return { run: true }
}

/**
 * Why the batch must stop after a case, or null.
 *
 * - In both modes: what the exchange itself calls for (`exchangeStop`: wrong
 *   provenance, a refused or invalid answer, no answer, a request count other
 *   than one).
 * - In a live run also: any failure of the browser workflow, an authorization
 *   that no longer holds, any failed technical check, and any failed
 *   response-integrity check, including a result whose optional blocks came
 *   back unavailable. A mock batch continues past those, so a demonstration
 *   shows every case.
 */
export function stopReason(input: { mode: RunMode; exchangeStop: string | null; failedStep: string | null; checks: readonly Check[] }): string | null {
  if (input.exchangeStop) return input.exchangeStop
  if (input.mode !== 'live') return null
  if (input.failedStep === AUTHORIZATION_STEP) return 'authorization_failure'
  if (input.failedStep) return `technical_failure_at_${input.failedStep}`
  if (input.checks.some((check) => check.category === 'technical' && check.status === 'fail')) return 'technical_check_failed'
  if (input.checks.some((check) => check.category === 'integrity' && check.status === 'fail')) return 'integrity_check_failed'
  return null
}

/** The step of the browser workflow at which a live case rechecks its authorization, immediately before it submits. */
export const AUTHORIZATION_STEP = 'recheck_authorization'

export type CaseExecution =
  | { outcome: 'skipped'; reason: string }
  | { outcome: 'recorded'; record: CaseRecord }
  /** The case ran but its record could not be written. The batch is stopped. */
  | { outcome: 'not_recorded'; reason: 'artifact_persistence_failure' | 'runner_error' }

/**
 * Runs one case if the gate allows it, records it, and stops the batch when
 * the case calls for it or when anything about recording fails. `run` is the
 * browser workflow; it is not called at all when the gate refuses, so a case
 * after a stop is never submitted.
 *
 * Order matters: the in-process flag is set before the stop file is written,
 * and a failed write of either file leaves the batch stopped (by the flag, and
 * for a new process by the missing or unclean record).
 */
export async function executeCase(input: { mode: RunMode; plannedIds: readonly string[]; caseId: string; files: BatchFiles; state: BatchState; run: () => Promise<CaseRecord> }): Promise<CaseExecution> {
  const { mode, plannedIds, caseId, files, state } = input
  const decision = gate(mode, plannedIds, caseId, files, state)
  if (!decision.run) return { outcome: 'skipped', reason: decision.reason }

  const stopWith = (reason: string) => {
    state.stopped = state.stopped ?? reason
    try {
      files.writeStop({ case_id: caseId, reason })
    } catch {
      // The flag above and the gate's reading of the records still stop the batch.
    }
  }

  let record: CaseRecord
  try {
    record = await input.run()
  } catch {
    stopWith('runner_error')
    return { outcome: 'not_recorded', reason: 'runner_error' }
  }

  // Decided before anything is written, so a failed write cannot hide it.
  if (record.stop) state.stopped = state.stopped ?? record.stop

  try {
    files.writeCaseRecord(record)
  } catch {
    stopWith('artifact_persistence_failure')
    return { outcome: 'not_recorded', reason: 'artifact_persistence_failure' }
  }

  if (record.stop) stopWith(record.stop)
  return { outcome: 'recorded', record }
}
