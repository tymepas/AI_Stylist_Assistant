/**
 * The owner's authorization for one live browser evaluation batch.
 *
 * A live batch sends photographs to the model provider through the application
 * and costs money. It runs only with a local authorization file, written by the
 * product owner, that names exactly what is approved: the manifest (by the
 * SHA-256 of the file), the image bytes (by one digest over every file), the
 * target, the cases, the spending limit, the processing and retention that are
 * permitted, and where the results may be kept. Anything that does not match
 * is refused before a browser is opened.
 *
 * What this is not:
 *
 * - It is not the consented-evaluation ledger of evaluation/authorizationCore.cjs.
 *   That ledger governs `consented_evaluation` benchmark cases and their
 *   recordings and is unchanged. Nothing here reads it, reuses it or stands in
 *   for it, and a browser batch never produces a recording.
 * - It cannot verify that permission was really given. It checks that the owner
 *   stated it for this exact batch, and that the statement has not expired.
 * - Its spending limit is not a limit at the provider or on the server. It is
 *   compared, before the batch starts, with the sum of the worst-case amounts
 *   the application's own spend guard would reserve for these cases
 *   (estimateMaxCostMicroUsd, from configured token bounds). The control that
 *   applies on the server is the target's own spend guard, which the runner
 *   does not change and cannot inspect.
 *
 * Pure logic, unit tested with Jest (tests/browser-eval).
 */

import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { canonicalPath, isContained, isPrivatePath } from '@/evaluation/authorization'
import { estimateMaxCostMicroUsd, resolveModelConfig, SUPPORTED_MODEL_IDS } from '@/lib/services/openai/modelConfig'
import type { AssetCheck, EvalManifest } from './manifest'

export const AUTHORIZATION_FORMAT = 'verdict-browser-eval-authorization/1'
/** The same phrase the benchmark requires for a billable run. */
export const LIVE_OPT_IN = 'I_ACCEPT_OPENAI_CHARGES'
/** The largest spending limit an authorization may state. */
export const MAX_AUTHORIZED_USD = 5
/** Longest pause between cases an authorization may ask for (ten minutes). */
export const MAX_PACE_SECONDS = 600
/** The only person-photo source class a live run processes, besides synthetic drawings. */
export const LIVE_PERSON_SOURCE = 'owner'

const SHA256 = /^[0-9a-f]{64}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

const authorizationSchema = z
  .object({
    format: z.literal(AUTHORIZATION_FORMAT, { error: `must be ${AUTHORIZATION_FORMAT}` }),
    /** The manifest's `batch`. */
    batch: z.string().min(1).max(40),
    /** SHA-256 of the manifest file. The preflight prints it. */
    manifest_sha256: z.string().regex(SHA256, 'must be a SHA-256 in lower-case hex'),
    /** The digest over every image file of the manifest. The preflight prints it. */
    image_set_sha256: z.string().regex(SHA256, 'must be a SHA-256 in lower-case hex'),
    /** The origin the browser opens, for example https://example.com. No path. */
    target_url: z.string().min(1).max(200),
    /** Exactly the manifest's case ids, in the manifest's order. */
    approved_case_ids: z.array(z.string().min(1).max(40)).min(1),
    /** US dollars. Compared once with the reservation estimate of the whole batch, before it starts. Not an enforced limit. */
    max_usd: z.number().positive().max(MAX_AUTHORIZED_USD, `must be at most ${MAX_AUTHORIZED_USD}`),
    /** The model the target is configured with, as the owner states it. Used for the estimate only. */
    model_for_estimate: z.enum(SUPPORTED_MODEL_IDS, { error: `must be one of ${SUPPORTED_MODEL_IDS.join(', ')}` }),
    /** The owner confirms that the target's own spend guard is configured and active. The runner cannot inspect it. */
    spend_guard_confirmed: z.literal(true, { error: 'must be true: the target must have its spend guard active' }),
    processing: z
      .object({
        /** The images may be sent to the model provider through the application. */
        external_ai_processing: z.literal(true, { error: 'must be true for a live batch' }),
        /** The results and screenshots may be kept in output_dir. */
        output_retention: z.literal(true, { error: 'must be true: a batch whose results may not be kept is not run' }),
        /**
         * The person-photo source classes this authorization covers. Only `owner` is accepted: the pilot uses the
         * product owner's own photograph and no one else's. Another person's photograph is refused whatever is
         * written here.
         */
        person_sources: z.array(z.literal(LIVE_PERSON_SOURCE, { error: `only ${LIVE_PERSON_SOURCE} is supported: the pilot uses the owner's own photograph` })).length(1, `must be exactly ["${LIVE_PERSON_SOURCE}"]`),
      })
      .strict(),
    /** An existing directory, absolute. Results go to <output_dir>/live/<run id>/. */
    output_dir: z.string().min(1).max(400),
    /** The last day (UTC) this authorization may be used. */
    expires_on: z.string().regex(DATE, 'must be a date (YYYY-MM-DD)'),
    /** Seconds to wait between two cases. The application allows six analyses per ten minutes per address. */
    pace_seconds: z.number().int().min(0).max(MAX_PACE_SECONDS).optional(),
  })
  .strict()

export type LiveAuthorization = z.infer<typeof authorizationSchema>

export type AuthorizationParse = { ok: true; authorization: LiveAuthorization } | { ok: false; problems: string[] }

export function parseAuthorization(raw: unknown): AuthorizationParse {
  const parsed = authorizationSchema.safeParse(raw)
  if (parsed.success) return { ok: true, authorization: parsed.data }
  return { ok: false, problems: parsed.error.issues.map((issue) => `authorization: ${issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''}${issue.message}`) }
}

function isDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

/** Hosts that are this machine. Only these may be reached over plain http. */
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]']

/**
 * The origin of a target, or null when it is not acceptable: it must be a
 * plain origin without path, query or credentials, and it must use https
 * unless it is this machine (localhost, 127.0.0.1 or [::1]). Photographs are
 * never sent to another host over an unencrypted connection.
 */
export function targetOrigin(value: string): string | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname))) return null
  if (url.username || url.password || url.search || url.hash) return null
  if (url.pathname !== '/' && url.pathname !== '') return null
  return url.origin
}

/**
 * Where results may be written. `allowedInsideRepository` lists directories of
 * the repository (relative to its root) that are git-ignored and meant for
 * this; anywhere else inside the working tree is refused, so results cannot
 * land next to tracked files. Outside the repository any existing directory is
 * accepted. Links and junctions are resolved first and never used to get
 * around the check.
 */
export function outputDirProblem(repoRoot: string, directory: string, allowedInsideRepository: readonly string[] = []): string | null {
  if (!path.isAbsolute(directory)) return 'the output directory must be an absolute path'
  if (!existsSync(directory) || !statSync(directory).isDirectory()) return 'the output directory does not exist (create it first; the runner does not create it)'
  const canonical = canonicalPath(directory)
  const canonicalRoot = canonicalPath(repoRoot)
  if (!canonical || !canonicalRoot) return 'the output directory cannot be resolved (a broken link or junction)'
  const insideRepository = canonical === canonicalRoot || isContained(repoRoot, directory)
  if (!insideRepository) return null
  if (isPrivatePath(repoRoot, directory, { allowRoot: true })) return null
  for (const relative of allowedInsideRepository) {
    const base = path.resolve(repoRoot, relative)
    const canonicalBase = canonicalPath(base)
    // The allowed folder itself must not be a link leading elsewhere.
    if (!canonicalBase || path.relative(path.join(canonicalRoot, relative), canonicalBase) !== '') continue
    if (canonical === canonicalBase || isContained(base, directory)) return null
  }
  return 'the output directory is inside the repository but not in a git-ignored results folder'
}

export interface CostEstimate {
  model: string
  /** Worst-case reservation per case, in manifest order, in micro-USD. */
  perCaseMicroUsd: number[]
  totalMicroUsd: number
}

/**
 * What the application's spend guard would reserve for each case: the bound
 * for one analysis with the case's number of images (the personal photo plus
 * the garment images). An estimate from configured token bounds; not what the
 * provider bills.
 */
export function estimateBatch(manifest: EvalManifest, model: string): CostEstimate | null {
  const config = resolveModelConfig(model)
  if (!config) return null
  const perCaseMicroUsd = manifest.cases.map((entry) => estimateMaxCostMicroUsd(config, 'analysis', 1 + entry.garments.length))
  return { model: config.id, perCaseMicroUsd, totalMicroUsd: perCaseMicroUsd.reduce((sum, value) => sum + value, 0) }
}

export interface AuthorizationCheckInput {
  authorization: LiveAuthorization
  manifest: EvalManifest
  manifestSha256: string
  assets: AssetCheck
  repoRoot: string
  /** YYYY-MM-DD (UTC). */
  today: string
}

/** Every reason this authorization does not cover this batch. Empty means it does. No value from the file is quoted. */
export function authorizationProblems(input: AuthorizationCheckInput): string[] {
  const { authorization, manifest, manifestSha256, assets, repoRoot, today } = input
  const problems: string[] = []

  if (authorization.batch !== manifest.batch) problems.push('authorization: batch does not match the manifest')
  if (authorization.manifest_sha256 !== manifestSha256) problems.push('authorization: manifest_sha256 does not match the manifest file (the manifest changed after it was approved, or a different manifest was approved)')
  if (assets.imageSetSha256 === '' || authorization.image_set_sha256 !== assets.imageSetSha256) problems.push('authorization: image_set_sha256 does not match the image files (an image changed after it was approved, or different images were approved)')

  const ids = manifest.cases.map((entry) => entry.id)
  if (authorization.approved_case_ids.length !== ids.length || authorization.approved_case_ids.some((id, index) => id !== ids[index])) {
    problems.push(`authorization: approved_case_ids must be exactly the manifest's ${ids.length} case id(s), in the manifest's order`)
  }

  if (targetOrigin(authorization.target_url) === null) problems.push('authorization: target_url must be an https origin with no path, query or credentials (http is accepted only for localhost)')

  // Owner-only: whatever the authorization says, a live run processes the owner's own photograph and no other person's.
  for (const entry of manifest.cases) {
    if (entry.source.person !== 'synthetic' && entry.source.person !== LIVE_PERSON_SOURCE) {
      problems.push(`${entry.id}: only the owner's own photograph is processed in a live run (the pilot is owner-only)`)
    }
  }

  if (!isDate(authorization.expires_on)) problems.push('authorization: expires_on is not a valid date')
  else if (authorization.expires_on < today) problems.push('authorization: expired')

  const estimate = estimateBatch(manifest, authorization.model_for_estimate)
  if (!estimate) problems.push('authorization: model_for_estimate is not a supported model')
  else if (estimate.totalMicroUsd > Math.round(authorization.max_usd * 1_000_000)) {
    problems.push('authorization: the reservation estimate of the batch is above max_usd')
  }

  const output = outputDirProblem(repoRoot, authorization.output_dir)
  if (output) problems.push(`authorization: ${output}`)

  return problems
}
