/**
 * Report file names (backlog B review): a replay of a recording made for another manifest is isolated
 * with `-recording-<recording fingerprint>`; every other run keeps its name exactly.
 */

import { describe, expect, it, jest } from '@jest/globals'
import { existsSync } from 'node:fs'
import path from 'node:path'

jest.mock('server-only', () => ({}), { virtual: true })

import { evaluateRecording, type EvaluationMode, type EvaluationReport } from '@/evaluation/evaluate'
import { DATASETS, datasetPaths, loadCases, loadRecording, type DatasetId } from '@/evaluation/load'
import { assessBaselineUpdate } from '@/evaluation/regression'
import { recordingFingerprint, reportArtifacts, reportStem } from '@/evaluation/reportName'
import { type Recording } from '@/evaluation/recording'
import { ANALYSIS_OUTPUT_SCHEMA_VERSION } from '@/lib/services/openai/openAIAnalysisSchema'

const ROOT = process.cwd()

/** The stem as the runner wrote it before this change. */
function legacyStem(mode: EvaluationMode, report: Pick<EvaluationReport, 'subject' | 'dataset' | 'selection'>): string {
  return `${mode}-${report.subject.model}-${report.subject.prompt_version}-${report.dataset.fingerprint}${report.selection.partial ? '-partial' : ''}`
}

function evaluate(id: DatasetId, mode: EvaluationMode, change: (recording: Recording) => Recording = (recording) => recording, selection?: { caseIds: string[] }) {
  const paths = datasetPaths(ROOT, id)
  const cases = loadCases(paths.casesPath)
  const recording = change(loadRecording(paths.recordingPath))
  const report = evaluateRecording(recording, cases, { promptVersion: recording.prompt_version, schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION }, mode, selection ? { selection } : {})
  return { cases, recording, report }
}

/** Another recording of the same dataset: same top-level prompt and model, different content, made for another manifest. */
const otherRecording = (recording: Recording, fingerprint = 'aaaaaaaaaaaa'): Recording => ({ ...recording, dataset_fingerprint: fingerprint, entries: recording.entries.slice(1) })

