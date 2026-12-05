/**
 * Typed access to the shared consented-evaluation authorization check
 * (`evaluation/authorizationCore.cjs`, backlog H1-A3), plus the two helpers the
 * benchmark and the evaluation use: a context resolved from a ledger path, and
 * a gate placed immediately in front of an external model request.
 *
 * There is one implementation of the rules: evaluation/authorizationCore.cjs. This file only
 * types it and wires it in.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { AnalyzeFn, BenchmarkCase } from '@/benchmark/harness'

export type AuthorizationAction = 'load' | 'human_review' | 'external_request' | 'record_output' | 'replay' | 'aggregate_export'
export interface AuthorizationProblem { case_id: string | null; code: string }

interface Core {
  CONSENTED_SOURCE: 'consented_evaluation'
  LEDGER_FORMAT: string
  EVALUATION_PURPOSE: string
  SCOPES: readonly string[]
  ACTION_SCOPES: Record<AuthorizationAction, readonly string[]>
  AuthorizationError: new (problems: AuthorizationProblem[]) => Error & { code: string; problems: AuthorizationProblem[] }
  ledgerProblems: (ledger: unknown) => string[]
  verifyCase: (input: VerifyInput & { benchmarkCase: BenchmarkCase; ledger: unknown }) => { ok: true; authorization_id: string } | { ok: false; code: string }
  verifyManifest: (input: VerifyInput & { cases: BenchmarkCase[] }) => { ok: boolean; problems: AuthorizationProblem[]; authorized: Set<string> }
  assertManifestAuthorized: (input: VerifyInput & { cases: BenchmarkCase[] }) => Set<string>
  hasConsentedCases: (cases: unknown) => boolean
  isPrivatePath: (root: string, target: string, options?: { allowRoot?: boolean }) => boolean
  isContained: (directory: string, target: string) => boolean
  canonicalPath: (target: string) => string | null
  assertPrivatePath: (root: string, target: string, what: string, options?: { allowRoot?: boolean }) => void
  withdrawalImpact: (input: { ledger: unknown; authorizationIds: string[]; recordings?: Array<{ file: string; recording: unknown }> }) => WithdrawalImpact
}

export interface VerifyInput {
  manifestDataset?: string
  ledgerPath?: string
  action: AuthorizationAction
  today?: string
  imageDir?: string
  permissionsDir?: string
  provider?: string
  requireImages?: boolean
  /** SHA-256 of the exact bytes about to be sent, in case-image order (photo, garment, extra garments). */
  suppliedHashes?: readonly string[]
  /** Refuse an external request whose supplied hashes were not given. */
  requireSuppliedHashes?: boolean
}

