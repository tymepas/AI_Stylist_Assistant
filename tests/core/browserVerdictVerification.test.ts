/**
 * Backlog E: the browser refuses a complete result whose score or band is not
 * what the shared deterministic calculation (computeVerdict) gives for its
 * ratings, and a complete result under a scoring version it does not support.
 *
 * A result that passes is kept exactly as received: the calculation is only
 * ever compared with, never shown instead. Structural failures keep their own
 * codes. Optional blocks degrade as before and never move the verdict.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { checkAnalysisResponse } from '@/lib/services/analysisResponseValidation'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { computeVerdict, computeVerdictV2 } from '@/lib/services/analysisService'
import { CURRENT_SCORING_VERSION, SCORING_VERSION_HEADER, scoringVersionFromHeader, type ScoringVersionStatus } from '@/lib/services/scoringVersion'
import type { RawOpenAIDimensions } from '@/types/openai'
import type { CompleteAnalysisResult, Dimensions } from '@/types/schema'
import { allRated, makeDimensions } from '../helpers/fixtures'

type Body = Record<string, unknown> & CompleteAnalysisResult

const FIXTURES = path.join(__dirname, '..', '..', 'e2e', 'fixtures', 'analysis-responses')
const fixtureBody = (name: string) => JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), 'utf8')).body as Body

/** What the server sends for these ratings, as JSON would carry it. */
function serverBody(dimensions: RawOpenAIDimensions): Body {
  return JSON.parse(JSON.stringify(buildCompleteAnalysisResult(dimensions))) as Body
}

function withVerdict(body: Body, overall_recommendation: string, verdict_score: number): Body {
  return { ...body, overall_recommendation, verdict_score } as Body
}

const VERSIONS: ScoringVersionStatus[] = ['current', 'unversioned']

describe('the scoring-version header', () => {
  it('names one header and one identifier', () => {
    expect(SCORING_VERSION_HEADER).toBe('X-Verdict-Scoring-Version')
    expect(CURRENT_SCORING_VERSION).toBe('verdict-score/3')
  })

  it('recognises exactly the current identifier', () => {
    expect(scoringVersionFromHeader('verdict-score/3')).toBe('current')
  })

  it.each([null, undefined])('treats an absent header (%j) as unversioned', (value) => {
    expect(scoringVersionFromHeader(value)).toBe('unversioned')
  })

  it.each(['', ' ', 'verdict-score/1', 'verdict-score/2', 'Verdict-Score/3', 'VERDICT-SCORE/3', 'verdict-score/3 ', ' verdict-score/3', 'verdict-score/3, verdict-score/3', 'verdict-score/3,verdict-score/1', 'verdict-score/3.0', 'verdict-score', '2', 'analysis-output/4'])(
    'treats %j as unsupported: no trimming, case folding, splitting or coercion',
    (value) => {
      expect(scoringVersionFromHeader(value)).toBe('unsupported')
    }
  )
})

