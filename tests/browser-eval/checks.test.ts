/**
 * Browser evaluation runner: objective checks on one case.
 *
 * The responses are the end-to-end tests' fixtures, which are what the real
 * server code builds. Validity is decided by the application's own
 * `checkAnalysisResponse`; these tests show what the runner concludes from it
 * and when it stops a batch.
 */

import { describe, expect, it } from '@jest/globals'
import { blockAvailability, compareExpectation, evaluateExchange, overallStatus, type Check, type ExchangeEvaluation } from '@/browser-eval/checks'
import type { EvalCase } from '@/browser-eval/manifest'
import type { CompleteAnalysisResult } from '@/types/schema'
import { cases, exchangeFor, responseFixture } from '@/tests/helpers/browserEval'

const [single, views, outfit] = cases()

/** A case whose inputs are those of a response fixture, so the fixture is a valid answer to it. */
function caseFor(fixture: ReturnType<typeof responseFixture>, base: EvalCase): EvalCase {
  return { ...base, occasion: fixture.request.occasion, mode: fixture.request.garmentMode, garments: base.garments.slice(0, fixture.request.garmentCount) }
}

function failed(evaluation: ExchangeEvaluation): string[] {
  return evaluation.checks.filter((check) => check.status === 'fail').map((check) => check.id)
}

const full = responseFixture('single-garment-full')
const fullCase = caseFor(full, single)

describe('a valid answer', () => {
  it('passes every check for a complete single-garment result with mock provenance', () => {
    const evaluation = evaluateExchange(fullCase, 'mock', exchangeFor(fullCase, full.body))
    expect(evaluation).toMatchObject({ outcome: 'complete', provenance: 'mock', stop: null })
    expect(failed(evaluation)).toEqual([])
    expect(overallStatus(evaluation.checks)).toBe('pass')
    expect(evaluation.result).toMatchObject({ status: 'complete', overall_recommendation: full.body.overall_recommendation, verdict_score: full.body.verdict_score })
    expect(evaluation.checks.find((check) => check.id === 'verdict_matches_deterministic_scoring')?.status).toBe('pass')
  })

  it('passes for two views and for a three-item outfit, with the blocks each mode needs', () => {
    const viewsFixture = responseFixture('garment-views-differences')
    const viewsCase = caseFor(viewsFixture, views)
    const viewsEvaluation = evaluateExchange(viewsCase, 'openai', exchangeFor(viewsCase, viewsFixture.body, { analysisMode: 'openai' }))
    expect([viewsEvaluation.outcome, viewsEvaluation.provenance, viewsEvaluation.stop]).toEqual(['complete', 'openai', null])
    expect(viewsEvaluation.checks.find((check) => check.id === 'views_block_present')?.status).toBe('pass')

    const outfitFixture = responseFixture('outfit-items-contributions')
    const outfitCase = caseFor(outfitFixture, outfit)
    const outfitEvaluation = evaluateExchange(outfitCase, 'openai', exchangeFor(outfitCase, outfitFixture.body, { analysisMode: 'openai' }))
    expect(outfitEvaluation.stop).toBeNull()
    expect(outfitEvaluation.checks.find((check) => check.id === 'outfit_items_cover_every_image')?.status).toBe('pass')
    expect(blockAvailability(outfitCase, outfitEvaluation.result as CompleteAnalysisResult)).toMatchObject({ outfit_components: 'available', observations: 'available', occasion_context: 'present' })
  })

  it('treats an abstention as a valid outcome with no verdict to check', () => {
    const fixture = responseFixture('unable-to-analyze')
    const evaluation = evaluateExchange(single, 'mock', exchangeFor(single, fixture.body, { scoringVersion: null }))
    expect(evaluation).toMatchObject({ outcome: 'abstained', stop: null, result: { status: 'unable_to_analyze' } })
    expect(failed(evaluation)).toEqual([])
    expect(evaluation.checks.find((check) => check.id === 'verdict_matches_deterministic_scoring')?.status).toBe('not_applicable')
    // An abstention that carries a scoring version is not what the application sends.
    expect(failed(evaluateExchange(single, 'mock', exchangeFor(single, fixture.body)))).toEqual(['scoring_version_header_fits_result'])
  })

  it('reports degraded optional blocks as integrity findings without stopping the batch', () => {
    const fixture = responseFixture('outfit-items-optional-blocks-unavailable')
    const degradedCase = caseFor(fixture, outfit)
    const evaluation = evaluateExchange(degradedCase, 'openai', exchangeFor(degradedCase, fixture.body, { analysisMode: 'openai' }))
    expect([evaluation.outcome, evaluation.stop]).toEqual(['complete', null])
    expect(failed(evaluation)).toEqual(['observations_cover_every_garment_image', 'rating_evidence_available', 'outfit_items_cover_every_image'])
    expect(evaluation.checks.filter((check) => check.status === 'fail').every((check) => check.category === 'integrity')).toBe(true)
    expect(overallStatus(evaluation.checks)).toBe('fail')
    // Unavailable is reported as unavailable, never as empty.
    expect(blockAvailability(degradedCase, evaluation.result as CompleteAnalysisResult)).toMatchObject({ observations: 'unavailable', evidence: 'unavailable', outfit_components: 'unavailable', shopping_advisor: 'unavailable' })
  })
})

