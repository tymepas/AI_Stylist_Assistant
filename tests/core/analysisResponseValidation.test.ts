/**
 * Validation of analysis responses at the browser's trust boundary
 * (lib/services/analysisResponseValidation.ts).
 *
 * Core fields are all-or-nothing: a complete result is shown exactly as
 * received or refused. Optional blocks degrade on their own, as the server
 * degrades them. Nothing is recomputed, invented or repaired.
 */

import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { checkAnalysisResponse, sanitizeEvidence, sanitizeObservations, sanitizeOutfitComponents, sanitizeShoppingAdvisor } from '@/lib/services/analysisResponseValidation'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import type { CompleteAnalysisResult, ShoppingRecommendation } from '@/types/schema'
import { allRated, VALID_RECOMMENDATION } from '../helpers/fixtures'

const FIXTURES = path.join(__dirname, '..', '..', 'e2e', 'fixtures', 'analysis-responses')
const fixture = (name: string) => JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), 'utf8')) as { format: string; status: number; body: Record<string, unknown> }

function valid(): CompleteAnalysisResult {
  return buildCompleteAnalysisResult(allRated('Good'), { availability: 'available', recommendations: [VALID_RECOMMENDATION as ShoppingRecommendation] })
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

describe('complete results', () => {
  it('accepts every successful fixture, including the older analysis-output/1 and /3 formats, unchanged in its core', () => {
    const names = readdirSync(FIXTURES).filter((name) => name.endsWith('.json')).map((name) => name.replace(/\.json$/, ''))
    const complete = names.map((name) => ({ name, ...fixture(name) })).filter((entry) => entry.status === 200 && entry.body.status === 'complete')
    expect(complete.map((entry) => entry.format)).toEqual(expect.arrayContaining(['analysis-output/1', 'analysis-output/3', 'analysis-output/4']))

    for (const entry of complete) {
      const checked = checkAnalysisResponse(entry.body)
      expect({ name: entry.name, ok: checked.ok }).toEqual({ name: entry.name, ok: true })
      if (!checked.ok || checked.result.status !== 'complete') continue
      for (const key of ['dimensions', 'overall_recommendation', 'verdict_score', 'next_step', 'things_to_consider', 'analysis_based_on'] as const) {
        expect(checked.result[key]).toEqual(entry.body[key])
      }
    }
  })

  it('accepts a result assembled by the application and returns its optional blocks as they were', () => {
    const result = valid()
    const checked = checkAnalysisResponse(clone(result))
    expect(checked).toEqual({ ok: true, result })
  })

  // Until backlog E this test accepted a score and band that contradict the ratings (all Good, so 4.0
  // Recommended, sent as 4.4 Highly Recommended) to show they were never corrected. The requirement is
  // now both halves: a valid decision is kept exactly as received, and a contradictory one is refused,
  // still never corrected.
  it('keeps a valid score and band exactly as received, and refuses a contradictory pair instead of correcting it', () => {
    const accepted = checkAnalysisResponse(clone(valid()))
    expect(accepted.ok && accepted.result.status === 'complete' && [accepted.result.verdict_score, accepted.result.overall_recommendation]).toEqual([4, 'Recommended'])

    const body = { ...clone(valid()), verdict_score: 4.4, overall_recommendation: 'Highly Recommended' }
    expect(checkAnalysisResponse(body)).toEqual({ ok: false, problem: 'verdict_mismatch' })
  })

  it('accepts long text the server accepts: the browser is never stricter than the API about a paid result', () => {
    const body = clone(valid())
    const long = 'A considered explanation. '.repeat(400)
    body.dimensions.occasion.reason = long
    body.things_to_consider = Array.from({ length: 80 }, (_, index) => `Point ${index}: ${long}`)
    body.next_step = long
    const checked = checkAnalysisResponse(body)
    expect(checked.ok && checked.result.status === 'complete' && checked.result.dimensions.occasion.reason).toBe(long)
  })

  it('keeps an empty explanation as given; the report states it instead of inventing one', () => {
    const body = clone(valid())
    body.dimensions.style.reason = ''
    const checked = checkAnalysisResponse(body)
    expect(checked.ok && checked.result.status === 'complete' && checked.result.dimensions.style.reason).toBe('')
  })

  const REQUIRED: Array<[string, (body: Record<string, any>) => void]> = [
    ['dimensions', (body) => delete body.dimensions],
    ['one of the six dimensions', (body) => delete body.dimensions.style_preference_match],
    ['a rating', (body) => delete body.dimensions.color.rating],
    ['a rating outside the scale', (body) => (body.dimensions.color.rating = 'Amazing')],
    ['a confidence outside the scale', (body) => (body.dimensions.formality.confidence = 'Certain')],
    ['a reason that is not text', (body) => (body.dimensions.occasion.reason = 42)],
    ['the verdict score', (body) => delete body.verdict_score],
    ['a score as text', (body) => (body.verdict_score = '3.9')],
    ['a score that is not finite', (body) => (body.verdict_score = Number.POSITIVE_INFINITY)],
    ['a score above the scale', (body) => (body.verdict_score = 5.5)],
    ['a negative score', (body) => (body.verdict_score = -1)],
    ['the verdict band', (body) => delete body.overall_recommendation],
    ['an unknown verdict band', (body) => (body.overall_recommendation = 'Maybe')],
    ['the next step', (body) => delete body.next_step],
    ['the considerations', (body) => delete body.things_to_consider],
    ['considerations that are not a list', (body) => (body.things_to_consider = 'none')],
    ['what it is based on', (body) => delete body.analysis_based_on],
    ['the "not considered" list', (body) => delete body.analysis_based_on.not_considered],
  ]

  it.each(REQUIRED)('refuses a result with a missing or malformed core field: %s', (_label, mutate) => {
    const body = clone(valid()) as unknown as Record<string, any>
    mutate(body)
    expect(checkAnalysisResponse(body)).toEqual({ ok: false, problem: 'invalid_complete_result' })
  })

  it('refuses the body that used to crash the report', () => {
    expect(checkAnalysisResponse({ status: 'complete' })).toEqual({ ok: false, problem: 'invalid_complete_result' })
  })

  it.each([
    ['null', null, 'not_an_object'],
    ['a list', [valid()], 'not_an_object'],
    ['text', 'complete', 'not_an_object'],
    ['an empty object', {}, 'unknown_status'],
    ['an unknown status', { status: 'pending' }, 'unknown_status'],
  ])('refuses %s', (_label, body, problem) => {
    expect(checkAnalysisResponse(body)).toEqual({ ok: false, problem })
  })
})

describe('unable to analyze', () => {
  const body = { status: 'unable_to_analyze', reason: 'The garment is not visible.', confidence: 'Low', next_step: 'Take a photo of the whole garment.' }

  it('accepts a well-formed answer', () => {
    expect(checkAnalysisResponse(body)).toEqual({ ok: true, result: body })
  })

  it.each([
    ['without a reason', { ...body, reason: undefined }],
    ['with an empty reason', { ...body, reason: '  ' }],
    ['without a next step', { ...body, next_step: undefined }],
    ['with an unknown confidence', { ...body, confidence: 'None' }],
  ])('refuses one %s', (_label, malformed) => {
    expect(checkAnalysisResponse(malformed)).toEqual({ ok: false, problem: 'invalid_unable_to_analyze' })
  })
})

describe('optional blocks degrade on their own and never invalidate the verdict', () => {
  const full = fixture('single-garment-full').body
  const outfit = fixture('outfit-items-contributions').body

  function check(body: Record<string, unknown>): CompleteAnalysisResult {
    const checked = checkAnalysisResponse(body)
    if (!checked.ok || checked.result.status !== 'complete') throw new Error('expected a complete result')
    return checked.result
  }

  it('marks malformed observations unavailable', () => {
    const result = check({ ...clone(full), observations: { availability: 'available', images: [{ image: 1, garment: 'blazer' }] } })
    expect(result.observations).toEqual({ availability: 'unavailable', images: [] })
    expect(result.overall_recommendation).toBe(full.overall_recommendation)
    expect(sanitizeObservations('nonsense')).toEqual({ availability: 'unavailable', images: [] })
    expect(sanitizeObservations(undefined)).toBeUndefined()
  })

  it('drops the evidence of one malformed dimension and keeps the others', () => {
    const body = clone(full) as any
    body.evidence.dimensions.color = { sources: ['telepathy'], cites: [], support: 'sufficient' }
    const result = check(body)
    expect(result.evidence?.availability).toBe('partial')
    expect(Object.keys(result.evidence?.dimensions ?? {})).not.toContain('color')
    expect(Object.keys(result.evidence?.dimensions ?? {})).toHaveLength(5)
    expect(sanitizeEvidence({ availability: 'available', dimensions: 'all' })).toEqual({ availability: 'unavailable', dimensions: {} })
  })

  it('marks malformed outfit notes unavailable, and drops only a malformed contribution', () => {
    const broken = clone(outfit) as any
    broken.outfit_components.items[0].assessment = 'Brilliant'
    expect(check(broken).outfit_components).toEqual({ availability: 'unavailable', items: [] })

    const contribution = clone(outfit) as any
    contribution.outfit_components.items[0].contribution = { supports: ['vibes'], tension: [], unclear: [], cites: [] }
    const items = check(contribution).outfit_components?.items ?? []
    expect(items).toHaveLength(3)
    expect(items[0].contribution).toBeUndefined()
    expect(items[1].contribution).toBeDefined()
    expect(sanitizeOutfitComponents({ availability: 'not_applicable', items: [] })).toBeUndefined()
  })

  it('leaves out a malformed occasion context, as for results from before occasion profiles', () => {
    expect(check({ ...clone(full), occasion_context: { occasion: 'Corporate Interview' } }).occasion_context).toBeUndefined()
  })

  it('drops consistency flags that do not have the fixed shape', () => {
    const result = check({ ...clone(full), consistency: { flags: [{ dimension: 'color', code: 'colour_not_observed', detail: 'gold' }, { dimension: 'mood', code: 'x' }] } })
    expect(result.consistency?.flags).toEqual([{ dimension: 'color', code: 'colour_not_observed', detail: 'gold' }])
  })

  it('treats a missing or malformed Shopping Advisor as unavailable and drops malformed suggestions', () => {
    expect(check({ ...clone(full), shopping_advisor: undefined }).shopping_advisor).toEqual({ availability: 'unavailable', recommendations: [] })
    expect(sanitizeShoppingAdvisor({ availability: 'available', recommendations: 'three' })).toEqual({ availability: 'unavailable', recommendations: [] })
    const advisor = sanitizeShoppingAdvisor({ availability: 'available', recommendations: [VALID_RECOMMENDATION, { ...VALID_RECOMMENDATION, match_level: '100%' }] })
    expect(advisor).toEqual({ availability: 'available', recommendations: [VALID_RECOMMENDATION] })
    expect(sanitizeShoppingAdvisor({ availability: 'requires_style_dna', recommendations: [VALID_RECOMMENDATION] })).toEqual({ availability: 'requires_style_dna', recommendations: [] })
  })

  it('ignores an unknown garment mode instead of guessing one', () => {
    expect(check({ ...clone(full), garment_mode: 'many' }).garment_mode).toBeUndefined()
  })
})
