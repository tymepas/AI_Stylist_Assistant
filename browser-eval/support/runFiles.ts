import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { UNAVAILABLE, type CaseRecord, type RunRecord, type StopRecord } from '../report'

/**
 * The files of one run, all inside its own directory:
 *
 *   run.json              what was planned (written before the first case)
 *   cases/<nn>-<id>.json  one record per executed case, written when the case ends
 *   screenshots/          the result area of each case, when it could be captured safely
 *   stop.json             why the batch stopped early, when it did
 *   results.json, results.csv, report.html   the consolidated reports
 *
 * A run directory is never reused: a second run gets a new run id.
 */
export const REPO_ROOT = path.resolve(__dirname, '..', '..')

export function runPaths(runDir: string) {
  return {
    run: path.join(runDir, 'run.json'),
    cases: path.join(runDir, 'cases'),
    screenshots: path.join(runDir, 'screenshots'),
    stop: path.join(runDir, 'stop.json'),
    json: path.join(runDir, 'results.json'),
    csv: path.join(runDir, 'results.csv'),
    html: path.join(runDir, 'report.html'),
  }
}

function caseFileName(order: number, caseId: string): string {
  return `${String(order).padStart(2, '0')}-${caseId}`
}

export function screenshotFile(runDir: string, order: number, caseId: string): { absolute: string; relative: string } {
  const relative = `screenshots/${caseFileName(order, caseId)}.png`
  return { absolute: path.join(runDir, relative), relative }
}

/** Creates the run directory. Refuses a directory that already holds a run. */
export function createRunDirectory(runDir: string, run: RunRecord): void {
  const paths = runPaths(runDir)
  if (existsSync(paths.run)) throw new Error('This run directory already holds a run. Start the runner again to get a new run id.')
  mkdirSync(paths.cases, { recursive: true })
  mkdirSync(paths.screenshots, { recursive: true })
  writeFileSync(paths.run, `${JSON.stringify(run, null, 2)}\n`, { flag: 'wx' })
}

export function readRun(runDir: string): RunRecord | null {
  const file = runPaths(runDir).run
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as RunRecord) : null
}

export function writeCaseRecord(runDir: string, record: CaseRecord): void {
  // `wx`: a case is recorded once. A second record for the same case would mean it ran twice.
  writeFileSync(path.join(runPaths(runDir).cases, `${caseFileName(record.order, record.case_id)}.json`), `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' })
}

export function readCaseRecords(runDir: string): CaseRecord[] {
  const directory = runPaths(runDir).cases
  if (!existsSync(directory)) return []
  return readdirSync(directory)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => JSON.parse(readFileSync(path.join(directory, name), 'utf8')) as CaseRecord)
}

export function writeStop(runDir: string, stop: StopRecord): void {
  const file = runPaths(runDir).stop
  if (!existsSync(file)) writeFileSync(file, `${JSON.stringify(stop, null, 2)}\n`)
}

export function readStop(runDir: string): StopRecord | null {
  const file = runPaths(runDir).stop
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as StopRecord) : null
}

/** The commit of this checkout and whether the working tree differs from it. Read with git; nothing is changed. */
export function checkoutRevision(): { commit: string; uncommitted_changes: boolean } | typeof UNAVAILABLE {
  try {
    const options = { cwd: REPO_ROOT, encoding: 'utf8' as const, stdio: ['ignore', 'pipe', 'ignore'] as ['ignore', 'pipe', 'ignore'] }
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], options).trim()
    const status = execFileSync('git', ['status', '--porcelain'], options).trim()
    return /^[0-9a-f]{40}$/.test(commit) ? { commit, uncommitted_changes: status !== '' } : UNAVAILABLE
  } catch {
    return UNAVAILABLE
  }
}
