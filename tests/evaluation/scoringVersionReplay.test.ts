/**
 * Recorded evaluations are replayed under the scoring contract they were made with (Stage 3B-1).
 *
 * Every recording committed before verdict-score/3 names no scoring version and is replayed under
 * verdict-score/2, so its report, and the committed baseline made from it, never change silently.
 * A recording that names verdict-score/3 is replayed under the caps. New recordings name the
 * current version. No network is used.
 */

import { describe, expect, it, jest } from '@jest/globals'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

jest.mock('server-only', () => ({}), { virtual: true })

import { evaluateCase } from '@/evaluation/checks'
import { detailsFromRecording, evaluateRecording, type CurrentVersions } from '@/evaluation/evaluate'
import { DATASETS, datasetPaths, loadCases, loadRecording } from '@/evaluation/load'
import { createRecorder, recordingSchema, scoringVersionOfRecording, UnsupportedRecordingScoringVersionError, type Recording } from '@/evaluation/recording'
import { computeVerdict, computeVerdictV2 } from '@/lib/services/analysisService'
import { CURRENT_SCORING_VERSION } from '@/lib/services/scoringVersion'
import type { Dimensions } from '@/types/schema'

const CURRENT: CurrentVersions = { promptVersion: '000000000000', schemaVersion: 'analysis-output/4' }
const paths = datasetPaths(process.cwd(), 'scenarios-v4')
const cases = loadCases(paths.casesPath)
const recorded = loadRecording(paths.recordingPath)
const asV3: Recording = recordingSchema.parse({ ...recorded, scoring_version: 'verdict-score/3' })

const bandsOf = (recording: Recording) => new Map(detailsFromRecording(recording, cases).filter((detail) => detail.outcome === 'complete').map((detail) => [`${detail.case_id}#${detail.run}`, `${detail.band}|${detail.score}`]))

describe('every committed recording predates verdict-score/3', () => {
  it.each(Object.keys(DATASETS))('%s names no scoring version and is replayed under verdict-score/2', (dataset) => {
    const recording = loadRecording(datasetPaths(process.cwd(), dataset as keyof typeof DATASETS).recordingPath)
    expect(recording.scoring_version).toBeUndefined()
    expect(scoringVersionOfRecording(recording)).toBe('verdict-score/2')
  })
})

describe('replay under the recording\'s own scoring version', () => {
  it('scores a recording without a version exactly as verdict-score/2, and the same outputs under verdict-score/3 with the caps', () => {
    const v2 = bandsOf(recorded)
    const v3 = bandsOf(asV3)
    expect([...v3.keys()]).toEqual([...v2.keys()])
    const changed = [...v2.keys()].filter((key) => v2.get(key) !== v3.get(key))
    // Exactly the outputs whose ratings the caps lower: six runs of three cases in this dataset.
    expect(changed).toHaveLength(6)
    for (const detail of detailsFromRecording(recorded, cases).filter((d) => d.outcome === 'complete')) {
      const key = `${detail.case_id}#${detail.run}`
      const dimensions = detail.dimensions as unknown as Dimensions
      expect(v2.get(key)).toBe(`${computeVerdictV2(dimensions).overall_recommendation}|${computeVerdictV2(dimensions).verdict_score}`)
      expect(v3.get(key)).toBe(`${computeVerdict(dimensions).overall_recommendation}|${computeVerdict(dimensions).verdict_score}`)
    }
  })

  it('passes the verdict-integrity check under each version, and fails it when the versions are mixed', () => {
    const integrity = (recording: Recording, scoringVersion: 'verdict-score/2' | 'verdict-score/3') => {
      const details = detailsFromRecording(recording, cases)
      return cases.map((benchmarkCase) => evaluateCase(benchmarkCase, details.filter((d) => d.case_id === benchmarkCase.id), { scoringVersion }).checks.find((check) => check.check === 'verdict_integrity')!.status)
    }
    expect(integrity(recorded, 'verdict-score/2')).not.toContain('fail')
    expect(integrity(asV3, 'verdict-score/3')).not.toContain('fail')
    // v2 verdicts judged as if they were v3: the capped outputs are caught.
    expect(integrity(recorded, 'verdict-score/3').filter((status) => status === 'fail')).toHaveLength(3)
  })

  it('names the scoring version in the report only when the recording names one, so earlier reports stay byte-identical', () => {
    const before = evaluateRecording(recorded, cases, CURRENT, 'replay')
    const after = evaluateRecording(asV3, cases, CURRENT, 'replay')
    expect('scoring_version' in before.subject).toBe(false)
    expect(after.subject.scoring_version).toBe('verdict-score/3')
    // The application-determinism metric recomputes each verdict under the recording's own version.
    expect(before.metrics.application.verdict_recomputation_matches).toBe(true)
    expect(after.metrics.application.verdict_recomputation_matches).toBe(true)
  })
})

describe('new recordings', () => {
  it('name the current scoring version', () => {
    const recorder = createRecorder({ options: { model: 'gpt-6.1-terra', runs: 1, reasoningEffort: 'low', maxOutputTokens: 4000 } as never, promptVersion: 'bbbbbbbbbbbb', schemaVersion: 'analysis-output/4', cases: [] })
    expect(recorder.recording().scoring_version).toBe(CURRENT_SCORING_VERSION)
  })

  it('refuse a scoring version this code cannot reproduce', () => {
    expect(() => recordingSchema.parse({ ...recorded, scoring_version: 'verdict-score/1' })).toThrow()
    expect(() => recordingSchema.parse({ ...recorded, scoring_version: 'verdict-score/4' })).toThrow()
  })
})

describe('recording scoring versions fail closed', () => {
  const UNKNOWN = ['verdict-score/1', 'verdict-score/4', 'verdict-score/9', '', ' verdict-score/3', 'VERDICT-SCORE/3', 'verdict-score/2,verdict-score/3', null, 3, false, {}]

  it.each(UNKNOWN)('a recording file naming %j is refused when loaded: never defaulted to verdict-score/2', (version) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'verdict-recording-'))
    try {
      const file = path.join(dir, 'recording.json')
      writeFileSync(file, JSON.stringify({ ...recorded, scoring_version: version }))
      expect(() => loadRecording(file)).toThrow()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it.each(UNKNOWN)('scoringVersionOfRecording refuses %j even on data that skipped the schema', (version) => {
    expect(() => scoringVersionOfRecording({ scoring_version: version } as never)).toThrow(UnsupportedRecordingScoringVersionError)
    expect(() => detailsFromRecording({ ...recorded, scoring_version: version } as never, cases)).toThrow(UnsupportedRecordingScoringVersionError)
  })

  it('reads an explicit version exactly, and a missing one as verdict-score/2 (the legacy path only)', () => {
    expect(scoringVersionOfRecording({ scoring_version: 'verdict-score/2' })).toBe('verdict-score/2')
    expect(scoringVersionOfRecording({ scoring_version: 'verdict-score/3' })).toBe('verdict-score/3')
    expect(scoringVersionOfRecording({})).toBe('verdict-score/2')
    expect(scoringVersionOfRecording(recorded)).toBe('verdict-score/2')
  })
})