describe('contradictory verdicts are refused, under the current and the unversioned policy alike', () => {
  const excellent = serverBody(allRated('Excellent'))

  it('accepts the all-Excellent server result as it is: Highly Recommended, 5', () => {
    for (const version of VERSIONS) {
      const checked = checkAnalysisResponse(excellent, version)
      expect(checked.ok && checked.result.status === 'complete' && [checked.result.overall_recommendation, checked.result.verdict_score]).toEqual(['Highly Recommended', 5])
    }
  })

  const CASES: Array<[string, Body]> = [
    ['six Excellent ratings sent as Not Recommended, 2.3', withVerdict(excellent, 'Not Recommended', 2.3)],
    ['the correct score with the wrong band', withVerdict(excellent, 'Recommended', 5)],
    ['the correct band with the wrong score', withVerdict(excellent, 'Highly Recommended', 4.6)],
    ['a score and band that agree with each other but not with the ratings', withVerdict(excellent, 'Consider Alternatives', 3)],
    ['a score with unsupported precision (4.95 for 5.0)', withVerdict(excellent, 'Highly Recommended', 4.95)],
    ['a score one ten-thousandth away', withVerdict(excellent, 'Highly Recommended', 4.9999)],
  ]

  it.each(CASES)('refuses %s', (_label, body) => {
    for (const version of VERSIONS) expect(checkAnalysisResponse(body, version)).toEqual({ ok: false, problem: 'verdict_mismatch' })
  })

  // One genuine result per band, each sent once with a wrong band and once with a wrong score.
  const PER_BAND: Array<[string, RawOpenAIDimensions]> = [
    ['Highly Recommended', allRated('Excellent')],
    ['Recommended', allRated('Good')],
    ['Consider Alternatives', allRated('Fair')],
    ['Not Recommended', allRated('Poor')],
  ]

  it.each(PER_BAND)('refuses a contradiction of a genuine %s result in band and in score', (band, dimensions) => {
    const body = serverBody(dimensions)
    expect(body.overall_recommendation).toBe(band)
    const otherBand = band === 'Not Recommended' ? 'Recommended' : 'Not Recommended'
    for (const version of VERSIONS) {
      expect(checkAnalysisResponse(body, version).ok).toBe(true)
      expect(checkAnalysisResponse(withVerdict(body, otherBand, body.verdict_score), version)).toEqual({ ok: false, problem: 'verdict_mismatch' })
      expect(checkAnalysisResponse(withVerdict(body, band, Math.round((body.verdict_score - 0.1) * 10) / 10), version)).toEqual({ ok: false, problem: 'verdict_mismatch' })
    }
  })

  it('never rounds the received score first: 4.49 and 4.45 are not 4.5, and 3.45 is not 3.5', () => {
    // occasion Good, seasonality Fair, the rest Excellent: 4.5, Highly Recommended (the lowest score of the band).
    const atFloor = serverBody(makeDimensions({ occasion: 'Good', formality: 'Excellent', style_preference_match: 'Excellent', color: 'Excellent', seasonality: 'Fair', style: 'Good' }))
    expect([atFloor.overall_recommendation, atFloor.verdict_score]).toEqual(['Highly Recommended', 4.5])
    for (const score of [4.49, 4.45, 4.499999, 4.500001, 4.55]) {
      expect(checkAnalysisResponse(withVerdict(atFloor, 'Highly Recommended', score))).toEqual({ ok: false, problem: 'verdict_mismatch' })
    }
    const recommendedFloor = serverBody(makeDimensions({ occasion: 'Good', formality: 'Fair', style_preference_match: 'Good', color: 'Fair', seasonality: 'Fair', style: 'Fair' }))
    expect([recommendedFloor.overall_recommendation, recommendedFloor.verdict_score]).toEqual(['Recommended', 3.5])
    expect(checkAnalysisResponse(withVerdict(recommendedFloor, 'Recommended', 3.45))).toEqual({ ok: false, problem: 'verdict_mismatch' })
  })

  it('accepts a correct score however JSON wrote it (4.5, 4.50, 45e-1)', () => {
    const atFloor = serverBody(makeDimensions({ occasion: 'Good', formality: 'Excellent', style_preference_match: 'Excellent', color: 'Excellent', seasonality: 'Fair', style: 'Good' }))
    const text = JSON.stringify(atFloor)
    expect(text).toContain('"verdict_score":4.5')
    for (const written of ['4.50', '45e-1', '4.500']) {
      expect(checkAnalysisResponse(JSON.parse(text.replace('"verdict_score":4.5', `"verdict_score":${written}`))).ok).toBe(true)
    }
  })
})