describe('report file names', () => {
  it('keeps the name of every mock and committed-dataset run exactly as before', () => {
    for (const id of Object.keys(DATASETS) as DatasetId[]) {
      const { recording, report } = evaluate(id, 'mock')
      expect(report.dataset.matches_recording).toBe(true)
      expect(reportStem('mock', report, recording)).toBe(legacyStem('mock', report))
      // Even a (hypothetical) mismatched mock run keeps its name: only replays are isolated.
      const mismatched = evaluate(id, 'mock', (value) => otherRecording(value))
      expect(reportStem('mock', mismatched.report, mismatched.recording)).toBe(legacyStem('mock', mismatched.report))
    }
  })

  it('keeps the name of every matching replay, complete or partial, exactly as before', () => {
    const { recording, report, cases } = evaluate('scenarios-v4', 'replay')
    expect(reportStem('replay', report, recording)).toBe(legacyStem('replay', report))
    const partial = evaluate('scenarios-v4', 'replay', undefined, { caseIds: [cases[0].id] })
    expect(partial.report.selection.partial).toBe(true)
    expect(reportStem('replay', partial.report, partial.recording)).toBe(legacyStem('replay', partial.report))
  })

  it('isolates a mismatched replay from the matching replay of the same manifest (the Case C collision)', () => {
    const matching = evaluate('scenarios-v4', 'replay')
    const mismatched = evaluate('scenarios-v4', 'replay', (value) => otherRecording(value))
    // Every part of the old stem is the same for the two runs: that was the collision.
    expect(legacyStem('replay', mismatched.report)).toBe(legacyStem('replay', matching.report))
    const fingerprint = recordingFingerprint(mismatched.recording)
    expect(fingerprint).toMatch(/^[0-9a-f]{12}$/)
    expect(fingerprint).not.toBe(mismatched.report.dataset.fingerprint)
    expect(reportStem('replay', mismatched.report, mismatched.recording)).toBe(`${legacyStem('replay', matching.report)}-recording-${fingerprint}`)
    expect(reportStem('replay', mismatched.report, mismatched.recording)).not.toBe(reportStem('replay', matching.report, matching.recording))
    // Two different mismatched recordings do not collide with each other either.
    const another = evaluate('scenarios-v4', 'replay', (value) => ({ ...otherRecording(value, 'bbbbbbbbbbbb'), entries: value.entries.slice(2) }))
    expect(reportStem('replay', another.report, another.recording)).not.toBe(reportStem('replay', mismatched.report, mismatched.recording))
    // A partial mismatched replay keeps the existing `-partial` ending.
    const partial = evaluate('scenarios-v4', 'replay', (value) => otherRecording(value), { caseIds: [matching.cases[0].id] })
    expect(reportStem('replay', partial.report, partial.recording)).toBe(`${legacyStem('replay', matching.report)}-recording-${fingerprint}-partial`)
  })

  it('gives the same recording the same name every time, whatever the key order of its file', () => {
    const { recording, report } = evaluate('scenarios-v4', 'replay', (value) => otherRecording(value))
    const reverseKeys = (value: unknown): unknown => Array.isArray(value)
      ? value.map(reverseKeys)
      : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).reverse().map((key) => [key, reverseKeys((value as Record<string, unknown>)[key])])) : value
    const reordered = reverseKeys(JSON.parse(JSON.stringify(recording))) as Recording
    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(recording))
    expect(recordingFingerprint(reordered)).toBe(recordingFingerprint(recording))
    expect(reportStem('replay', report, reordered)).toBe(reportStem('replay', report, recording))
    expect(reportStem('replay', report, recording)).not.toMatch(/\d{4}-\d{2}-\d{2}|T\d{2}/)
  })

  it('names all three artefacts of a run from the one stem', () => {
    const stem = 'replay-gpt-6.1-terra-5a46417ea17e-9c63f139b81e-recording-0123456789ab'
    const files = reportArtifacts(stem)
    const base = path.join('evaluation', 'reports', stem)
    expect(files).toEqual({ report: `${base}.json`, markdown: `${base}.md`, blocks: `${base}.blocks.json` })
  })

  it('does not replace the mismatch statement or the baseline rule', () => {
    const { recording, report } = evaluate('scenarios-v4', 'replay', (value) => otherRecording(value))
    expect(report.dataset.matches_recording).toBe(false)
    expect(reportStem('replay', report, recording)).toContain('-recording-')
    expect(assessBaselineUpdate(null, report).allowed).toBe(false)
  })
})

const SMOKE = {
  manifest: path.join(ROOT, 'benchmark', 'data', 'phase4-smoke', 'c-outfit.json'),
  original: path.join(ROOT, 'benchmark', 'results', '2026-11-30T18-41-25-451Z-gpt-6.1-terra-low.recording.json'),
  corrected: path.join(ROOT, 'benchmark', 'results', '2026-11-30T19-07-41-302Z-gpt-6.1-terra-low.recording.json'),
}
const describeLocal = [SMOKE.manifest, SMOKE.original, SMOKE.corrected].every((file) => existsSync(file)) ? describe : describe.skip

describeLocal('report file names of the two Case C replays (local recordings, git-ignored; skipped when absent)', () => {
  it('gives the matching and the mismatched replay different names; the matching one keeps its old name', () => {
    const cases = loadCases(SMOKE.manifest)
    const stems = [SMOKE.corrected, SMOKE.original].map((file) => {
      const recording = loadRecording(file)
      const report = evaluateRecording(recording, cases, { promptVersion: recording.prompt_version, schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION }, 'replay')
      return { stem: reportStem('replay', report, recording), legacy: legacyStem('replay', report), matches: report.dataset.matches_recording, fingerprint: recordingFingerprint(recording) }
    })
    const [corrected, original] = stems
    expect(corrected.matches).toBe(true)
    expect(original.matches).toBe(false)
    expect(corrected.stem).toBe(corrected.legacy)
    expect(original.legacy).toBe(corrected.legacy)
    expect(original.stem).toBe(`${original.legacy}-recording-${original.fingerprint}`)
    expect(original.stem).not.toBe(corrected.stem)
  })
})
