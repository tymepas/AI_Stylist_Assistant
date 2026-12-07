/**
 * Objective checks on one case of a browser evaluation: what the browser sent,
 * what the API answered, and whether that answer is internally valid.
 *
 * Everything here is measurable. Nothing here judges whether a rating or an
 * explanation is good fashion advice: that is a human's review, and the report
 * marks it as pending.
 *
 * The validity of a response is decided by the application's own code and
 * nothing else: `checkAnalysisResponse` (the validation the analysis page runs
 * at its trust boundary, which compares the verdict with `computeVerdict`),
 * and the header parsers the page uses. No second verdict calculation exists
 * here, and an invalid response is reported, never repaired.
 *
 * Pure logic, unit tested with Jest (tests/browser-eval).
 */

import { analysisModeFromHeader, type AnalysisMode } from '@/lib/services/analysisProvenance'
import { checkAnalysisResponse } from '@/lib/services/analysisResponseValidation'
import { CURRENT_SCORING_VERSION, scoringVersionFromHeader } from '@/lib/services/scoringVersion'
import type { AnalysisResult, CompleteAnalysisResult } from '@/types/schema'
import type { EvalCase } from './manifest'

export type CheckStatus = 'pass' | 'fail' | 'not_applicable'
/** `technical`: did the browser workflow run as intended. `integrity`: is the answer valid and complete. */
export type CheckCategory = 'technical' | 'integrity'

export interface Check {
  id: string
  category: CheckCategory
  status: CheckStatus
  /** A fixed phrase or a count. Never text from a response. */
  detail?: string
}

/** What the runner saw on the network for one case. */
export interface CapturedExchange {
  /** POST /api/analyze requests the page attempted, including any the runner blocked. */
  analyzeRequests: number
  /** Attempts after the first. The runner aborts them before they leave the browser. */
  blockedAnalyzeRequests: number
  /** Any other /api request, as `METHOD /path`. The runner aborts them: this pilot uses no other endpoint. */
  blockedApiRequests: string[]
  /** Requests to another origin. The runner aborts them. */
  blockedExternalRequests: number
  request: {
    fields: Record<string, string>
    files: Array<{ field: string; bytes: number }>
  } | null
  response: {
    status: number
    /** Header values exactly as received; null when the header is absent. */
    analysisMode: string | null
    scoringVersion: string | null
    requestId: string | null
    /** The parsed JSON body, or undefined when the body was not JSON. */
    body: unknown
  } | null
}

export type ExchangeOutcome =
  | 'complete'
  | 'abstained'
  | 'spend_or_rate_limit_refusal'
  | 'http_error'
  | 'invalid_response'
  | 'integrity_refused'
  | 'no_response'

export interface ExchangeEvaluation {
  outcome: ExchangeOutcome
  /** What X-Verdict-Analysis-Mode said, read with the application's parser. `none`: no successful response to read it from. */
  provenance: AnalysisMode | 'none'
  /** The validated result, exactly as the analysis page would accept it. Null when it was refused or absent. */
  result: AnalysisResult | null
  checks: Check[]
  /** Why the batch must stop after this case, or null. A fixed code. */
  stop: string | null
}

const pass = (id: string, category: CheckCategory, detail?: string): Check => ({ id, category, status: 'pass', ...(detail ? { detail } : {}) })
const fail = (id: string, category: CheckCategory, detail?: string): Check => ({ id, category, status: 'fail', ...(detail ? { detail } : {}) })
const notApplicable = (id: string, category: CheckCategory, detail?: string): Check => ({ id, category, status: 'not_applicable', ...(detail ? { detail } : {}) })
const verdict = (id: string, category: CheckCategory, ok: boolean, detail?: string): Check => (ok ? pass(id, category) : fail(id, category, detail))

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && new Set(a).size === a.length && a.every((value) => b.includes(value))
}

function stringList(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? (value as string[]) : null
}

