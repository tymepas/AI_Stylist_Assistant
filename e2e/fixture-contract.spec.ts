import { expect, test } from './support/test'
import { computeVerdict } from '@/lib/services/analysisService'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { checkAnalysisResponse } from '@/lib/services/analysisResponseValidation'
import { buildOutfitComponents } from '@/lib/services/outfitComponentsService'
import { buildShoppingAdvisor } from '@/lib/services/shoppingAdvisorService'
import { buildVisualEvidence } from '@/lib/services/visualEvidenceService'
import { garmentCountProblem } from '@/lib/constants/garmentModes'
import { isKnownOccasion, occasionContextOf } from '@/lib/constants/occasionProfiles'
import { MOCK_PROFILE_FULL } from '@/lib/constants/mockProfile'
import { validateAIStyleProfile } from '@/lib/services/openai/aiStyleProfileSchema'
import type { CompleteAnalysisResult } from '@/types/schema'
import { COMPLETE_SCENARIOS, ERROR_SCENARIOS, completeScenario, errorScenario, unableToAnalyzeScenario, type Scenario } from './support/scenarios'

/**
 * The response fixtures must be what the real API would send.
 *
 * These tests use no browser. Each one takes a fixture apart into the blocks a
 * model returns, runs them through the application's own validation and
 * assembly code (the same functions app/api/[[...path]]/route.js calls), and
 * requires the outcome to equal the fixture exactly.
 *
 * So a fixture cannot contain a value production validation would refuse, a
 * verdict the formula would not compute, or a consistency flag the checks
 * would not raise. If the response contract changes, these tests fail until
 * the fixtures are brought in line. Nothing in the application is relaxed to
 * make a fixture pass: the fixtures follow the application.
 */

/** What the server would build for this request from the blocks contained in the fixture. */
function rebuild(scenario: Scenario<CompleteAnalysisResult>): CompleteAnalysisResult {
  const { request, body, format } = scenario
  const { garmentMode, garmentCount, styleDna, stylePreferences, occasion } = request

  // The shopping advisor as a model returns it: the recommendations and nothing else.
  const advisor = buildShoppingAdvisor(
    body.shopping_advisor.availability === 'available' ? { recommendations: body.shopping_advisor.recommendations } : undefined,
    styleDna
  )
  if (format === 'analysis-output/1') return buildCompleteAnalysisResult(body.dimensions, advisor)

  const visual = buildVisualEvidence({
    rawObservations: body.observations?.availability === 'available' ? { images: body.observations.images, ...(body.observations.views ? { views: body.observations.views } : {}) } : undefined,
    rawEvidence: body.evidence && body.evidence.availability !== 'unavailable' ? body.evidence.dimensions : undefined,
    dimensions: body.dimensions,
    garmentMode,
    garmentCount,
    hasStyleDna: styleDna,
    styleProfile: stylePreferences,
  })

  if (format === 'analysis-output/3') {
    // Before occasion context and consistency flags existed.
    const { consistency: _notYetInThisFormat, ...result } = buildCompleteAnalysisResult(body.dimensions, advisor, { observations: visual.observations, evidence: visual.evidence })
    return result
  }

  const rawOutfit = body.outfit_components?.availability === 'available'
    ? body.outfit_components.items.map(({ contribution, ...item }) => ({ ...item, ...contribution }))
    : undefined
  return buildCompleteAnalysisResult(body.dimensions, advisor, {
    ...(garmentMode === 'single' ? {} : { garmentMode, outfitComponents: buildOutfitComponents(rawOutfit, garmentMode, garmentCount, undefined, visual.observations) }),
    observations: visual.observations,
    evidence: visual.evidence,
    occasionContext: occasionContextOf(occasion),
  })
}

test.describe('successful analyses', () => {
  for (const name of COMPLETE_SCENARIOS) {
    test(`${name} is exactly what the server builds for its request`, () => {
      const scenario = completeScenario(name)
      expect(scenario.status).toBe(200)
      expect(scenario.body.status).toBe('complete')
      expect(rebuild(scenario)).toEqual(scenario.body)
    })

    test(`${name} has the verdict the formula computes from its six ratings`, () => {
      const { body } = completeScenario(name)
      expect(computeVerdict(body.dimensions)).toEqual({ overall_recommendation: body.overall_recommendation, verdict_score: body.verdict_score })
    })

    test(`${name} is accepted by the browser with and without the current scoring version, unchanged`, () => {
      const { body } = completeScenario(name)
      for (const version of ['current', 'unversioned'] as const) {
        const checked = checkAnalysisResponse(JSON.parse(JSON.stringify(body)), version)
        expect(checked.ok && checked.result.status === 'complete' && [checked.result.overall_recommendation, checked.result.verdict_score], version).toEqual([body.overall_recommendation, body.verdict_score])
      }
    })
  }
})

test.describe('requests', () => {
  for (const name of [...COMPLETE_SCENARIOS, ...ERROR_SCENARIOS, 'unable-to-analyze'] as const) {
    test(`${name} describes a request the form can produce`, () => {
      const scenario = name === 'unable-to-analyze' ? unableToAnalyzeScenario() : name.startsWith('error-') ? errorScenario(name as (typeof ERROR_SCENARIOS)[number]) : completeScenario(name as (typeof COMPLETE_SCENARIOS)[number])
      expect(isKnownOccasion(scenario.request.occasion)).toBe(true)
      expect(garmentCountProblem(scenario.request.garmentMode, scenario.request.garmentCount)).toBeNull()
    })
  }
})

test('the Style DNA profile stored for tests passes the profile schema', () => {
  expect(() => validateAIStyleProfile({ ...MOCK_PROFILE_FULL, generated_at_utc: '2026-11-01T10:00:00.000Z' })).not.toThrow()
})

test('error fixtures have the shape of an API error', () => {
  for (const name of ERROR_SCENARIOS) {
    const scenario = errorScenario(name)
    expect(scenario.status, name).toBeGreaterThanOrEqual(400)
    expect(typeof scenario.body.error, name).toBe('string')
  }
})

test('the unable-to-analyze fixture has the fields the page reads', () => {
  const { status, body } = unableToAnalyzeScenario()
  expect(status).toBe(200)
  expect(body).toEqual({ status: 'unable_to_analyze', reason: expect.any(String), confidence: 'Low', next_step: expect.any(String) })
})
