/**
 * Backlog E: the X-Verdict-Scoring-Version header on POST /api/analyze,
 * exercised through the real route.
 *
 * A complete result, mock or OpenAI, carries `verdict-score/3`. An
 * `unable_to_analyze` answer carries none (it has no verdict), and neither does
 * any error response or other endpoint. The body, the analysis-mode header and
 * the CORS policy are unchanged.
 *
 * Fail closed: every test starts with a `fetch` that throws, so a request this
 * file did not answer on purpose can never reach the model provider. The
 * OpenAI branch only ever sees mocked Responses API bodies.
 */

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'

jest.mock('server-only', () => ({}), { virtual: true })

import { GET, OPTIONS, POST } from '@/app/api/[[...path]]/route'
import { ANALYSIS_MODE_HEADER } from '@/lib/services/analysisProvenance'
import { checkAnalysisResponse } from '@/lib/services/analysisResponseValidation'
import { CURRENT_SCORING_VERSION, SCORING_VERSION_HEADER, scoringVersionFromHeader } from '@/lib/services/scoringVersion'
import { setSpendStoreForTesting } from '@/lib/spend/spendGuard'
import { DEFAULT_SPEND_CONFIG } from '@/lib/spend/spendConfig'
import { abortError, allRated, makeDimensions, makePng, openAIResponse } from '../helpers/fixtures'
import { installMemorySpendStore } from '../helpers/memorySpendStore'
import { VALID_COMPLETE_PROFILE } from '../phase3/fixtures'

const originalEnv = { ...process.env }
const HOST = 'verdict.example.com'
const UNABLE = { status: 'unable_to_analyze', reason: 'No person is visible.', confidence: 'Low', next_step: 'Upload a clearer photo.' }

let fetchSpy: jest.SpiedFunction<typeof fetch>

function context(path: string) {
  return { params: Promise.resolve({ path: path.split('/').filter(Boolean) }) }
}

function analyzeForm(overrides: Record<string, string | File | null> = {}) {
  const fields: Record<string, string | File | null> = {
    occasion: 'Client Presentation',
    photo: makePng(800, 800, 'photo.png'),
    garment: makePng(800, 800, 'garment.png'),
    styleProfile: JSON.stringify({ preferredStyles: [], favoriteColors: [], occasionPreferences: [] }),
    ...overrides,
  }
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) if (value !== null) form.append(key, value)
  return form
}

function post(path: string, form: FormData, headers: Record<string, string> = {}) {
  return POST(new Request(`https://${HOST}/api/${path}`, { method: 'POST', body: form, headers: { host: HOST, ...headers } }), context(path))
}

/** Mock mode waits 1.4 to 2.4 s and picks a scenario with Math.random; both are made deterministic here. */
function instantMock(roll: number) {
  process.env.ANALYSIS_MODE = 'mock'
  jest.spyOn(global, 'setTimeout').mockImplementation((callback) => {
    if (typeof callback === 'function') callback()
    return 0 as unknown as ReturnType<typeof setTimeout>
  })
  jest.spyOn(Math, 'random').mockReturnValue(roll)
}

function answerModel(output: unknown) {
  fetchSpy.mockImplementation(async () => openAIResponse(output))
}

const scoringHeader = (response: Response) => response.headers.get(SCORING_VERSION_HEADER)
const modeHeader = (response: Response) => response.headers.get(ANALYSIS_MODE_HEADER)

beforeEach(() => {
  process.env = { ...originalEnv, ANALYSIS_MODE: 'openai', OPENAI_API_KEY: 'sk-test-fake-key-scoring-00000', OPENAI_MODEL: 'gpt-4.1' }
  delete process.env.CORS_ORIGINS
  fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    throw new Error(`Unexpected network request in a test: ${String(input)}`)
  })
  for (const method of ['info', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined)
})

afterEach(() => {
  setSpendStoreForTesting(undefined)
  process.env = { ...originalEnv }
  jest.restoreAllMocks()
})