/** The request the browser sent, compared with the case. Field values are compared, never reported. */
function requestChecks(entry: EvalCase, exchange: CapturedExchange): Check[] {
  const checks: Check[] = [
    verdict('exactly_one_analysis_request', 'technical', exchange.analyzeRequests === 1 && exchange.blockedAnalyzeRequests === 0, `${exchange.analyzeRequests} attempted, ${exchange.blockedAnalyzeRequests} blocked`),
    verdict('no_other_api_request', 'technical', exchange.blockedApiRequests.length === 0, `${exchange.blockedApiRequests.length} blocked`),
  ]
  const request = exchange.request
  if (!request) return [...checks, fail('request_captured', 'technical', 'no analysis request was seen')]

  const photos = request.files.filter((file) => file.field === 'photo')
  const garments = request.files.filter((file) => file.field === 'garment')
  let profile: Record<string, unknown> | null = null
  try {
    const parsed: unknown = JSON.parse(request.fields.styleProfile ?? '')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) profile = parsed as Record<string, unknown>
  } catch {
    profile = null
  }
  const styles = profile ? stringList(profile.preferredStyles) : null
  const colours = profile ? stringList(profile.favoriteColors) : null

  return [
    ...checks,
    verdict('request_occasion_matches_case', 'technical', request.fields.occasion === entry.occasion),
    verdict('request_garment_mode_matches_case', 'technical', request.fields.garmentMode === entry.mode),
    verdict(
      'request_image_count_matches_case',
      'technical',
      photos.length === 1 && garments.length === entry.garments.length && [...photos, ...garments].every((file) => file.bytes > 0) && request.files.length === 1 + entry.garments.length,
      `${photos.length} personal photo(s), ${garments.length} garment image(s) sent; 1 and ${entry.garments.length} expected`
    ),
    verdict('request_style_preferences_match_case', 'technical', styles !== null && sameSet(styles, entry.stylePreferences)),
    verdict('request_favorite_colors_match_case', 'technical', colours !== null && sameSet(colours, entry.favoriteColors)),
    verdict('request_has_no_style_dna', 'technical', !('aiStyleProfile' in request.fields)),
  ]
}

/** Checks that only apply to a complete, validated result. */
function completeResultChecks(entry: EvalCase, result: CompleteAnalysisResult): Check[] {
  const observations = result.observations
  const evidence = result.evidence
  const outfit = result.outfit_components
  const count = entry.garments.length

  const checks: Check[] = [
    verdict('result_garment_mode_matches_case', 'integrity', (result.garment_mode ?? 'single') === entry.mode),
    verdict('occasion_context_is_the_selected_occasion', 'integrity', result.occasion_context?.occasion === entry.occasion, result.occasion_context ? 'a different occasion' : 'occasion context absent'),
    observations === undefined
      ? fail('observations_cover_every_garment_image', 'integrity', 'observations absent')
      : observations.availability !== 'available'
        ? fail('observations_cover_every_garment_image', 'integrity', 'observations unavailable')
        : verdict('observations_cover_every_garment_image', 'integrity', observations.images.length === count, `${observations.images.length} observed, ${count} sent`),
    evidence === undefined
      ? fail('rating_evidence_available', 'integrity', 'evidence absent')
      : verdict('rating_evidence_available', 'integrity', evidence.availability === 'available', `evidence ${evidence.availability}`),
  ]

  if (entry.mode === 'outfit_items') {
    checks.push(
      outfit === undefined || outfit.availability !== 'available'
        ? fail('outfit_items_cover_every_image', 'integrity', outfit ? 'outfit notes unavailable' : 'outfit notes absent')
        : verdict('outfit_items_cover_every_image', 'integrity', outfit.items.length === count, `${outfit.items.length} items, ${count} sent`)
    )
  } else {
    checks.push(notApplicable('outfit_items_cover_every_image', 'integrity', 'not an outfit case'))
  }

  if (entry.mode === 'same_garment_views') {
    checks.push(verdict('views_block_present', 'integrity', observations?.availability === 'available' && observations.views !== undefined, 'no statement about whether the views show one garment'))
  } else {
    checks.push(notApplicable('views_block_present', 'integrity', 'not a multiple-view case'))
  }
  return checks
}

/**
 * Evaluates what was captured for one case against the case and the mode the
 * run expects (`mock` for a mock run, `openai` for a live run).
 *
 * `stop` is set when the batch must not continue: a request count other than
 * one, provenance that is not the expected one, a refusal by the spend guard
 * or a rate limit, any other HTTP error, a response the application's
 * validation refuses, or no response at all. None of these is retried.
 */