describe('stop conditions', () => {
  it('stops on an unexpected analysis mode: mock in a live run, openai in a mock run, or none', () => {
    const mockInLive = evaluateExchange(fullCase, 'openai', exchangeFor(fullCase, full.body, { analysisMode: 'mock' }))
    expect([mockInLive.provenance, mockInLive.stop, failed(mockInLive)]).toEqual(['mock', 'unexpected_analysis_mode', ['provenance_is_the_expected_mode']])
    expect(evaluateExchange(fullCase, 'mock', exchangeFor(fullCase, full.body, { analysisMode: 'openai' })).stop).toBe('unexpected_analysis_mode')
    for (const header of [null, '', 'OpenAI', 'mock, openai', 'live']) {
      const evaluation = evaluateExchange(fullCase, 'openai', exchangeFor(fullCase, full.body, { analysisMode: header }))
      expect([evaluation.provenance, evaluation.stop]).toEqual(['unknown', 'unexpected_analysis_mode'])
    }
  })

  it('stops on any request count other than one, and on any other API request', () => {
    const twice = { ...exchangeFor(fullCase, full.body), analyzeRequests: 2, blockedAnalyzeRequests: 1 }
    expect(evaluateExchange(fullCase, 'mock', twice)).toMatchObject({ stop: 'unexpected_request_count' })
    expect(failed(evaluateExchange(fullCase, 'mock', twice))).toEqual(['exactly_one_analysis_request'])
    const profile = { ...exchangeFor(fullCase, full.body), blockedApiRequests: ['POST /api/generate-profile'] }
    expect(evaluateExchange(fullCase, 'mock', profile)).toMatchObject({ stop: 'unexpected_api_request' })
  })

  it.each([
    [429, 'spend_or_rate_limit_refusal', 'spend_guard_or_rate_limit_refusal'],
    [503, 'spend_or_rate_limit_refusal', 'spend_guard_or_rate_limit_refusal'],
    [500, 'http_error', 'http_error'],
    [502, 'http_error', 'http_error'],
    [403, 'http_error', 'http_error'],
  ])('stops on HTTP %i without reading a result', (status, outcome, stop) => {
    const evaluation = evaluateExchange(fullCase, 'openai', exchangeFor(fullCase, { error: 'service_unavailable', message: 'x' }, { status, analysisMode: null, scoringVersion: null }))
    expect(evaluation).toMatchObject({ outcome, stop, result: null, provenance: 'none' })
  })

  it('stops on a verdict that is not what computeVerdict gives, and never shows either verdict', () => {
    const tampered = { ...full.body, overall_recommendation: 'Not Recommended', verdict_score: 2.3 }
    const evaluation = evaluateExchange(fullCase, 'openai', exchangeFor(fullCase, tampered, { analysisMode: 'openai' }))
    expect(evaluation).toMatchObject({ outcome: 'integrity_refused', stop: 'response_integrity_failure', result: null })
    expect(failed(evaluation)).toEqual(['response_schema_valid', 'verdict_matches_deterministic_scoring'])
  })

  it('stops on an unsupported scoring version and on a body that is not a result', () => {
    expect(evaluateExchange(fullCase, 'openai', exchangeFor(fullCase, full.body, { analysisMode: 'openai', scoringVersion: 'verdict-score/2' }))).toMatchObject({ outcome: 'integrity_refused', stop: 'response_integrity_failure' })
    for (const body of [undefined, 'text', { status: 'complete' }, { status: 'done' }, { ...full.body, dimensions: { ...(full.body.dimensions as object), color: { rating: 'Superb', reason: '', confidence: 'High' } } }]) {
      expect(evaluateExchange(fullCase, 'openai', exchangeFor(fullCase, body, { analysisMode: 'openai' }))).toMatchObject({ outcome: 'invalid_response', stop: 'invalid_response', result: null })
    }
  })

  it('stops when a submitted request got no response: it may have reached the model and is not repeated', () => {
    const evaluation = evaluateExchange(fullCase, 'openai', { ...exchangeFor(fullCase, full.body), response: null })
    expect(evaluation).toMatchObject({ outcome: 'no_response', stop: 'no_response', provenance: 'none' })
  })
})

