/**
 * Benchmark runner. Invoke with `npm run benchmark` (see benchmark/README.md).
 *
 * Default is a DRY RUN: it validates the manifest and images and prints the
 * worst-case cost, with network access disabled. Billable calls happen only when
 * evaluateGate() returns 'live' (explicit opt-in phrase plus a spend cap).
 *
 * Results (including model reasons, for human review) are written only to
 * benchmark/results/, which is git-ignored. The console shows aggregates only.
 */

import { describe, expect, it, jest } from '@jest/globals'

jest.mock('server-only', () => ({}), { virtual: true })

import { createHash } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { analyzeWithOpenAI, getAnalysisPromptVersion } from '@/lib/services/openai/openAIAnalysisService'
import { ANALYSIS_OUTPUT_SCHEMA_VERSION } from '@/lib/services/openai/openAIAnalysisSchema'
import { createRecorder, stableStringify, withholdRecording } from '@/evaluation/recording'
import { artifactWriter, assertActionsAuthorized, assertPrivatePath, gateConsentedAnalyze, hasConsentedCases, isAuthorizationError, permissionsDirOf, verifyManifest } from '@/evaluation/authorization'
import { validateImageFile } from '@/lib/services/analysisService'
import { ImageNormalizationError, normalizeImage } from '@/lib/images/normalizeImage'
import { resolveModelConfig } from '@/lib/services/openai/modelConfig'
import { isBlockValidityFailure, type BlockValiditySummary } from './blockValidity'
import {
  compositionLines,
  describeComposition,
  evaluateGate,
  HARD_MAX_USD,
  manifestSchema,
  maxCostPerCallMicroUsd,
  plannedWorstCaseMicroUsd,
  promptVersionsFor,
  promptVersionsLine,
  resultsFileContent,
  runCases,
  summarize,
  withholdRecords,
  benchmarkBlockValidityOrFailure,
  type BenchmarkCase,
  type PreparedCase,
  type RunRecord,
} from './harness'

const ROOT = process.cwd()
const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }

function out(line = ''): void {
  process.stdout.write(`${line}\n`)
}

