import { mkdirSync } from 'node:fs'
import path from 'node:path'
import type { FullConfig } from '@playwright/test'
import e2eGlobalSetup from '../../e2e/support/global-setup'
import { DEFAULT_OUTPUT_DIR, resolvePlan } from '../plan'
import { RUN_RECORD_FORMAT, UNAVAILABLE, type RunRecord } from '../report'
import { checkoutRevision, createRunDirectory, REPO_ROOT } from './runFiles'

/**
 * Runs once, after Playwright has started the mock server (a live run starts
 * none) and before the first case.
 *
 * A refused plan or a preflight does nothing here: the spec reports it, and no
 * directory is created.
 *
 * Otherwise it creates the run directory and writes what was planned. For a
 * mock run it then calls the end-to-end tests' own global setup, unchanged: it
 * refuses to run next to a dev server of this project on port 3000 (two dev
 * servers share one `.next` folder) and opens each page once so the first case
 * does not pay for compilation. That setup sends GET requests only.
 *
 * A live run sends nothing here. Its first request is the first case opening
 * the analysis page.
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const plan = resolvePlan(process.env, { repoRoot: REPO_ROOT })
  if (!plan.ok || plan.preflight) return

  const revision = checkoutRevision()
  const run: RunRecord = {
    format: RUN_RECORD_FORMAT,
    run_id: plan.runId,
    mode: plan.mode,
    batch: plan.manifest.batch,
    description: plan.manifest.description,
    manifest_sha256: plan.facts.manifestSha256 ?? '',
    image_set_sha256: plan.assets.imageSetSha256,
    target: plan.baseURL,
    expected_provenance: plan.expectedProvenance,
    planned_case_ids: plan.manifest.cases.map((entry) => entry.id),
    comparison_groups: plan.facts.comparisonGroups,
    started_at: new Date().toISOString(),
    runner_revision: revision,
    // The mock server is this checkout. A deployed target does not tell the browser which commit it runs.
    application_revision: plan.mode === 'mock' ? revision : UNAVAILABLE,
    estimate: plan.facts.estimate ? { model: plan.facts.estimate.model, total_micro_usd: plan.facts.estimate.totalMicroUsd } : null,
    authorization: plan.authorization
      ? { max_usd: plan.authorization.max_usd, expires_on: plan.authorization.expires_on, person_sources: plan.authorization.processing.person_sources }
      : null,
  }

  // The default results folder is the runner's own and git-ignored; any other output directory must already exist (plan.ts).
  if (plan.mode === 'mock') mkdirSync(path.resolve(REPO_ROOT, DEFAULT_OUTPUT_DIR), { recursive: true })
  createRunDirectory(plan.runDir, run)

  if (plan.mode === 'mock') await e2eGlobalSetup(config)
}