export interface WithdrawalImpact {
  authorizations_withdrawn: string[]
  unknown_authorizations: string[]
  also_affected_by_shared_images: string[]
  affected_cases: string[]
  image_files_to_remove: string[]
  recordings_to_rewrite_or_delete: string[]
  references_to_remove: string[]
  also_check_by_hand: string[]
  deletes_nothing: true
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const core = require('./authorizationCore.cjs') as Core

export const CONSENTED_SOURCE = core.CONSENTED_SOURCE
export const LEDGER_FORMAT = core.LEDGER_FORMAT
export const EVALUATION_PURPOSE = core.EVALUATION_PURPOSE
export const SCOPES = core.SCOPES
export const ACTION_SCOPES = core.ACTION_SCOPES
export const AuthorizationError = core.AuthorizationError
export const ledgerProblems = core.ledgerProblems
export const verifyCase = core.verifyCase
export const verifyManifest = core.verifyManifest
export const assertManifestAuthorized = core.assertManifestAuthorized
export const hasConsentedCases = core.hasConsentedCases
export const isPrivatePath = core.isPrivatePath
export const isContained = core.isContained
export const canonicalPath = core.canonicalPath
export const assertPrivatePath = core.assertPrivatePath
export const withdrawalImpact = core.withdrawalImpact

/**
 * Checks several actions for the same cases and throws one AuthorizationError listing every problem. The live
 * benchmark needs both `external_request` and `record_output` before it starts: it writes per-case results, so a
 * batch whose outputs may not be kept is not sent. Neither scope implies the other; both are checked.
 */
export function assertActionsAuthorized(input: Omit<VerifyInput, 'action'> & { cases: BenchmarkCase[] }, actions: AuthorizationAction[]): void {
  const seen = new Set<string>()
  const problems: AuthorizationProblem[] = []
  for (const action of actions) {
    for (const problem of verifyManifest({ ...input, action }).problems) {
      const key = `${problem.case_id ?? ''}:${problem.code}`
      if (!seen.has(key)) { seen.add(key); problems.push(problem) }
    }
  }
  if (problems.length > 0) throw new AuthorizationError(problems)
}

/**
 * Writes the files of a run. When `privateRequired` (any consented case), every directory is checked before it is
 * created and again after, and every file before it is written: it must lie strictly inside benchmark/data/ or
 * benchmark/results/, with no link or junction (including a dangling one, or the private folder itself) leading
 * elsewhere. Otherwise it writes exactly as before. This is a check made immediately before each write, not a lock:
 * someone who can change the folders while a run writes can still race it, so the folders need trusted local access.
 */
export function artifactWriter(root: string, privateRequired: boolean): { mkdir: (dir: string, what: string) => void; write: (file: string, content: string, what: string) => void } {
  const check = (target: string, what: string, options?: { allowRoot?: boolean }) => {
    if (privateRequired) assertPrivatePath(root, target, what, options)
  }
  return {
    mkdir(dir, what) {
      check(dir, what, { allowRoot: true })
      mkdirSync(dir, { recursive: true })
      check(dir, what, { allowRoot: true })
    },
    write(file, content, what) {
      check(path.dirname(file), what, { allowRoot: true })
      check(file, what)
      writeFileSync(file, content)
    },
  }
}

export function isAuthorizationError(error: unknown): error is Error & { code: string; problems: AuthorizationProblem[] } {
  return error instanceof core.AuthorizationError
}

/** Where the permission records of a ledger live: `permissions/` next to the ledger file. */
export function permissionsDirOf(ledgerPath: string): string {
  return path.join(path.dirname(ledgerPath), 'permissions')
}

/** What an evaluation needs to check consented cases: the private ledger and, where available, the images. */
export interface AuthorizationContext {
  ledgerPath: string
  imageDir?: string
  today?: string
}

/**
 * Wraps the function that sends a case to the model so that a consented case is
 * checked again, against the ledger and the image files as they are now,
 * immediately before its request. A refused case never reaches `analyze`: the
 * wrapper throws an AuthorizationError (code `authorization_refused`) instead.
 * Cases of every other source pass straight through, as before.
 */
export function gateConsentedAnalyze(
  analyze: AnalyzeFn,
  input: {
    cases: BenchmarkCase[]
    manifestDataset?: string
    ledgerPath?: string
    imageDir: string
    provider: string
    today?: () => string
    /**
     * Further actions to check at the same moment, for workflows that keep what the request returns (the live
     * benchmark passes `record_output`). Each is checked on its own; none is implied by `external_request`.
     */
    alsoRequire?: AuthorizationAction[]
    /**
     * SHA-256 of the original bytes each case's images were prepared from, read once in `prepare()`. When given (the
     * live benchmark always gives them), the bytes about to be sent must derive from exactly the authorized files,
     * whatever the files on disk say now. The request itself carries the deterministic server-side normalisation
     * of those bytes (normalizeImage), as production sends; the authorization covers the original files.
     */
    suppliedHashes?: ReadonlyMap<string, readonly string[]>
  }
): AnalyzeFn {
  const byId = new Map(input.cases.map((benchmarkCase) => [benchmarkCase.id, benchmarkCase]))
  return async (call) => {
    const benchmarkCase = byId.get(call.caseId)
    if (benchmarkCase?.source === CONSENTED_SOURCE) {
      const now = input.today ? { today: input.today() } : {}
      for (const action of input.alsoRequire ?? []) {
        const also = verifyManifest({ cases: [benchmarkCase], manifestDataset: input.manifestDataset, ledgerPath: input.ledgerPath, action, imageDir: input.imageDir, permissionsDir: input.ledgerPath ? permissionsDirOf(input.ledgerPath) : undefined, provider: input.provider, ...now })
        if (!also.ok) throw new AuthorizationError(also.problems)
      }
      const result = verifyManifest({
        cases: [benchmarkCase],
        manifestDataset: input.manifestDataset,
        ledgerPath: input.ledgerPath,
        action: 'external_request',
        imageDir: input.imageDir,
        permissionsDir: input.ledgerPath ? permissionsDirOf(input.ledgerPath) : undefined,
        provider: input.provider,
        requireImages: true,
        ...(input.suppliedHashes ? { suppliedHashes: input.suppliedHashes.get(benchmarkCase.id) ?? [], requireSuppliedHashes: true } : {}),
        ...now,
      })
      if (!result.ok) throw new AuthorizationError(result.problems)
    }
    return analyze(call)
  }
}