/** Reads OPENAI_API_KEY from the environment or .env.local without printing it. */
function loadApiKey(): boolean {
  if (process.env.OPENAI_API_KEY) return true
  const file = path.join(ROOT, '.env.local')
  if (!existsSync(file)) return false
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?OPENAI_API_KEY\s*=\s*(.*)\s*$/.exec(raw)
    if (match) {
      process.env.OPENAI_API_KEY = match[1].replace(/^(['"])(.*)\1$/, '$2')
      return process.env.OPENAI_API_KEY.length > 0
    }
  }
  return false
}

async function prepare(cases: BenchmarkCase[], dataDir: string): Promise<{ prepared: PreparedCase[]; problems: string[]; sourceHashes: Map<string, string[]> }> {
  const prepared: PreparedCase[] = []
  const problems: string[] = []
  // SHA-256 of the exact bytes each image is prepared (and sent) from, in case-image order. A consented case is
  // sent only if these equal its authorized hashes (backlog H1-A3), so a file changed after the batch check is refused.
  const sourceHashes = new Map<string, string[]>()
  for (const benchmarkCase of cases) {
    const files: File[] = []
    const hashes: string[] = []
    const relatives = [benchmarkCase.photo, benchmarkCase.garment, ...(benchmarkCase.extra_garments ?? [])]
    for (const relative of relatives) {
      const full = path.join(dataDir, relative)
      if (!existsSync(full)) { problems.push(`${benchmarkCase.id}: missing ${relative}`); continue }
      const bytes = readFileSync(full)
      hashes.push(createHash('sha256').update(bytes).digest('hex'))
      const file = new File([bytes], path.basename(full), { type: MIME[path.extname(full).toLowerCase()] })
      const check = await validateImageFile(file)
      if (!check.valid) { problems.push(`${benchmarkCase.id}: ${relative} rejected (${check.message})`); continue }
      // The same server-side normalisation as the API route, so the model receives exactly what production sends.
      try {
        files.push((await normalizeImage(file, `image-${files.length + 1}.jpg`)).file)
      } catch (error) {
        problems.push(`${benchmarkCase.id}: ${relative} rejected (${error instanceof ImageNormalizationError ? error.message : 'could not be processed'})`)
      }
    }
    if (files.length === relatives.length) prepared.push({ benchmarkCase, photo: files[0], garment: files[1], extraGarments: files.slice(2) })
    sourceHashes.set(benchmarkCase.id, hashes)
  }
  return { prepared, problems, sourceHashes }
}

describe('Verdict model benchmark', () => {
  it('runs', async () => {
    const gate = evaluateGate(process.env)
    if (gate.mode === 'refused') {
      out(`Benchmark refused: ${gate.reason}`)
      throw new Error(gate.reason)
    }
    const { options } = gate

    if (gate.mode === 'dry_run') {
      // Guarantee a dry run cannot reach any network service.
      globalThis.fetch = (() => { throw new Error('Network access is disabled during a dry run.') }) as typeof fetch
    }

    const casesPath = path.resolve(ROOT, process.env.BENCHMARK_CASES ?? 'benchmark/cases.json')
    const dataDir = path.resolve(ROOT, process.env.BENCHMARK_DATA_DIR ?? 'benchmark/data')
    if (!existsSync(casesPath)) throw new Error(`Manifest not found: ${path.relative(ROOT, casesPath)}. Copy benchmark/cases.example.json to start.`)
    const manifest = manifestSchema.parse(JSON.parse(readFileSync(casesPath, 'utf8')))
    // Consented evaluation (backlog H1-A3). Before any image is prepared or any request could be sent, every
    // consented case of the whole batch must be authorized by the private ledger for external processing (the
    // exact image files, the permission records, the provider and the provider review) AND for keeping the output,
    // because this run writes per-case results. Neither scope implies the other. One refusal stops the run.
    const ledgerPath = process.env.BENCHMARK_LEDGER?.trim() ? path.resolve(ROOT, process.env.BENCHMARK_LEDGER.trim()) : undefined
    const authorizationInput = { manifestDataset: manifest.dataset, ledgerPath, imageDir: dataDir, permissionsDir: ledgerPath ? permissionsDirOf(ledgerPath) : undefined, provider: 'openai', requireImages: true }
    if (hasConsentedCases(manifest.cases) || ledgerPath) {
      try {
        if (hasConsentedCases(manifest.cases)) {
          assertPrivatePath(ROOT, casesPath, 'manifest')
          assertPrivatePath(ROOT, dataDir, 'images')
          if (ledgerPath) assertPrivatePath(ROOT, ledgerPath, 'ledger')
        }
        assertActionsAuthorized({ ...authorizationInput, cases: manifest.cases }, ['external_request', 'record_output'])
      } catch (error) {
        if (isAuthorizationError(error)) {
          out('Benchmark refused: consented evaluation authorization failed. Nothing was prepared or sent.')
          for (const problem of error.problems) out(`  - ${problem.case_id ?? 'dataset'}: ${problem.code}`)
        }
        throw error
      }
    }
    const { prepared, problems, sourceHashes } = await prepare(manifest.cases, dataDir)

    const plannedCalls = prepared.length * options.runsPerCase
    out(`Model: ${options.model}  reasoning: ${options.reasoningEffort ?? 'n/a'}  max_output_tokens: ${options.maxOutputTokens}  runs/case: ${options.runsPerCase}`)
    out(`Manifest: ${manifest.cases.length} case(s), ${prepared.length} ready to run, ${problems.length} problem(s)`)
    // Cases and images are stated apart: a case is one unit of evidence, however many images it has.
    for (const line of compositionLines(describeComposition(manifest.cases))) out(line)
    for (const problem of problems) out(`  - ${problem}`)
    const manifestCalls = manifest.cases.length * options.runsPerCase
    // Each case is priced at its own number of images: a multi-photo case costs more than a single-photo one.
    const readyWorst = plannedWorstCaseMicroUsd(prepared.map((entry) => entry.benchmarkCase), options)
    const manifestWorst = plannedWorstCaseMicroUsd(manifest.cases, options)
    out(`Reserved per call (from configured token bounds): $${(maxCostPerCallMicroUsd(options, 2) / 1e6).toFixed(4)} per call with one garment image, $${(maxCostPerCallMicroUsd(options, 4) / 1e6).toFixed(4)} with three; $${(readyWorst / 1e6).toFixed(2)} for ${plannedCalls} ready calls ($${(manifestWorst / 1e6).toFixed(2)} for all ${manifestCalls} manifest calls)`)
    // The per-image token bound is an assumption that has not been measured, so this is not what the provider is guaranteed to bill.
    out('These are sums of reservations, not a guaranteed maximum spend: see evaluation/LIVE_VALIDATION_PLAN.md, "Assumptions". The spend cap, not this figure, limits a live run.')
    if (manifestWorst > HARD_MAX_USD * 1e6) out(`NOTE: the whole manifest could cost more than the hard cap of $${HARD_MAX_USD}. A live run stops before the cap, so it would not finish every case.`)

    if (gate.mode === 'dry_run') {
      out(`DRY RUN — no API calls were made. ${gate.reason}`)
      expect(true).toBe(true)
      return
    }

    if (!loadApiKey()) throw new Error('OPENAI_API_KEY is not available.')
    out(`LIVE RUN — spend cap $${options.maxUsd.toFixed(2)}. Calls run one at a time.`)

    // Service logs are content-free, but keep the console to aggregates only.
    jest.spyOn(console, 'info').mockImplementation(() => undefined)

    // Capture the outputs so this run can be replayed for free (`npm run eval`).
    // Outputs for photos of real people are withheld by the recorder.
    const promptVersion = await getAnalysisPromptVersion()
    // Each garment mode has its own prompt version. Every recorded call carries the version of its mode,
    // computed by the same function the service uses when it builds the request.
    const promptVersionsByMode = await promptVersionsFor(manifest.cases, getAnalysisPromptVersion)
    out(promptVersionsLine(promptVersionsByMode))
    const recorder = createRecorder({
      options,
      promptVersion,
      promptVersionsByMode,
      schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION,
      cases: manifest.cases,
      recordedAt: new Date().toISOString(),
      dataset: manifest.dataset,
      // A consented output is kept only if retaining it is still authorized when it arrives.
      authorizeRecording: (caseId) => verifyManifest({ ...authorizationInput, cases: manifest.cases.filter((benchmarkCase) => benchmarkCase.id === caseId), action: 'record_output' }).ok,
    })

    // Each consented case is checked again immediately before its request; a refused case is never sent.
    const outcome = await runCases(prepared, options, recorder.wrap(gateConsentedAnalyze((input) => analyzeWithOpenAI({
      photo: input.photo,
      garment: input.garment,
      extraGarments: input.extraGarments,
      garmentMode: input.garmentMode,
      occasion: input.occasion,
      styleProfile: input.styleProfile,
      aiStyleProfile: input.aiStyleProfile,
      requestId: input.requestId,
      onUsage: input.onUsage,
      runOverrides: { model: input.options.model, reasoningEffort: input.options.reasoningEffort, maxOutputTokens: input.options.maxOutputTokens },
      analysisMode: 'benchmark',
    }), { ...authorizationInput, cases: manifest.cases, suppliedHashes: sourceHashes, alsoRequire: ['record_output'] })))
    if (recorder.refusedAtRecording() > 0) out(`WARNING: ${recorder.refusedAtRecording()} consented output(s) were discarded: their authorization no longer covered retention when they arrived. Only usage and cost were kept.`)

    // Immediately before anything is written, the ledger is read once more. A consented case whose output may no
    // longer be kept loses its output and everything derived from it, in every file; only usage and cost remain.
    const consentedRun = hasConsentedCases(manifest.cases)
    const retained = consentedRun ? verifyManifest({ ...authorizationInput, cases: manifest.cases, action: 'record_output' }).authorized : new Set<string>()
    const keep = (caseId: string) => manifest.cases.find((benchmarkCase) => benchmarkCase.id === caseId)?.source !== 'consented_evaluation' || retained.has(caseId)
    const records = withholdRecords(outcome.records, manifest.cases, options, keep)
    const recording = withholdRecording(recorder.recording(), keep)
    const discardedAtWrite = records.filter((record, index) => record !== outcome.records[index]).length
    if (discardedAtWrite > 0) out(`WARNING: ${discardedAtWrite} consented run record(s) were reduced to usage and cost before writing: retention is no longer authorized.`)
    const kept = { ...outcome, records }

    const summary = summarize(records, manifest.cases)
    // Block-level validity of the same runs (backlog B): reported next to the summary, never part of it or of the acceptance criteria.
    // It can never stop the results of paid calls from being written: if it fails, the results file says so explicitly.
    const blockValidity = benchmarkBlockValidityOrFailure(records)
    const resultsDir = path.join(ROOT, 'benchmark', 'results')
    // For a consented run every destination is checked before it is created or written (no link may lead outside).
    const writer = artifactWriter(ROOT, consentedRun)
    writer.mkdir(resultsDir, 'results')
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const base = path.join(resultsDir, `${stamp}-${options.model}-${options.reasoningEffort ?? 'default'}`)
    writer.write(`${base}.json`, JSON.stringify(resultsFileContent({ options, promptVersion, promptVersionsByMode, schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION, summary, outcome: kept, blockValidity }), null, 2), 'results')
    writer.write(`${base}.review.csv`, reviewSheet(records), 'review_sheet')
    writer.write(`${base}.recording.json`, stableStringify(recording), 'recording')

    out(JSON.stringify(summary, null, 2))
    if (isBlockValidityFailure(blockValidity)) out(`WARNING: block validity measurement failed. ${blockValidity.detail}`)
    else for (const line of blockValidityLines(blockValidity)) out(line)
    if (outcome.stoppedEarly) out(outcome.stopReason ?? 'Stopped early.')
    out(`Results: ${path.relative(ROOT, base)}.json, .review.csv and .recording.json`)
    out(`Timeout for this model: ${resolveModelConfig(options.model)!.operations.analysis.timeoutMs} ms (for the latency criterion).`)
  }, 2 * 60 * 60 * 1000)
})

/** One line per block: counts with their denominators, never a rate alone. Informational; no threshold applies. */
function blockValidityLines(summary: BlockValiditySummary): string[] {
  const lines = [`Block validity (${summary.format}; informational, not an acceptance criterion): ${summary.runs.attempted} run(s) of ${summary.cases} case(s), ${summary.runs.core_valid} core-valid, ${summary.runs.complete} complete`]
  for (const [block, figures] of Object.entries(summary.blocks)) {
    const partial = figures.partial_supported ? `, partial ${figures.partial_runs}` : ''
    const diagnostics = Object.entries(figures.diagnostics).map(([code, count]) => `${code} ${count}`).join(', ')
    lines.push(`  ${block}: available ${figures.available_runs}${partial}, unavailable ${figures.unavailable_runs} of ${figures.eligible_runs} eligible run(s) (${figures.eligible_cases} case(s)); not applicable ${figures.not_applicable_runs}${diagnostics ? `; diagnostics: ${diagnostics}` : ''}`)
  }
  return lines
}

function reviewSheet(records: RunRecord[]): string {
  const header = ['case_id', 'category', 'run', 'outcome', 'error_code', 'verdict', 'verdict_score', 'prohibited_hits', 'forbidden_claim_hits', 'reviewer_hallucination_y_n', 'reviewer_notes']
  const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`
  return [header.join(','), ...records.map((r) => [r.case_id, r.category, r.run, r.outcome, r.error_code, r.verdict, r.verdict_score, r.prohibited_hits.join(' '), r.forbidden_claim_hits.join(' '), '', ''].map(escape).join(','))].join('\n')
}
