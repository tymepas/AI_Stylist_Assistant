/**
 * The deterministic scoring contract of a complete analysis (engineering backlog item E).
 *
 * `verdict-score/2` names the calculation in `computeVerdict()` (lib/services/analysisService.ts)
 * as it stands after backlog D: ratings Excellent 5, Good 4, Fair 3, Poor 2; weights occasion 30,
 * formality 25, style preference 20, color 15, seasonality 10; style consistency excluded; Unable to
 * Evaluate excluded and the remaining weights renormalised; the score rounded exactly half up to one
 * decimal with integer arithmetic; bands from 4.5, 3.5 and 2.5; and Consider Alternatives with a
 * score of 0 when no weighted dimension could be evaluated. (`verdict-score/1` would be the
 * floating-point calculation before backlog D; no server sends it and the browser does not support it.)
 *
 * It is not the API output schema, the storage schema, the model or the prompt version, and it is
 * not authentication: it says which calculation the server used, so that a browser can tell whether
 * it can check the verdict at all.
 *
 * The API route sets `X-Verdict-Scoring-Version` on a successful `POST /api/analyze` response whose
 * body is a complete result, mock or OpenAI alike. An `unable_to_analyze` response carries no verdict,
 * so it carries no scoring version either. Error responses and every other endpoint never carry it.
 * It is not part of the response body and is never stored.
 */

export const SCORING_VERSION_HEADER = 'X-Verdict-Scoring-Version'

/** The only scoring contract this browser can verify. */
export const CURRENT_SCORING_VERSION = 'verdict-score/2'

/**
 * What the browser knows about the scoring contract of a response.
 *
 * - `current`: exactly `verdict-score/2`.
 * - `unversioned`: no header at all, as from a deployment before backlog E. Not trusted: the result
 *   is accepted only if its score and band are exactly what the current calculation gives.
 * - `unsupported`: any other value, including an empty one, a different version, a different case or
 *   several values combined into one. A complete result is refused; nothing is coerced.
 */
export type ScoringVersionStatus = 'current' | 'unversioned' | 'unsupported'

/**
 * Reads the header value exactly as the Headers API returns it. Only the exact identifier is
 * recognised: no trimming, case folding or splitting. (The Headers API itself removes leading and
 * trailing whitespace, so that cannot be detected here, and joins repeated headers with ", ", which
 * is then not the identifier.)
 */
export function scoringVersionFromHeader(value: string | null | undefined): ScoringVersionStatus {
  if (value === null || value === undefined) return 'unversioned'
  return value === CURRENT_SCORING_VERSION ? 'current' : 'unsupported'
}