export function evaluateExchange(entry: EvalCase, expectedProvenance: 'mock' | 'openai', exchange: CapturedExchange): ExchangeEvaluation {
  const checks = requestChecks(entry, exchange)
  let stop: string | null = null
  if (exchange.analyzeRequests !== 1 || exchange.blockedAnalyzeRequests > 0) stop = 'unexpected_request_count'
  else if (exchange.blockedApiRequests.length > 0) stop = 'unexpected_api_request'

  const response = exchange.response
  if (!response) {
    checks.push(fail('response_received', 'technical', 'no response before the timeout'))
    return { outcome: 'no_response', provenance: 'none', result: null, checks, stop: stop ?? 'no_response' }
  }
  checks.push(pass('response_received', 'technical'))

  if (response.status !== 200) {
    checks.push(fail('response_status_is_200', 'technical', `HTTP ${response.status}`))
    // 429 and 503 are what the spend guard and the rate limits answer (lib/spend/spendGuard.ts).
    const refusal = response.status === 429 || response.status === 503
    return { outcome: refusal ? 'spend_or_rate_limit_refusal' : 'http_error', provenance: 'none', result: null, checks, stop: stop ?? (refusal ? 'spend_guard_or_rate_limit_refusal' : 'http_error') }
  }
  checks.push(pass('response_status_is_200', 'technical'))

  const provenance = analysisModeFromHeader(response.analysisMode)
  checks.push(verdict('provenance_is_the_expected_mode', 'technical', provenance === expectedProvenance, `received ${provenance}, expected ${expectedProvenance}`))
  if (provenance !== expectedProvenance) stop = stop ?? 'unexpected_analysis_mode'

  const scoringVersion = scoringVersionFromHeader(response.scoringVersion)
  const checked = checkAnalysisResponse(response.body, scoringVersion)
  if (!checked.ok) {
    checks.push(fail('response_schema_valid', 'integrity', checked.problem))
    const integrity = checked.problem === 'verdict_mismatch' || checked.problem === 'unsupported_scoring_version'
    checks.push(checked.problem === 'verdict_mismatch' ? fail('verdict_matches_deterministic_scoring', 'integrity', 'score or band is not what computeVerdict gives for the ratings') : notApplicable('verdict_matches_deterministic_scoring', 'integrity', 'not reached'))
    return { outcome: integrity ? 'integrity_refused' : 'invalid_response', provenance, result: null, checks, stop: stop ?? (integrity ? 'response_integrity_failure' : 'invalid_response') }
  }
  checks.push(pass('response_schema_valid', 'integrity'))

  const result = checked.result
  if (result.status === 'unable_to_analyze') {
    checks.push(
      notApplicable('verdict_matches_deterministic_scoring', 'integrity', 'an abstention has no verdict'),
      verdict('scoring_version_header_fits_result', 'integrity', response.scoringVersion === null, 'an abstention must not carry a scoring version')
    )
    return { outcome: 'abstained', provenance, result, checks, stop }
  }

  checks.push(
    // checkAnalysisResponse refuses a complete result whose score or band differs from computeVerdict, so reaching here is the pass.
    pass('verdict_matches_deterministic_scoring', 'integrity'),
    verdict('scoring_version_header_fits_result', 'integrity', response.scoringVersion === CURRENT_SCORING_VERSION, response.scoringVersion === null ? 'header absent' : 'not the current scoring version'),
    ...completeResultChecks(entry, result)
  )
  return { outcome: 'complete', provenance, result, checks, stop }
}

/** How each optional block of a complete result came back: an unavailable block is not the same as an empty one. */
export interface BlockAvailability {
  observations: 'available' | 'unavailable' | 'absent'
  evidence: 'available' | 'partial' | 'unavailable' | 'absent'
  outfit_components: 'available' | 'unavailable' | 'absent' | 'not_applicable'
  occasion_context: 'present' | 'absent'
  consistency_flags: number | 'absent'
  shopping_advisor: 'available' | 'requires_style_dna' | 'unavailable'
}

export function blockAvailability(entry: EvalCase, result: CompleteAnalysisResult): BlockAvailability {
  return {
    observations: result.observations?.availability ?? 'absent',
    evidence: result.evidence?.availability ?? 'absent',
    outfit_components: entry.mode !== 'outfit_items' ? 'not_applicable' : result.outfit_components ? (result.outfit_components.availability === 'available' ? 'available' : 'unavailable') : 'absent',
    occasion_context: result.occasion_context ? 'present' : 'absent',
    consistency_flags: result.consistency ? result.consistency.flags.length : 'absent',
    shopping_advisor: result.shopping_advisor.availability,
  }
}

export type ExpectationStatus = 'no_expectation_supplied' | 'within_accepted_bands' | 'outside_accepted_bands' | 'not_comparable'

/**
 * Compares a result with the bands a human accepted for the case beforehand.
 * With no such bands there is nothing to compare: the runner never supplies an
 * expectation of its own. A result outside the accepted bands is a finding for
 * the reviewer, not a technical failure.
 */
export function compareExpectation(entry: EvalCase, result: AnalysisResult | null): { status: ExpectationStatus; detail: string } {
  if (!entry.acceptedVerdictBands) return { status: 'no_expectation_supplied', detail: 'No accepted verdict bands were supplied for this case.' }
  if (!result || result.status !== 'complete') return { status: 'not_comparable', detail: 'There is no verdict to compare.' }
  const within = entry.acceptedVerdictBands.includes(result.overall_recommendation)
  return { status: within ? 'within_accepted_bands' : 'outside_accepted_bands', detail: `Accepted: ${entry.acceptedVerdictBands.join(', ')}. Received: ${result.overall_recommendation}.` }
}

/** `fail` when any applicable check failed; `not_evaluated` when there are none. */
export function overallStatus(checks: readonly Check[]): 'pass' | 'fail' | 'not_evaluated' {
  const applicable = checks.filter((check) => check.status !== 'not_applicable')
  if (applicable.length === 0) return 'not_evaluated'
  return applicable.some((check) => check.status === 'fail') ? 'fail' : 'pass'
}