describe('complete results carry the scoring contract their verdict was calculated under', () => {
  it.each([
    ['A (Highly Recommended)', 0],
    ['B (Not Recommended)', 0.5],
  ])('mock complete %s: verdict-score/3, alongside mock', async (_label, roll) => {
    instantMock(roll)
    const response = await post('analyze', analyzeForm())
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.status).toBe('complete')
    expect(scoringHeader(response)).toBe(CURRENT_SCORING_VERSION)
    expect(modeHeader(response)).toBe('mock')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('OpenAI complete (mocked provider): verdict-score/3, alongside openai', async () => {
    const dimensions = makeDimensions({ occasion: 'Excellent', formality: 'Excellent', style_preference_match: 'Good', color: 'Good', seasonality: 'Fair' })
    answerModel({ status: 'complete', dimensions, shopping_advisor: { recommendations: [] } })
    const response = await post('analyze', analyzeForm())

    expect(response.status).toBe(200)
    expect(scoringHeader(response)).toBe(CURRENT_SCORING_VERSION)
    expect(modeHeader(response)).toBe('openai')
    // The backlog D crossing (4.45): the header names the calculation that gave 4.5.
    expect(await response.json()).toMatchObject({ status: 'complete', overall_recommendation: 'Highly Recommended', verdict_score: 4.5 })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('OpenAI complete with nothing weighted rated: verdict-score/3 with Consider Alternatives, 0', async () => {
    answerModel({ status: 'complete', dimensions: allRated('Unable to Evaluate') })
    const response = await post('analyze', analyzeForm())

    expect(scoringHeader(response)).toBe(CURRENT_SCORING_VERSION)
    expect(await response.json()).toMatchObject({ overall_recommendation: 'Consider Alternatives', verdict_score: 0 })
  })
})

describe('an abstention carries no scoring version: no verdict was calculated', () => {
  it('mock unable_to_analyze: no scoring version, analysis mode as before', async () => {
    instantMock(0.99)
    const response = await post('analyze', analyzeForm())

    expect(response.status).toBe(200)
    expect((await response.json()).status).toBe('unable_to_analyze')
    expect(scoringHeader(response)).toBeNull()
    expect(modeHeader(response)).toBe('mock')
  })

  it('OpenAI unable_to_analyze (mocked provider): no scoring version, body passed through exactly', async () => {
    answerModel(UNABLE)
    const response = await post('analyze', analyzeForm())

    expect(response.status).toBe(200)
    expect(scoringHeader(response)).toBeNull()
    expect(modeHeader(response)).toBe('openai')
    await expect(response.json()).resolves.toEqual(UNABLE)
  })
})

describe('server to browser through the real route: the header is read from the same response as the body', () => {
  it.each([
    ['mock complete', () => instantMock(0)],
    ['mock unable_to_analyze', () => instantMock(0.99)],
    ['OpenAI complete', () => answerModel({ status: 'complete', dimensions: allRated('Fair'), shopping_advisor: { recommendations: [] } })],
    ['OpenAI unable_to_analyze', () => answerModel(UNABLE)],
  ])('%s is accepted by the browser validator', async (_label, arrange) => {
    arrange()
    const response = await post('analyze', analyzeForm())
    const checked = checkAnalysisResponse(await response.json(), scoringVersionFromHeader(scoringHeader(response)))
    expect(checked.ok).toBe(true)
  })

  it('the body has no scoring field: the version is transport metadata only', async () => {
    answerModel({ status: 'complete', dimensions: allRated('Good'), shopping_advisor: { recommendations: [] } })
    const body = await (await post('analyze', analyzeForm())).json()
    expect(JSON.stringify(body)).not.toMatch(/scoring|verdict-score/i)
    expect(Object.keys(body).sort()).toEqual(['analysis_based_on', 'consistency', 'dimensions', 'evidence', 'next_step', 'observations', 'occasion_context', 'overall_recommendation', 'photo_checks', 'shopping_advisor', 'status', 'things_to_consider', 'verdict_score'])
  })
})

describe('unsuccessful responses carry no scoring version and keep their contracts', () => {
  it('an unrecognised ANALYSIS_MODE: 500, no header', async () => {
    process.env.ANALYSIS_MODE = 'production'
    const response = await post('analyze', analyzeForm())
    expect(response.status).toBe(500)
    expect(scoringHeader(response)).toBeNull()
    await expect(response.json()).resolves.toEqual({ error: 'server_error', message: 'The analysis service is not configured correctly.' })
  })

  it.each([
    ['no garment', { garment: null }, 400],
    ['an occasion the app does not offer', { occasion: 'Moon Landing' }, 400],
    ['an undersized photo', { photo: makePng(100, 100) }, 400],
  ] as const)('a rejected upload (%s): no header, in either mode', async (_label, overrides, status) => {
    for (const mode of ['openai', 'mock']) {
      process.env.ANALYSIS_MODE = mode
      const response = await post('analyze', analyzeForm(overrides as Record<string, string | File | null>))
      expect(response.status).toBe(status)
      expect(scoringHeader(response)).toBeNull()
    }
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('a forbidden origin: 403, no header', async () => {
    const response = await post('analyze', analyzeForm(), { origin: 'https://evil.example' })
    expect(response.status).toBe(403)
    expect(scoringHeader(response)).toBeNull()
  })

  it('a spend rejection: 503, no header, no model call', async () => {
    process.env = { ...process.env, NODE_ENV: 'production' }
    await installMemorySpendStore({ ...DEFAULT_SPEND_CONFIG, dailyLimitMicroUsd: 1 })
    const response = await post('analyze', analyzeForm())
    expect(response.status).toBe(503)
    expect(scoringHeader(response)).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it.each([
    ['a provider timeout', () => { fetchSpy.mockRejectedValue(abortError()) }, 504],
    ['a provider 500', () => { fetchSpy.mockResolvedValue(new Response('{}', { status: 500 })) }, 502],
    ['a model answer that tries to set the verdict', () => answerModel({ status: 'complete', dimensions: allRated('Poor'), overall_recommendation: 'Highly Recommended', verdict_score: 5 }), 502],
  ] as const)('a provider failure (%s): HTTP %d, no header', async (_label, arrange, status) => {
    arrange()
    const response = await post('analyze', analyzeForm())
    expect(response.status).toBe(status)
    expect(scoringHeader(response)).toBeNull()
    expect(modeHeader(response)).toBeNull()
  })
})

describe('only complete POST /api/analyze results carry it; other contracts are unchanged', () => {
  it('POST /api/generate-profile, OpenAI and mock: no header', async () => {
    answerModel({ ...VALID_COMPLETE_PROFILE, generated_at_utc: '' })
    const form = new FormData()
    form.append('photo', makePng())
    const live = await post('generate-profile', form)
    expect(live.status).toBe(200)
    expect(scoringHeader(live)).toBeNull()

    instantMock(0)
    const mockForm = new FormData()
    mockForm.append('photo', makePng())
    const mocked = await post('generate-profile', mockForm)
    expect(mocked.status).toBe(200)
    expect(scoringHeader(mocked)).toBeNull()
  })

  it('GET /api/root, an unknown route and OPTIONS: no header', async () => {
    const root = await GET(new Request(`https://${HOST}/api/root`, { headers: { host: HOST } }), context('root'))
    const missing = await post('does-not-exist', new FormData())
    const preflight = await OPTIONS(new Request(`https://${HOST}/api/analyze`, { method: 'OPTIONS', headers: { host: HOST, 'access-control-request-method': 'POST' } }))
    for (const response of [root, missing, preflight]) expect(scoringHeader(response)).toBeNull()
  })

  it('an allowed cross-origin client gets the same CORS headers as before: the header is not exposed to it', async () => {
    process.env.CORS_ORIGINS = 'https://partner.example'
    answerModel({ status: 'complete', dimensions: allRated('Good') })
    const response = await post('analyze', analyzeForm(), { origin: 'https://partner.example' })

    expect(response.status).toBe(200)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://partner.example')
    expect(response.headers.get('Access-Control-Expose-Headers')).toBeNull()
    expect(scoringHeader(response)).toBe(CURRENT_SCORING_VERSION)
  })

  it('a successful analysis still carries its request id', async () => {
    instantMock(0)
    const response = await post('analyze', analyzeForm())
    expect(response.headers.get('X-Request-Id')).toMatch(/\S+/)
    expect(scoringHeader(response)).toBe(CURRENT_SCORING_VERSION)
  })
})
