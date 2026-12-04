/**
 * Report-level provenance of an analysis result (engineering backlog item A1).
 *
 * The API route sets `X-Verdict-Analysis-Mode` on a successful `POST /api/analyze`
 * response to the branch that produced the body: `mock` for a canned example,
 * `openai` for a model analysis. The browser reads it from the same response and
 * shows a fixed notice above the verdict of a mock result.
 *
 * The header is operational metadata about which server path ran. It is not
 * proof that a model interpreted the photos correctly, and it is not part of the
 * response body, the analysis schema or a saved summary.
 */

export const ANALYSIS_MODE_HEADER = 'X-Verdict-Analysis-Mode'

/** The values the server sends. Anything else the browser receives is `unknown`. */
export type ServerAnalysisMode = 'mock' | 'openai'

/**
 * What the browser knows about where a result came from. `unknown` covers a
 * missing, empty, unexpected or combined header (for example a response from an
 * older deployment); it is never evidence of a live analysis.
 */
export type AnalysisMode = ServerAnalysisMode | 'unknown'

/**
 * Reads the header value exactly as received. Only the two documented values
 * are recognised: no trimming, case folding or splitting, so a value that
 * several headers were combined into (`mock, openai`) is `unknown`.
 */
export function analysisModeFromHeader(value: string | null | undefined): AnalysisMode {
  return value === 'mock' || value === 'openai' ? value : 'unknown'
}