describe('the two backlog D band crossings', () => {
  // occasion, formality, style preference, colour, seasonality
  const EEGGF = makeDimensions({ occasion: 'Excellent', formality: 'Excellent', style_preference_match: 'Good', color: 'Good', seasonality: 'Fair', style: 'Good' })
  const PFPPG = makeDimensions({ occasion: 'Poor', formality: 'Fair', style_preference_match: 'Poor', color: 'Poor', seasonality: 'Good', style: 'Good' })

  it.each([
    ['4.45 (EEGGF)', EEGGF, ['Highly Recommended', 4.5], ['Recommended', 4.4]],
    ['2.45 (PFPPG)', PFPPG, ['Consider Alternatives', 2.5], ['Not Recommended', 2.4]],
  ] as const)('%s: the corrected server result is accepted; the old pre-D value is refused under the current contract', (_label, dimensions, corrected, old) => {
    const body = serverBody(dimensions)
    expect([body.overall_recommendation, body.verdict_score]).toEqual(corrected)
    for (const version of VERSIONS) {
      expect(checkAnalysisResponse(body, version).ok).toBe(true)
      // A missing header does not prove the old calculation produced it: the old value is refused, not accepted as legacy.
      expect(checkAnalysisResponse(withVerdict(body, old[0], old[1]), version)).toEqual({ ok: false, problem: 'verdict_mismatch' })
    }
  })
})

describe('no score and abstention stay distinct', () => {
  const unrated = (style: 'Good' | 'Unable to Evaluate') =>
    makeDimensions({ occasion: 'Unable to Evaluate', formality: 'Unable to Evaluate', style_preference_match: 'Unable to Evaluate', color: 'Unable to Evaluate', seasonality: 'Unable to Evaluate', style })

  it.each(['Good', 'Unable to Evaluate'] as const)('accepts the only legitimate result when nothing weighted is rated (style %s): Consider Alternatives, 0', (style) => {
    const body = serverBody(unrated(style))
    expect([body.overall_recommendation, body.verdict_score]).toEqual(['Consider Alternatives', 0])
    for (const version of VERSIONS) expect(checkAnalysisResponse(body, version)).toEqual({ ok: true, result: body })
  })

  it.each([
    ['a nonzero score', 'Consider Alternatives', 2.5],
    ['a different band with score 0', 'Not Recommended', 0],
    ['another band and score', 'Highly Recommended', 5],
  ] as const)('refuses an all-unrated result with %s', (_label, band, score) => {
    expect(checkAnalysisResponse(withVerdict(serverBody(unrated('Good')), band, score))).toEqual({ ok: false, problem: 'verdict_mismatch' })
  })

  it('refuses score 0 when weighted ratings were evaluated', () => {
    const body = serverBody(makeDimensions({ occasion: 'Poor', formality: 'Unable to Evaluate', style_preference_match: 'Unable to Evaluate', color: 'Unable to Evaluate', seasonality: 'Unable to Evaluate' }))
    expect([body.overall_recommendation, body.verdict_score]).toEqual(['Not Recommended', 2])
    expect(checkAnalysisResponse(withVerdict(body, 'Consider Alternatives', 0))).toEqual({ ok: false, problem: 'verdict_mismatch' })
    expect(checkAnalysisResponse(withVerdict(body, 'Not Recommended', 0))).toEqual({ ok: false, problem: 'verdict_mismatch' })
  })

  it('accepts a well-formed unable_to_analyze answer under every version status: it has no verdict to verify', () => {
    const body = { status: 'unable_to_analyze', reason: 'No person is visible.', confidence: 'Low', next_step: 'Upload a clearer photo.' }
    for (const version of ['current', 'unversioned', 'unsupported'] as const) expect(checkAnalysisResponse(body, version)).toEqual({ ok: true, result: body })
  })
})

