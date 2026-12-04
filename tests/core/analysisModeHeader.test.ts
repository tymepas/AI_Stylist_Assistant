/**
 * Report-level provenance (engineering backlog item A1): the X-Verdict-Analysis-Mode
 * header on POST /api/analyze, exercised through the real route.
 *
 * Fail closed: every test starts with a `fetch` that throws, so a request this file
 * did not answer on purpose can never reach the model provider. The OpenAI branch
 * only ever sees the mocked Responses API bodies from tests/helpers/fixtures.ts.
 */

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'

jest.mock('server-only', () => ({}), { virtual: true })

import { GET, OPTIONS, POST } from '@/app/api/[[...path]]/route'
import { ANALYSIS_MODE_HEADER } from '@/lib/services/analysisProvenance'
import { checkAnalysisResponse } from '@/lib/services/analysisResponseValidation'
import { setSpendStoreForTesting } from '@/lib/spend/spendGuard'
import { DEFAULT_SPEND_CONFIG } from '@/lib/spend/spendConfig'
import { abortError, allRated, makeDimensions, makePng, openAIResponse } from '../helpers/fixtures'
import { installMemorySpendStore } from '../helpers/memorySpendStore'
import { VALID_COMPLETE_PROFILE } from '../phase3/fixtures'

const originalEnv = { ...process.env }
const HOST = 'verdict.example.com'
const OPENAI_URL = 'https://api.openai.com/v1/responses'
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

const modeHeader = (response: Response) => response.headers.get(ANALYSIS_MODE_HEADER)