describe('what the browser sent', () => {
  function withRequest(change: (request: NonNullable<ReturnType<typeof exchangeFor>['request']>) => void): string[] {
    const exchange = exchangeFor(fullCase, full.body)
    change(exchange.request as NonNullable<typeof exchange.request>)
    return failed(evaluateExchange(fullCase, 'mock', exchange))
  }

  it('fails when the occasion, the mode, the images or the preferences are not those of the case', () => {
    expect(withRequest((request) => { request.fields.occasion = 'Office Work' })).toEqual(['request_occasion_matches_case'])
    expect(withRequest((request) => { request.fields.garmentMode = 'outfit_items' })).toEqual(['request_garment_mode_matches_case'])
    expect(withRequest((request) => { request.files.push({ field: 'garment', bytes: 10 }) })).toEqual(['request_image_count_matches_case'])
    expect(withRequest((request) => { request.files[1].bytes = 0 })).toEqual(['request_image_count_matches_case'])
    expect(withRequest((request) => { request.fields.styleProfile = JSON.stringify({ preferredStyles: ['Classic', 'Trendy'], favoriteColors: ['Navy', 'Black', 'Beige'], occasionPreferences: [] }) })).toEqual(['request_style_preferences_match_case'])
    expect(withRequest((request) => { request.fields.styleProfile = JSON.stringify({ preferredStyles: ['Classic'], favoriteColors: ['Navy'], occasionPreferences: [] }) })).toEqual(['request_favorite_colors_match_case'])
    expect(withRequest((request) => { request.fields.styleProfile = 'not json' })).toEqual(['request_style_preferences_match_case', 'request_favorite_colors_match_case'])
  })

  it('fails when a Style DNA profile was sent', () => {
    expect(withRequest((request) => { request.fields.aiStyleProfile = '{}' })).toEqual(['request_has_no_style_dna'])
  })

  it('fails when the result is for another mode or another occasion than the case', () => {
    const otherOccasion = { ...fullCase, occasion: 'Client Meeting' }
    expect(failed(evaluateExchange(otherOccasion, 'mock', exchangeFor(otherOccasion, full.body)))).toEqual(['occasion_context_is_the_selected_occasion'])
  })
})

describe('expectations and overall status', () => {
  const result = evaluateExchange(fullCase, 'mock', exchangeFor(fullCase, full.body)).result

  it('compares only with bands a human supplied, and never supplies one', () => {
    expect(compareExpectation(fullCase, result).status).toBe('no_expectation_supplied')
    expect(compareExpectation({ ...fullCase, acceptedVerdictBands: ['Highly Recommended', 'Recommended'] }, result).status).toBe('within_accepted_bands')
    expect(compareExpectation({ ...fullCase, acceptedVerdictBands: ['Not Recommended'] }, result).status).toBe('outside_accepted_bands')
    expect(compareExpectation({ ...fullCase, acceptedVerdictBands: ['Recommended'] }, null).status).toBe('not_comparable')
  })

  it('is fail with any failed check, pass otherwise, and not evaluated with none', () => {
    const check = (status: Check['status']): Check => ({ id: 'x', category: 'technical', status })
    expect(overallStatus([check('pass'), check('not_applicable')])).toBe('pass')
    expect(overallStatus([check('pass'), check('fail')])).toBe('fail')
    expect(overallStatus([check('not_applicable')])).toBe('not_evaluated')
    expect(overallStatus([])).toBe('not_evaluated')
  })
})
