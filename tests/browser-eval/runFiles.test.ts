/**
 * Browser evaluation runner: the files of a run. A run directory is never
 * reused, a case is recorded once, and the first stop reason is the one kept.
 */

import { afterEach, describe, expect, it } from '@jest/globals'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { notExecutedRecord, RUN_RECORD_FORMAT, UNAVAILABLE, type RunRecord } from '@/browser-eval/report'
import { createRunDirectory, readCaseRecords, readRun, readStop, runPaths, screenshotFile, writeCaseRecord, writeStop } from '@/browser-eval/support/runFiles'

const run: RunRecord = {
  format: RUN_RECORD_FORMAT,
  run_id: '20261207T101500Z-ab12',
  mode: 'mock',
  batch: 'unit-batch',
  description: null,
  manifest_sha256: 'a'.repeat(64),
  image_set_sha256: 'b'.repeat(64),
  target: 'http://localhost:3210',
  expected_provenance: 'mock',
  planned_case_ids: ['case-001', 'case-002'],
  comparison_groups: [],
  started_at: '2026-12-07T10:15:00.000Z',
  runner_revision: UNAVAILABLE,
  application_revision: UNAVAILABLE,
  estimate: null,
  authorization: null,
}

let base: string
afterEach(() => {
  if (base) rmSync(base, { recursive: true, force: true })
})

function runDir(): string {
  base = mkdtempSync(path.join(os.tmpdir(), 'verdict-browser-eval-run-'))
  return path.join(base, 'mock', run.run_id)
}

describe('run files', () => {
  it('creates a run directory once and refuses to reuse it', () => {
    const directory = runDir()
    createRunDirectory(directory, run)
    expect(readRun(directory)).toEqual(run)
    expect(readdirSync(directory).sort()).toEqual(['cases', 'run.json', 'screenshots'])
    expect(() => createRunDirectory(directory, run)).toThrow('already holds a run')
  })

  it('records a case once and reads the records back in case order', () => {
    const directory = runDir()
    createRunDirectory(directory, run)
    writeCaseRecord(directory, notExecutedRecord(run, 'case-002', 2))
    writeCaseRecord(directory, notExecutedRecord(run, 'case-001', 1))
    expect(readCaseRecords(directory).map((record) => record.case_id)).toEqual(['case-001', 'case-002'])
    expect(() => writeCaseRecord(directory, notExecutedRecord(run, 'case-001', 1))).toThrow()
  })

  it('keeps the first stop reason, which is what makes the later cases skip', () => {
    const directory = runDir()
    createRunDirectory(directory, run)
    expect(readStop(directory)).toBeNull()
    expect(existsSync(runPaths(directory).stop)).toBe(false)
    writeStop(directory, { case_id: 'case-001', reason: 'unexpected_analysis_mode' })
    writeStop(directory, { case_id: 'case-002', reason: 'http_error' })
    expect(readStop(directory)).toEqual({ case_id: 'case-001', reason: 'unexpected_analysis_mode' })
  })

  it('names a screenshot after its case, inside the run directory', () => {
    const directory = runDir()
    expect(screenshotFile(directory, 3, 'case-003')).toEqual({ absolute: path.join(directory, 'screenshots/03-case-003.png'), relative: 'screenshots/03-case-003.png' })
    expect(readCaseRecords(directory)).toEqual([])
    expect(readRun(directory)).toBeNull()
  })
})