describe('the compatibility matrix', () => {
  const valid = serverBody(allRated('Good'))
  const contradictory = withVerdict(valid, 'Highly Recommended', 4.4)
  const noScore = serverBody(allRated('Unable to Evaluate'))
  const abstention = { status: 'unable_to_analyze', reason: 'The garment is not visible.', confidence: 'Low', next_step: 'Take a photo of the whole garment.' }
  const malformed = { ...valid, verdict_score: '4.0' }

  it.each([
    ['current', valid, { ok: true }],
    ['current', contradictory, { ok: false, problem: 'verdict_mismatch' }],
    ['current', noScore, { ok: true }],
    ['current', abstention, { ok: true }],
    ['current', malformed, { ok: false, problem: 'invalid_complete_result' }],
    ['unversioned', valid, { ok: true }],
    ['unversioned', contradictory, { ok: false, problem: 'verdict_mismatch' }],
    ['unversioned', noScore, { ok: true }],
    ['unversioned', abstention, { ok: true }],
    ['unversioned', malformed, { ok: false, problem: 'invalid_complete_result' }],
    ['unsupported', valid, { ok: false, problem: 'unsupported_scoring_version' }],
    ['unsupported', contradictory, { ok: false, problem: 'unsupported_scoring_version' }],
    ['unsupported', noScore, { ok: false, problem: 'unsupported_scoring_version' }],
    ['unsupported', abstention, { ok: true }],
    ['unsupported', malformed, { ok: false, problem: 'invalid_complete_result' }],
  ] as const)('%s version: %#', (version, body, expected) => {
    expect(checkAnalysisResponse(body, version)).toMatchObject(expected)
  })

  it('treats a call without a version as unversioned: still checked, never trusted', () => {
    expect(checkAnalysisResponse(valid).ok).toBe(true)
    expect(checkAnalysisResponse(contradictory)).toEqual({ ok: false, problem: 'verdict_mismatch' })
  })
})

describe('a passing result is the server result, unchanged', () => {
  it.each(['single-garment-full', 'single-garment-limited-flagged', 'garment-views-differences', 'outfit-items-contributions', 'outfit-items-optional-blocks-unavailable', 'legacy-analysis-output-3', 'legacy-analysis-output-1'])(
    'fixture %s: accepted unversioned and current, with the score and band as received',
    (name) => {
      const body = fixtureBody(name)
      for (const version of VERSIONS) {
        const checked = checkAnalysisResponse(body, version)
        expect(checked.ok && checked.result.status === 'complete' && [checked.result.overall_recommendation, checked.result.verdict_score]).toEqual([body.overall_recommendation, body.verdict_score])
      }
    }
  )
})

describe('optional blocks never move or fail the verdict check', () => {
  const full = fixtureBody('single-garment-full')
  const outfit = fixtureBody('outfit-items-contributions')

  it.each<[string, Body]>([
    ['malformed observations', { ...full, observations: { availability: 'available', images: [{ image: 1 }] } } as Body],
    ['evidence that is not an object', { ...full, evidence: 'none' } as unknown as Body],
    ['a malformed Shopping Advisor', { ...full, shopping_advisor: { availability: 'available', recommendations: 'many' } } as unknown as Body],
    ['a malformed occasion context', { ...full, occasion_context: { occasion: 1 } } as unknown as Body],
    ['malformed consistency flags', { ...full, consistency: { flags: [{ dimension: 'nope' }] } } as unknown as Body],
    ['an unknown garment mode', { ...full, garment_mode: 'three_piece' } as unknown as Body],
    ['malformed outfit notes', { ...outfit, outfit_components: { availability: 'available', items: [{ item: 'one' }] } } as unknown as Body],
    ['an outfit contribution with an unknown dimension', { ...outfit, outfit_components: { ...(outfit.outfit_components as object), items: (outfit.outfit_components!.items as unknown[]).map((item) => ({ ...(item as object), contribution: { supports: ['comfort'], tension: [], unclear: [], cites: [] } })) } } as unknown as Body],
  ])('a valid core with %s is accepted with the verdict as received', (_label, body) => {
    for (const version of VERSIONS) {
      const checked = checkAnalysisResponse(body, version)
      expect(checked.ok && checked.result.status === 'complete' && [checked.result.overall_recommendation, checked.result.verdict_score]).toEqual([body.overall_recommendation, body.verdict_score])
    }
  })

  it('a malformed optional block does not turn a contradictory verdict into anything but a verdict mismatch', () => {
    const body = { ...withVerdict(full, 'Not Recommended', 2.3), observations: 'broken' } as unknown as Body
    expect(checkAnalysisResponse(body)).toEqual({ ok: false, problem: 'verdict_mismatch' })
  })

  it('reads only the six ratings: evidence claiming other ratings does not change what is expected', () => {
    const expected = computeVerdict(full.dimensions as Dimensions)
    const body = { ...full, evidence: { availability: 'available', dimensions: { occasion: { rating: 'Poor' } } }, ratings: allRated('Poor') } as unknown as Body
    const checked = checkAnalysisResponse(body)
    expect(checked.ok && checked.result.status === 'complete' && checked.result.verdict_score).toBe(expected.verdict_score)
  })
})