beforeEach(() => {
  process.env = { ...originalEnv, ANALYSIS_MODE: 'openai', OPENAI_API_KEY: 'sk-test-fake-key-provenance-0000', OPENAI_MODEL: 'gpt-4.1' }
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

describe('successful analyses carry the branch that produced them', () => {
  it('mock complete: mock', async () => {
    instantMock(0)
    const response = await post('analyze', analyzeForm())
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(modeHeader(response)).toBe('mock')
    expect(body.status).toBe('complete')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('mock unable_to_analyze: mock', async () => {
    instantMock(0.99)
    const response = await post('analyze', analyzeForm())

    expect(response.status).toBe(200)
    expect(modeHeader(response)).toBe('mock')
    expect((await response.json()).status).toBe('unable_to_analyze')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('OpenAI complete (mocked provider): openai', async () => {
    const dimensions = makeDimensions({ occasion: 'Excellent', formality: 'Excellent', style_preference_match: 'Excellent', color: 'Fair', seasonality: 'Fair' })
    answerModel({ status: 'complete', dimensions, shopping_advisor: { recommendations: [] } })
    const response = await post('analyze', analyzeForm())

    expect(response.status).toBe(200)
    expect(modeHeader(response)).toBe('openai')
    expect(await response.json()).toMatchObject({ status: 'complete', overall_recommendation: 'Highly Recommended', verdict_score: 4.5, dimensions })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(String(fetchSpy.mock.calls[0][0])).toBe(OPENAI_URL)
  })

  it('OpenAI unable_to_analyze (mocked provider): openai, body passed through exactly', async () => {
    answerModel(UNABLE)
    const response = await post('analyze', analyzeForm())

    expect(response.status).toBe(200)
    expect(modeHeader(response)).toBe('openai')
    await expect(response.json()).resolves.toEqual(UNABLE)
  })

  it('an unset ANALYSIS_MODE keeps the existing mock default, and says so', async () => {
    instantMock(0)
    delete process.env.ANALYSIS_MODE
    const response = await post('analyze', analyzeForm())

    expect(response.status).toBe(200)
    expect(modeHeader(response)).toBe('mock')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it.each([
    ['  OpenAI  ', 'openai'],
    ['OPENAI', 'openai'],
    [' Mock ', 'mock'],
  ])('ANALYSIS_MODE %j is normalised as before and reported as %s', async (configured, expected) => {
    if (expected === 'mock') instantMock(0)
    else answerModel({ status: 'complete', dimensions: allRated('Good') })
    process.env.ANALYSIS_MODE = configured

    const response = await post('analyze', analyzeForm())

    expect(response.status).toBe(200)
    expect(modeHeader(response)).toBe(expected)
    expect(fetchSpy).toHaveBeenCalledTimes(expected === 'openai' ? 1 : 0)
  })
})

describe('the response body is unchanged', () => {
  it('a mock body has no provenance field and still validates in the browser', async () => {
    instantMock(0)
    const body = await (await post('analyze', analyzeForm())).json()

    expect(checkAnalysisResponse(body).ok).toBe(true)
    expect(JSON.stringify(body)).not.toMatch(/analysis_?mode|provenance/i)
  })

  it('an OpenAI body has no provenance field and still validates in the browser', async () => {
    answerModel({ status: 'complete', dimensions: allRated('Good'), shopping_advisor: { recommendations: [] } })
    const body = await (await post('analyze', analyzeForm())).json()

    expect(checkAnalysisResponse(body).ok).toBe(true)
    expect(JSON.stringify(body)).not.toMatch(/analysis_?mode|provenance/i)
  })
})

describe('unsuccessful responses carry no provenance and keep their contracts', () => {
  it('an unrecognised ANALYSIS_MODE: 500, no header, no model call', async () => {
    process.env.ANALYSIS_MODE = 'production'
    const response = await post('analyze', analyzeForm())

    expect(response.status).toBe(500)
    expect(modeHeader(response)).toBeNull()
    await expect(response.json()).resolves.toEqual({ error: 'server_error', message: 'The analysis service is not configured correctly.' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it.each([
    ['no garment', { garment: null }, 400, { error: 'missing_image', message: 'Please upload a personal photo, a garment image, and select an occasion before analyzing.' }],
    ['an occasion the app does not offer', { occasion: 'Moon Landing' }, 400, { error: 'invalid_upload', message: 'Please select a valid occasion.' }],
    ['an undersized photo', { photo: makePng(100, 100) }, 400, { error: 'invalid_upload', message: 'Personal photo: Image must be at least 512×512 pixels.' }],
    ['a malformed style profile', { styleProfile: '{oops' }, 400, { error: 'invalid_upload', message: 'Style profile data is invalid.' }],
  ] as const)('a rejected upload (%s): unchanged error, no header, in either mode', async (_label, overrides, status, body) => {
    for (const mode of ['openai', 'mock']) {
      process.env.ANALYSIS_MODE = mode
      const response = await post('analyze', analyzeForm(overrides as Record<string, string | File | null>))
      expect(response.status).toBe(status)
      expect(modeHeader(response)).toBeNull()
      await expect(response.json()).resolves.toEqual(body)
    }
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('a forbidden origin: 403, no header, no CORS headers', async () => {
    const response = await post('analyze', analyzeForm(), { origin: 'https://evil.example' })

    expect(response.status).toBe(403)
    expect(modeHeader(response)).toBeNull()
    expect([...response.headers.keys()].filter((key) => key.startsWith('access-control'))).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('a spend rejection: 503 with Retry-After, no header', async () => {
    process.env = { ...process.env, NODE_ENV: 'production' }
    // A daily budget of one micro-dollar cannot cover a single worst-case reservation, so the
    // request is refused before any model call (the fetch below stays fail-closed).
    await installMemorySpendStore({ ...DEFAULT_SPEND_CONFIG, dailyLimitMicroUsd: 1 })

    const response = await post('analyze', analyzeForm())

    expect(response.status).toBe(503)
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0)
    expect(modeHeader(response)).toBeNull()
    await expect(response.json()).resolves.toMatchObject({ error: 'service_unavailable' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('no spend store in production: 503, no header', async () => {
    process.env = { ...process.env, NODE_ENV: 'production' }
    setSpendStoreForTesting(null)
    const response = await post('analyze', analyzeForm())

    expect(response.status).toBe(503)
    expect(modeHeader(response)).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it.each([
    ['missing configuration', () => { delete process.env.OPENAI_API_KEY }, 500, 'The analysis service is not configured. Please try again later.'],
    ['a provider timeout', () => { fetchSpy.mockRejectedValue(abortError()) }, 504, 'The analysis took too long. Please try again.'],
    ['a provider 429', () => { fetchSpy.mockResolvedValue(new Response('{}', { status: 429 })) }, 429, 'The analysis service is busy. Please wait a moment and try again.'],
    ['a provider 500', () => { fetchSpy.mockResolvedValue(new Response('{}', { status: 500 })) }, 502, 'The analysis service is temporarily unavailable. Please try again.'],
    ['a model answer that tries to set the verdict', () => answerModel({ status: 'complete', dimensions: allRated('Poor'), overall_recommendation: 'Highly Recommended', verdict_score: 5 }), 502, 'The analysis could not be completed reliably. Please try again.'],
  ] as const)('a provider failure (%s): HTTP %d, unchanged body, no header', async (_label, arrange, status, message) => {
    arrange()
    const response = await post('analyze', analyzeForm())

    expect(response.status).toBe(status)
    expect(modeHeader(response)).toBeNull()
    await expect(response.json()).resolves.toEqual({ error: 'server_error', message })
  })
})

describe('existing headers are kept', () => {
  it('a successful analysis still carries its request id', async () => {
    instantMock(0)
    const response = await post('analyze', analyzeForm())

    expect(response.headers.get('X-Request-Id')).toMatch(/\S+/)
    expect(modeHeader(response)).toBe('mock')
  })

  it('an allowed cross-origin client gets the same CORS headers as before: the header is not exposed to it', async () => {
    process.env.CORS_ORIGINS = 'https://partner.example'
    answerModel({ status: 'complete', dimensions: allRated('Good') })
    const response = await post('analyze', analyzeForm(), { origin: 'https://partner.example' })

    expect(response.status).toBe(200)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://partner.example')
    expect(response.headers.get('Access-Control-Expose-Headers')).toBeNull()
    expect(modeHeader(response)).toBe('openai')
  })
})

describe('only POST /api/analyze carries the header', () => {
  it('POST /api/generate-profile, OpenAI mode (mocked provider): no header', async () => {
    answerModel({ ...VALID_COMPLETE_PROFILE, generated_at_utc: '' })
    const form = new FormData()
    form.append('photo', makePng())
    const response = await post('generate-profile', form)

    expect(response.status).toBe(200)
    expect(modeHeader(response)).toBeNull()
  })

  it('POST /api/generate-profile, mock mode: no header', async () => {
    instantMock(0)
    const form = new FormData()
    form.append('photo', makePng())
    const response = await post('generate-profile', form)

    expect(response.status).toBe(200)
    expect(modeHeader(response)).toBeNull()
  })

  it('GET /api/root, an unknown route and OPTIONS: no header', async () => {
    const root = await GET(new Request(`https://${HOST}/api/root`, { headers: { host: HOST } }), context('root'))
    const missing = await post('does-not-exist', new FormData())
    const preflight = await OPTIONS(new Request(`https://${HOST}/api/analyze`, { method: 'OPTIONS', headers: { host: HOST, 'access-control-request-method': 'POST' } }))

    expect(root.status).toBe(200)
    expect(missing.status).toBe(404)
    for (const response of [root, missing, preflight]) expect(modeHeader(response)).toBeNull()
  })
})
