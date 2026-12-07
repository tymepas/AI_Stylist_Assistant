/**
 * Decides what one invocation of the browser evaluation runner will do, from
 * its environment and the files it names, before any browser or server starts.
 *
 * The default is a non-billable mock run: the runner starts its own dev server
 * in the application's mock mode and never opens any other address. A live run
 * needs three things at once (the mode, the exact opt-in phrase and an
 * authorization file that matches the manifest and the images), and every
 * combination that is not exactly one of the two is refused. There is no
 * setting that points a mock run at a server the runner did not start.
 *
 * Pure apart from reading the files it is given; unit tested with Jest
 * (tests/browser-eval). The Playwright config, the spec, the global setup and
 * the global teardown all call `resolvePlan` with the same environment, so
 * they always agree.
 */

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import {
  authorizationProblems,
  estimateBatch,
  LIVE_OPT_IN,
  outputDirProblem,
  parseAuthorization,
  targetOrigin,
  type CostEstimate,
  type LiveAuthorization,
} from './authorization'
import { checkAssets, comparisonGroups, fileSha256, parseManifest, resolveAssetRoot, type AssetCheck, type EvalManifest } from './manifest'

export type RunMode = 'mock' | 'live'

/** Where the runner's own mock server listens. Not 3000 (your dev server) and not 3100 (the end-to-end tests). */
export const DEFAULT_PORT = 3210
export const DEFAULT_MANIFEST = path.join('browser-eval', 'fixtures', 'manifest.mock.json')
/** Git-ignored. Mock results go here unless another directory is given. */
export const DEFAULT_OUTPUT_DIR = path.join('browser-eval', 'results')
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9-]{5,40}$/

/** The environment of the dev server a mock run starts. The same values as the end-to-end tests' server. */
export const MOCK_SERVER_ENV = {
  ANALYSIS_MODE: 'mock',
  OPENAI_API_KEY: '',
  NEXT_TELEMETRY_DISABLED: '1',
} as const

/** What is known about a batch even when it is refused. The preflight prints it. */
export interface PlanFacts {
  mode: RunMode | null
  preflight: boolean
  manifestFile: string | null
  batch: string | null
  manifestSha256: string | null
  imageSetSha256: string | null
  cases: number | null
  distinctFiles: number | null
  imageSlots: number | null
  comparisonGroups: Array<{ group: string; caseIds: string[] }>
  /** Null in a mock run: nothing is billed. */
  estimate: CostEstimate | null
  target: string | null
}

export interface ReadyPlan {
  ok: true
  mode: RunMode
  preflight: boolean
  runId: string
  manifestFile: string
  manifest: EvalManifest
  assets: AssetCheck
  /** The origin the browser opens. */
  baseURL: string
  /** The value of X-Verdict-Analysis-Mode every response of this run must carry. */
  expectedProvenance: 'mock' | 'openai'
  /** The port of the runner's own server; null in a live run, which starts none. */
  port: number | null
  /** <output root>/<mode>/<run id>. Created by the global setup; refused when it exists. */
  runDir: string
  authorization: LiveAuthorization | null
  paceSeconds: number
  facts: PlanFacts
}

export interface RefusedPlan {
  ok: false
  problems: string[]
  facts: PlanFacts
}

export type Plan = ReadyPlan | RefusedPlan

export interface PlanOptions {
  repoRoot: string
  /** YYYY-MM-DD (UTC). Defaults to today. */
  today?: string
}

function flag(value: string | undefined): boolean {
  return value !== undefined && value.trim() !== '' && value.trim() !== '0'
}

function readJson(file: string, what: string, problems: string[]): unknown {
  if (!existsSync(file)) {
    problems.push(`${what}: file not found`)
    return undefined
  }
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    problems.push(`${what}: not valid JSON`)
    return undefined
  }
}

/** A run id that sorts by time: UTC date and time plus a random suffix, so two runs never share a directory. */
export function newRunId(now: Date = new Date(), random: () => number = Math.random): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  const suffix = Math.floor(random() * 0x10000).toString(16).padStart(4, '0')
  return `${stamp}-${suffix}`
}