describe('failure codes carry no response content', () => {
  const PERSONAL = 'Rumi wore this to the Okafor wedding in Lisbon'
  const body = withVerdict(serverBody(allRated('Excellent')), 'Not Recommended', 2.3)
  const personal = { ...body, next_step: PERSONAL, dimensions: { ...body.dimensions, occasion: { ...body.dimensions.occasion, reason: PERSONAL } } } as Body

  it.each([
    ['a verdict mismatch', personal, 'unversioned' as const],
    ['an unsupported version', personal, 'unsupported' as const],
  ])('%s is reported as a fixed code only', (_label, input, version) => {
    const checked = checkAnalysisResponse(input, version)
    expect(checked.ok).toBe(false)
    expect(Object.keys(checked).sort()).toEqual(['ok', 'problem'])
    const text = JSON.stringify(checked)
    for (const fragment of [PERSONAL, 'Rumi', 'Excellent', '2.3', 'Not Recommended', 'verdict-score']) expect(text).not.toContain(fragment)
    expect(['verdict_mismatch', 'unsupported_scoring_version']).toContain((checked as { problem: string }).problem)
  })

  it('does not log anything', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => jest.spyOn(console, method).mockImplementation(() => undefined))
    checkAnalysisResponse(personal)
    checkAnalysisResponse(personal, 'unsupported')
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })
})

describe('verdict-score/3 at the browser trust boundary (Stage 3B-1)', () => {
  // Occasion and formality Poor, the rest Fair or Good: 2.7 Consider Alternatives under verdict-score/2, 2.4 Not Recommended under /3.
  const dimensions = makeDimensions({ occasion: 'Poor', formality: 'Poor', style_preference_match: 'Fair', color: 'Good', seasonality: 'Good' })
  const capped = serverBody(dimensions)
  const v2 = computeVerdictV2(dimensions as unknown as Dimensions)
  const asV2 = withVerdict(capped, v2.overall_recommendation, v2.verdict_score)

  it('the server sends the capped verdict, and the browser accepts it under the current version and unversioned', () => {
    expect({ band: capped.overall_recommendation, score: capped.verdict_score }).toEqual({ band: 'Not Recommended', score: 2.4 })
    expect(v2).toEqual({ overall_recommendation: 'Consider Alternatives', verdict_score: 2.7 })
    expect(checkAnalysisResponse(capped, 'current')).toMatchObject({ ok: true })
    expect(checkAnalysisResponse(capped, 'unversioned')).toMatchObject({ ok: true })
  })

  it('refuses the uncapped verdict-score/2 result for the same ratings, labelled or not: never shown, never coerced', () => {
    expect(scoringVersionFromHeader('verdict-score/2')).toBe('unsupported')
    expect(checkAnalysisResponse(asV2, scoringVersionFromHeader('verdict-score/2'))).toEqual({ ok: false, problem: 'unsupported_scoring_version' })
    expect(checkAnalysisResponse(asV2, 'unversioned')).toEqual({ ok: false, problem: 'verdict_mismatch' })
    expect(checkAnalysisResponse(asV2, 'current')).toEqual({ ok: false, problem: 'verdict_mismatch' })
  })

  it('accepts a result whose ratings no cap touches, whichever of the two calculations it was made with', () => {
    const plain = serverBody(makeDimensions({ occasion: 'Good', formality: 'Excellent', style_preference_match: 'Good', color: 'Fair', seasonality: 'Good' }))
    expect(computeVerdictV2(plain.dimensions)).toEqual(computeVerdict(plain.dimensions))
    expect(checkAnalysisResponse(plain, 'current')).toMatchObject({ ok: true })
  })
})
