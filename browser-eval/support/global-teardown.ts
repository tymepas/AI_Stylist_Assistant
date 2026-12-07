import { writeFileSync } from 'node:fs'
import { resolvePlan } from '../plan'
import { buildReport, toCsv, toHtml } from '../report'
import { readCaseRecords, readRun, readStop, REPO_ROOT, runPaths } from './runFiles'

/**
 * Runs once after the last case, also when a case failed or the batch stopped.
 *
 * Builds the three consolidated reports from the records the cases wrote. A
 * planned case without a record is reported as not executed. Only counts and
 * file locations are printed: no result text reaches the console.
 */
export default async function globalTeardown(): Promise<void> {
  const plan = resolvePlan(process.env, { repoRoot: REPO_ROOT })
  if (!plan.ok || plan.preflight) return
  const run = readRun(plan.runDir)
  if (!run) return

  const report = buildReport(run, readCaseRecords(plan.runDir), readStop(plan.runDir), new Date().toISOString())
  const paths = runPaths(plan.runDir)
  writeFileSync(paths.json, `${JSON.stringify(report, null, 2)}\n`)
  writeFileSync(paths.csv, toCsv(report))
  writeFileSync(paths.html, toHtml(report))

  const { summary } = report
  const lines = [
    '',
    `Browser evaluation ${run.batch} (${run.mode}), run ${run.run_id}`,
    `  planned ${summary.planned}, executed ${summary.executed}, completed ${summary.completed}, abstained ${summary.abstained}, technical failures ${summary.technical_failures}, not executed ${summary.not_executed}`,
    `  analysis requests sent: ${summary.analysis_requests_sent}`,
    `  analysis mode of the responses: ${Object.entries(summary.provenance).map(([mode, count]) => `${mode} ${count}`).join(', ') || 'none'}`,
    `  objective checks: ${summary.objective_pass} case(s) pass, ${summary.objective_fail} with a failed check`,
    `  fashion quality: ${summary.human_review_pending} case(s) pending human review`,
    ...(summary.stopped ? [`  STOPPED after ${summary.stopped.case_id}: ${summary.stopped.reason}`] : []),
    `  report: ${paths.html}`,
    `  data:   ${paths.json}`,
    `          ${paths.csv}`,
    ...(run.mode === 'mock' ? ['  Mock run: canned example results. Not evidence about AI quality.'] : []),
    '',
  ]
  process.stdout.write(`${lines.join('\n')}\n`)
}