export function resolvePlan(env: Record<string, string | undefined>, options: PlanOptions): Plan {
  const { repoRoot } = options
  const today = options.today ?? new Date().toISOString().slice(0, 10)
  const problems: string[] = []
  const preflight = flag(env.BROWSER_EVAL_PREFLIGHT)
  const facts: PlanFacts = {
    mode: null,
    preflight,
    manifestFile: null,
    batch: null,
    manifestSha256: null,
    imageSetSha256: null,
    cases: null,
    distinctFiles: null,
    imageSlots: null,
    comparisonGroups: [],
    estimate: null,
    target: null,
  }
  const refuse = (): RefusedPlan => ({ ok: false, problems, facts })

  // --- Mode. Anything that is not exactly a mock run or exactly an authorized live run stops here. ---
  const rawMode = (env.BROWSER_EVAL_MODE ?? 'mock').trim()
  if (rawMode !== 'mock' && rawMode !== 'live') {
    problems.push('mode must be mock or live')
    return refuse()
  }
  const mode: RunMode = rawMode
  facts.mode = mode
  const optIn = env.BROWSER_EVAL_LIVE
  const authorizationFile = env.BROWSER_EVAL_AUTHORIZATION?.trim() || undefined

  if (mode === 'mock') {
    if (optIn !== undefined && optIn !== '') problems.push('a live opt-in was given without --mode live: refusing to guess which run was meant')
    if (authorizationFile) problems.push('an authorization file is only used with --mode live: refusing to guess which run was meant')
  } else {
    // A preflight sends nothing, so it needs no opt-in; if one is given it must still be the exact phrase.
    const optInGiven = optIn !== undefined && optIn !== ''
    if (optIn !== LIVE_OPT_IN && (!preflight || optInGiven)) problems.push(`a live run needs --live ${LIVE_OPT_IN}`)
    // About where the runner itself runs, never about the target: an authorized production URL is a valid target.
    if (flag(env.CI) || flag(env.VERCEL) || env.NODE_ENV === 'production') problems.push('a live run is refused when the runner itself runs in CI, on Vercel or with NODE_ENV=production (the target may still be a production URL)')
    if (env.BROWSER_EVAL_OUTPUT_DIR?.trim()) problems.push('a live run takes its output directory from the authorization file, not from --output')
    if (env.BROWSER_EVAL_PORT?.trim()) problems.push('a live run starts no server: --port is only used with a mock run')
  }

  // --- Manifest and images. Checked in full even when something above was refused, so a preflight lists everything. ---
  const manifestFile = path.resolve(repoRoot, env.BROWSER_EVAL_MANIFEST?.trim() || DEFAULT_MANIFEST)
  facts.manifestFile = manifestFile
  const rawManifest = readJson(manifestFile, 'manifest', problems)
  if (rawManifest === undefined) return refuse()
  const parsed = parseManifest(rawManifest)
  if (!parsed.ok) {
    problems.push(...parsed.problems)
    return refuse()
  }
  const manifest = parsed.manifest
  facts.batch = manifest.batch
  facts.cases = manifest.cases.length
  facts.comparisonGroups = comparisonGroups(manifest.cases)
  const manifestSha256 = fileSha256(manifestFile)
  facts.manifestSha256 = manifestSha256

  if (mode === 'mock') {
    for (const entry of manifest.cases) {
      if (entry.source.person !== 'synthetic') problems.push(`${entry.id}: a person photo that is not synthetic is only processed in an authorized live run`)
    }
    // Stop before any image file is opened: a mock run never touches a real photograph.
    if (problems.some((problem) => problem.includes('only processed in an authorized live run'))) return refuse()
  }

  const assets = checkAssets(manifest, resolveAssetRoot(manifestFile, manifest, env.BROWSER_EVAL_ASSET_ROOT))
  problems.push(...assets.problems)
  facts.distinctFiles = assets.distinctFiles
  facts.imageSlots = assets.imageSlots
  if (assets.problems.length === 0) facts.imageSetSha256 = assets.imageSetSha256

  // --- Run id and where the results go. ---
  const runId = env.BROWSER_EVAL_RUN_ID?.trim() || ''
  if (!RUN_ID.test(runId)) problems.push('the run id is missing or malformed (start the runner with scripts/evaluation/browser-eval.cjs)')

  let outputRoot: string | null = null
  let baseURL: string | null = null
  let port: number | null = null
  let authorization: LiveAuthorization | null = null

  if (mode === 'mock') {
    port = Number(env.BROWSER_EVAL_PORT?.trim() || DEFAULT_PORT)
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 3000) {
      problems.push('--port must be a whole number from 1024 to 65535, and not 3000')
      port = null
    } else {
      baseURL = `http://localhost:${port}`
    }
    const requested = env.BROWSER_EVAL_OUTPUT_DIR?.trim()
    outputRoot = requested ? path.resolve(repoRoot, requested) : path.resolve(repoRoot, DEFAULT_OUTPUT_DIR)
    // The default folder is created by the global setup; any other must already exist.
    if (requested) {
      const outputProblem = outputDirProblem(repoRoot, outputRoot, [DEFAULT_OUTPUT_DIR])
      if (outputProblem) problems.push(outputProblem)
    }
  } else {
    if (!authorizationFile) {
      problems.push('a live run needs --authorization <file>')
      const estimate = env.BROWSER_EVAL_MODEL_FOR_ESTIMATE?.trim() ? estimateBatch(manifest, env.BROWSER_EVAL_MODEL_FOR_ESTIMATE.trim()) : null
      facts.estimate = estimate
    } else {
      const rawAuthorization = readJson(path.resolve(repoRoot, authorizationFile), 'authorization', problems)
      const parsedAuthorization = rawAuthorization === undefined ? null : parseAuthorization(rawAuthorization)
      if (parsedAuthorization && !parsedAuthorization.ok) problems.push(...parsedAuthorization.problems)
      if (parsedAuthorization?.ok) {
        authorization = parsedAuthorization.authorization
        problems.push(...authorizationProblems({ authorization, manifest, manifestSha256, assets, repoRoot, today }))
        facts.estimate = estimateBatch(manifest, authorization.model_for_estimate)
        baseURL = targetOrigin(authorization.target_url)
        outputRoot = authorization.output_dir
      }
    }
  }
  facts.target = baseURL

  if (problems.length > 0 || !baseURL || !outputRoot) {
    if (problems.length === 0) problems.push('the run could not be planned')
    return refuse()
  }

  return {
    ok: true,
    mode,
    preflight,
    runId,
    manifestFile,
    manifest,
    assets,
    baseURL,
    expectedProvenance: mode === 'mock' ? 'mock' : 'openai',
    port,
    runDir: path.join(outputRoot, mode, runId),
    authorization,
    paceSeconds: authorization?.pace_seconds ?? 0,
    facts,
  }
}

