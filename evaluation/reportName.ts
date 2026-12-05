/**
 * The file names of an evaluation run's reports (developer tooling).
 *
 * The stem has always been `<mode>-<model>-<top-level prompt version>-<manifest fingerprint>`, plus
 * `-partial` for a filtered run. Two replays of DIFFERENT recordings against the SAME manifest share all
 * four parts when the recordings have the same top-level prompt version, so the second run overwrote the
 * first's files. That happened with the two Case C recordings of 2026-11-30: one was made with the
 * manifest it is replayed with, the other was not.
 *
 * The fix, and only this one: a REPLAY whose recording was made for a different manifest gets
 * `-recording-<recording fingerprint>` before any `-partial`. The recording fingerprint is the first 12
 * hex characters of a SHA-256 over the recording's canonical JSON (sorted keys at every level, via
 * `stableStringify`), computed with the same `fingerprint()` helper as prompt and dataset fingerprints.
 * It identifies the recording by its content, so the same recording always gets the same name and two
 * different recordings get different names. It is not the supplied manifest's fingerprint, which is
 * already in the stem.
 *
 * Every other run keeps its name exactly: matching replays, mock runs and committed-dataset runs. The
 * suffix adds no timestamp or random value, changes no recording, manifest or baseline, and does not
 * replace the mismatch statement in the reports themselves (`dataset.matches_recording: false` and the
 * warnings), nor the rule that such a report can never become a baseline. It removes this one
 * collision, not every possible one: for example, two matching replays of different recordings made for
 * the same manifest with the same top-level prompt version still share a name.
 */

import path from 'node:path'
import { fingerprint } from '@/lib/services/openai/promptVersion'
import type { EvaluationMode, EvaluationReport } from './evaluate'
import { stableStringify, type Recording } from './recording'

/** Identifies a recording by its content: 12 hex characters of SHA-256 over its canonical JSON. */
export function recordingFingerprint(recording: Recording): string {
  return fingerprint([stableStringify(recording)])
}

/** The stem shared by the three report files of one run. */
export function reportStem(mode: EvaluationMode, report: Pick<EvaluationReport, 'subject' | 'dataset' | 'selection'>, recording: Recording): string {
  const isolated = mode === 'replay' && !report.dataset.matches_recording ? `-recording-${recordingFingerprint(recording)}` : ''
  return `${mode}-${report.subject.model}-${report.subject.prompt_version}-${report.dataset.fingerprint}${isolated}${report.selection.partial ? '-partial' : ''}`
}

/** The three files of a run, all from one stem, relative to the repository root. */
export function reportArtifacts(stem: string, directory: string = path.join('evaluation', 'reports')): { report: string; markdown: string; blocks: string } {
  // A consented evaluation dataset (backlog H1-A3) passes a private, git-ignored directory instead.
  const base = path.join(directory, stem)
  return { report: `${base}.json`, markdown: `${base}.md`, blocks: `${base}.blocks.json` }
}