/**
 * Checks, immediately before a live case submits, that the batch is still
 * authorized as it was planned. The manifest, the image files and the
 * authorization file are read again and the whole plan is resolved again
 * with the current date: an authorization that has expired, been edited,
 * been removed or no longer matches the manifest or the images since the
 * batch started is a reason not to submit. Returns a fixed code, or null
 * when the batch may go on.
 *
 * It does not compare with the uploaded bytes: those were verified against
 * the planned digests when the case began (manifest.ts, loadVerifiedImages).
 */
export function liveAuthorizationProblem(planned: ReadyPlan, env: Record<string, string | undefined>, options: PlanOptions): string | null {
  if (planned.mode !== 'live' || !planned.authorization) return 'not_a_live_plan'
  let current: Plan
  try {
    current = resolvePlan(env, options)
  } catch {
    return 'authorization_cannot_be_rechecked'
  }
  if (!current.ok) return 'authorization_no_longer_valid'
  const same =
    current.mode === 'live' &&
    current.baseURL === planned.baseURL &&
    current.runDir === planned.runDir &&
    current.facts.manifestSha256 === planned.facts.manifestSha256 &&
    current.assets.imageSetSha256 === planned.assets.imageSetSha256 &&
    JSON.stringify(current.authorization) === JSON.stringify(planned.authorization)
  return same ? null : 'authorization_changed_during_the_run'
}

/** The lines a preflight prints. No image path, no value from the authorization file other than the target. */
export function describePlan(plan: Plan): string[] {
  const { facts } = plan
  const usd = (microUsd: number) => `$${(microUsd / 1_000_000).toFixed(4)}`
  const lines = [
    `mode: ${facts.mode ?? 'not decided'}${facts.preflight ? ' (preflight: nothing is opened and nothing is sent)' : ''}`,
    `batch: ${facts.batch ?? 'unknown'}`,
    `cases: ${facts.cases ?? 'unknown'}`,
    `image files: ${facts.distinctFiles ?? 'unknown'} distinct, ${facts.imageSlots ?? 'unknown'} slots`,
    `comparison groups: ${facts.comparisonGroups.length === 0 ? 'none' : facts.comparisonGroups.map((entry) => `${entry.group} (${entry.caseIds.join(', ')})`).join('; ')}`,
    `manifest_sha256: ${facts.manifestSha256 ?? 'not computed'}`,
    `image_set_sha256: ${facts.imageSetSha256 ?? 'not computed (fix the image problems first)'}`,
    `target: ${facts.target ?? 'not decided'}`,
  ]
  if (facts.mode === 'mock') lines.push('estimated cost: none (mock mode sends nothing to a model provider)')
  else if (facts.estimate) {
    lines.push(`reservation estimate (${facts.estimate.model}): ${usd(facts.estimate.totalMicroUsd)} for the batch`)
    lines.push('  (the sum of what the application\'s spend guard would reserve, from configured token bounds: not a bill, not a guaranteed maximum, and not a limit anything enforces)')
    facts.estimate.perCaseMicroUsd.forEach((value, index) => lines.push(`  case ${index + 1}: ${usd(value)}`))
  } else lines.push('reservation estimate: not computed (needs an authorization, or --model-for-estimate)')
  if (plan.ok) lines.push(`results: ${plan.runDir}`, 'status: READY')
  else lines.push('status: REFUSED', ...plan.problems.map((problem) => `  - ${problem}`))
  return lines
}
