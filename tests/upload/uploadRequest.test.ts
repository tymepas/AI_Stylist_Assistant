/**
 * Client upload helper: one request per call, a client-side timeout, and a clear
 * result for offline, network and HTTP 400, 413, 429, 503 failures.
 * `fetch` is always mocked; nothing leaves the test process.
 */

import { postFormData, UPLOAD_TIMEOUT_MS } from '@/lib/services/uploadRequest'
import { analysisModeFromHeader } from '@/lib/services/analysisProvenance'

type FetchMock = jest.Mock<Promise<unknown>, [string, RequestInit]>

/** A fetch response with real `Headers` (case-insensitive names, repeated headers combined), kept apart from the body. */
function fakeResponse(status: number, body: unknown, options: { invalidJson?: boolean; headers?: HeadersInit } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(options.headers),
    json: async () => {
      if (options.invalidJson) throw new SyntaxError('Unexpected token <')
      return body
    },
  }
}

function setOnline(value: boolean | undefined): void {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: value === undefined ? undefined : { onLine: value } })
}

/** A fetch that never answers until its signal aborts, like a stalled connection. */
function hangingFetch(): FetchMock {
  return jest.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })))
  }))
}

const originalFetch = globalThis.fetch
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
let fetchMock: FetchMock

beforeEach(() => {
  fetchMock = jest.fn()
  globalThis.fetch = fetchMock as unknown as typeof fetch
  setOnline(true)
})

afterEach(() => {
  jest.useRealTimers()
  globalThis.fetch = originalFetch
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
})

describe('postFormData', () => {
  it('returns the parsed body for a successful response and sends exactly one POST', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, { status: 'complete' }))
    const formData = new FormData()

    const result = await postFormData('/api/analyze', formData)

    expect(result).toEqual({ ok: true, data: { status: 'complete' }, analysisMode: 'unknown', scoringVersion: 'unversioned' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/analyze')
    expect(init.method).toBe('POST')
    expect(init.body).toBe(formData)
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('maps HTTP 400 to an invalid upload with the API message', async () => {
    fetchMock.mockResolvedValue(fakeResponse(400, { error: 'invalid_upload', message: 'Garment photo: Image must be at least 512×512 pixels.' }))
    const result = await postFormData('/api/analyze', new FormData())
    expect(result).toMatchObject({ ok: false, kind: 'invalid_request', status: 400, errorCode: 'invalid_upload', title: 'Invalid Upload', message: 'Garment photo: Image must be at least 512×512 pixels.' })
  })

  it('titles a missing-image 400 as missing information', async () => {
    fetchMock.mockResolvedValue(fakeResponse(400, { error: 'missing_image', message: 'Please upload a photo to generate your profile.' }))
    const result = await postFormData('/api/generate-profile', new FormData())
    expect(result).toMatchObject({ ok: false, kind: 'invalid_request', title: 'Missing Information' })
  })

  it('maps HTTP 413 to a photos-too-large error and ignores the platform body', async () => {
    fetchMock.mockResolvedValue(fakeResponse(413, { message: 'FUNCTION_PAYLOAD_TOO_LARGE internal detail' }))
    const result = await postFormData('/api/analyze', new FormData())
    expect(result).toMatchObject({ ok: false, kind: 'payload_too_large', status: 413, title: 'Photos Too Large' })
    expect((result as { message: string }).message).not.toMatch(/FUNCTION_PAYLOAD_TOO_LARGE/)
  })

  it('handles a 413 whose body is not JSON', async () => {
    fetchMock.mockResolvedValue(fakeResponse(413, null, { invalidJson: true }))
    const result = await postFormData('/api/analyze', new FormData())
    expect(result).toMatchObject({ ok: false, kind: 'payload_too_large' })
  })

  it('maps HTTP 429 to a wait message, preferring the API explanation', async () => {
    fetchMock.mockResolvedValue(fakeResponse(429, { error: 'rate_limit', message: 'Your previous analysis is still running. Please wait for it to finish.' }))
    const specific = await postFormData('/api/analyze', new FormData())
    expect(specific).toMatchObject({ ok: false, kind: 'rate_limited', status: 429, title: 'Please Wait', message: 'Your previous analysis is still running. Please wait for it to finish.' })

    fetchMock.mockResolvedValue(fakeResponse(429, {}))
    const generic = await postFormData('/api/analyze', new FormData())
    expect(generic).toMatchObject({ ok: false, kind: 'rate_limited', message: 'Too many requests right now. Please wait a moment and try again.' })
  })

  it('maps HTTP 503 to service unavailable, as returned when the spend guard fails closed', async () => {
    fetchMock.mockResolvedValue(fakeResponse(503, { error: 'service_unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' }))
    const result = await postFormData('/api/analyze', new FormData())
    expect(result).toMatchObject({ ok: false, kind: 'unavailable', status: 503, title: 'Service Unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' })
  })

  it('maps HTTP 504 to a timeout and other 5xx to a server error', async () => {
    fetchMock.mockResolvedValue(fakeResponse(504, { error: 'server_error', message: 'The analysis took too long. Please try again.' }))
    expect(await postFormData('/api/analyze', new FormData())).toMatchObject({ ok: false, kind: 'timeout', status: 504 })

    fetchMock.mockResolvedValue(fakeResponse(502, { error: 'server_error', message: 'The analysis could not be completed reliably. Please try again.' }))
    expect(await postFormData('/api/analyze', new FormData())).toMatchObject({ ok: false, kind: 'server_error', status: 502, message: 'The analysis could not be completed reliably. Please try again.' })
  })

  it('never shows a server message that is not short plain text', async () => {
    fetchMock.mockResolvedValue(fakeResponse(500, { message: 'x'.repeat(301) }))
    expect(await postFormData('/api/analyze', new FormData())).toMatchObject({ message: 'Something went wrong on our side. Please try again.' })

    fetchMock.mockResolvedValue(fakeResponse(500, { message: { nested: true } }))
    expect(await postFormData('/api/analyze', new FormData())).toMatchObject({ message: 'Something went wrong on our side. Please try again.' })
  })

  it('reports being offline without sending anything', async () => {
    setOnline(false)
    const result = await postFormData('/api/analyze', new FormData())
    expect(result).toMatchObject({ ok: false, kind: 'offline', title: 'You Are Offline' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports a dropped connection as offline when the device went offline mid-request', async () => {
    fetchMock.mockImplementation(async () => {
      setOnline(false)
      throw new TypeError('Failed to fetch')
    })
    const result = await postFormData('/api/analyze', new FormData())
    expect(result).toMatchObject({ ok: false, kind: 'offline' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports a network failure and does not retry', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const result = await postFormData('/api/analyze', new FormData())
    expect(result).toMatchObject({ ok: false, kind: 'network', title: 'Connection Problem' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not retry after any failed status', async () => {
    for (const status of [400, 413, 429, 500, 502, 503, 504]) {
      fetchMock.mockClear()
      fetchMock.mockResolvedValue(fakeResponse(status, {}))
      const result = await postFormData('/api/analyze', new FormData())
      expect(result.ok).toBe(false)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    }
  })

  it('uses a timeout of about 70 seconds, above the 60 second route limit', () => {
    expect(UPLOAD_TIMEOUT_MS).toBe(70_000)
  })

  it('aborts the request and reports a timeout when no response arrives in time', async () => {
    jest.useFakeTimers()
    fetchMock = hangingFetch()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const pending = postFormData('/api/analyze', new FormData())
    await jest.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS - 1)
    expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(false)

    await jest.advanceTimersByTimeAsync(1)
    const result = await pending

    expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true)
    expect(result).toMatchObject({ ok: false, kind: 'timeout', title: 'Taking Too Long' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports a caller cancellation separately from a timeout', async () => {
    fetchMock = hangingFetch()
    globalThis.fetch = fetchMock as unknown as typeof fetch
    const controller = new AbortController()

    const pending = postFormData('/api/analyze', new FormData(), { signal: controller.signal })
    controller.abort()

    expect(await pending).toMatchObject({ ok: false, kind: 'cancelled' })
  })

  it('reports an unreadable success body as an invalid response', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, null, { invalidJson: true }))
    expect(await postFormData('/api/analyze', new FormData())).toMatchObject({ ok: false, kind: 'invalid_response', status: 200 })
  })

  it('works where navigator is unavailable', async () => {
    setOnline(undefined)
    fetchMock.mockResolvedValue(fakeResponse(200, { ok: 1 }))
    expect(await postFormData('/api/analyze', new FormData())).toEqual({ ok: true, data: { ok: 1 }, analysisMode: 'unknown', scoringVersion: 'unversioned' })
  })
})

describe('analysisModeFromHeader', () => {
  it('recognises exactly the two documented values', () => {
    expect(analysisModeFromHeader('mock')).toBe('mock')
    expect(analysisModeFromHeader('openai')).toBe('openai')
  })

  it.each([null, undefined, '', ' mock', 'mock ', 'Mock', 'OPENAI', 'mock, openai', 'mock,mock', 'unknown', 'live'])('maps %j to unknown', (value) => {
    expect(analysisModeFromHeader(value)).toBe('unknown')
  })
})

describe('postFormData: analysis provenance (X-Verdict-Analysis-Mode)', () => {
  const body = { status: 'complete' }

  it.each([
    ['mock', { 'X-Verdict-Analysis-Mode': 'mock' }],
    ['openai', { 'X-Verdict-Analysis-Mode': 'openai' }],
    ['mock', { 'x-verdict-analysis-mode': 'mock' }],
    // Whitespace around a field value is not part of it (RFC 9110, 5.5); Headers removes it, as a browser does.
    ['mock', { 'X-Verdict-Analysis-Mode': ' mock ' }],
  ] as const)('recognises %s from the response that carried the body (%j)', async (expected, headers) => {
    fetchMock.mockResolvedValue(fakeResponse(200, body, { headers }))
    const result = await postFormData('/api/analyze', new FormData())

    expect(result).toEqual({ ok: true, data: body, analysisMode: expected, scoringVersion: 'unversioned' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['missing', {}],
    ['empty', { 'X-Verdict-Analysis-Mode': '' }],
    ['upper case', { 'X-Verdict-Analysis-Mode': 'MOCK' }],
    ['unexpected', { 'X-Verdict-Analysis-Mode': 'live' }],
    ['with inner whitespace', { 'X-Verdict-Analysis-Mode': 'mo ck' }],
    ['a list', { 'X-Verdict-Analysis-Mode': 'mock,openai' }],
    ['malformed', { 'X-Verdict-Analysis-Mode': 'mock; openai=1' }],
  ] as const)('treats a %s header as unknown', async (_label, headers) => {
    fetchMock.mockResolvedValue(fakeResponse(200, body, { headers }))
    expect(await postFormData('/api/analyze', new FormData())).toEqual({ ok: true, data: body, analysisMode: 'unknown', scoringVersion: 'unversioned' })
  })

  it.each([
    [['mock', 'openai']],
    [['mock', 'mock']],
  ])('treats the header sent twice (%j, read back combined) as unknown', async (values) => {
    const headers = new Headers()
    for (const value of values) headers.append('X-Verdict-Analysis-Mode', value)
    fetchMock.mockResolvedValue(fakeResponse(200, body, { headers }))

    expect(await postFormData('/api/analyze', new FormData())).toEqual({ ok: true, data: body, analysisMode: 'unknown', scoringVersion: 'unversioned' })
  })

  it('never takes the mode from the body', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, { status: 'complete', analysis_mode: 'mock', analysisMode: 'mock' }))
    const result = await postFormData('/api/analyze', new FormData())
    expect(result).toMatchObject({ ok: true, analysisMode: 'unknown', scoringVersion: 'unversioned' })
  })

  it('leaves error responses as they were, even with a header', async () => {
    fetchMock.mockResolvedValue(fakeResponse(503, { error: 'service_unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' }, { headers: { 'X-Verdict-Analysis-Mode': 'mock' } }))
    const result = await postFormData('/api/analyze', new FormData())

    expect(result).toEqual({ ok: false, kind: 'unavailable', status: 503, errorCode: 'service_unavailable', title: 'Service Unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports an unreadable body as an invalid response, whatever the header says', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, null, { invalidJson: true, headers: { 'X-Verdict-Analysis-Mode': 'openai' } }))
    expect(await postFormData('/api/analyze', new FormData())).toEqual({ ok: false, kind: 'invalid_response', status: 200, title: 'Something Went Wrong', message: 'We received an unexpected response. Please try again.' })
  })

  it('still reports a cancellation, and sends one request', async () => {
    fetchMock = hangingFetch()
    globalThis.fetch = fetchMock as unknown as typeof fetch
    const controller = new AbortController()

    const pending = postFormData('/api/analyze', new FormData(), { signal: controller.signal })
    controller.abort()

    expect(await pending).toMatchObject({ ok: false, kind: 'cancelled' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('gives the Style DNA endpoint, which sends no such header, unknown and otherwise the same result', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, { status: 'complete' }))
    expect(await postFormData('/api/generate-profile', new FormData())).toEqual({ ok: true, data: { status: 'complete' }, analysisMode: 'unknown', scoringVersion: 'unversioned' })
  })
})

describe('postFormData: scoring version (X-Verdict-Scoring-Version, backlog E)', () => {
  const body = { status: 'complete' }

  it('reads the current version from the response that carried the body, next to the analysis mode', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, body, { headers: { 'X-Verdict-Scoring-Version': 'verdict-score/3', 'X-Verdict-Analysis-Mode': 'openai' } }))
    expect(await postFormData('/api/analyze', new FormData())).toEqual({ ok: true, data: body, analysisMode: 'openai', scoringVersion: 'current' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['empty', ''],
    ['an earlier version', 'verdict-score/1'],
    ['the historical version', 'verdict-score/2'],
    ['a later version', 'verdict-score/4'],
    ['another case', 'Verdict-Score/3'],
    ['a list', 'verdict-score/3,verdict-score/1'],
  ])('reports %s as unsupported, never coerced', async (_label, value) => {
    fetchMock.mockResolvedValue(fakeResponse(200, body, { headers: { 'X-Verdict-Scoring-Version': value } }))
    expect(await postFormData('/api/analyze', new FormData())).toMatchObject({ ok: true, scoringVersion: 'unsupported' })
  })

  it('surrounding whitespace is removed by the Headers API before the browser sees it, so it cannot be detected', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, body, { headers: { 'X-Verdict-Scoring-Version': ' verdict-score/3 ' } }))
    expect(await postFormData('/api/analyze', new FormData())).toMatchObject({ ok: true, scoringVersion: 'current' })
  })

  it('treats the header sent twice, read back combined, as unsupported', async () => {
    const headers = new Headers()
    headers.append('X-Verdict-Scoring-Version', 'verdict-score/3')
    headers.append('X-Verdict-Scoring-Version', 'verdict-score/3')
    fetchMock.mockResolvedValue(fakeResponse(200, body, { headers }))
    expect(await postFormData('/api/analyze', new FormData())).toMatchObject({ ok: true, scoringVersion: 'unsupported' })
  })

  it('never carries a version from one response to the next', async () => {
    fetchMock.mockResolvedValueOnce(fakeResponse(200, body, { headers: { 'X-Verdict-Scoring-Version': 'verdict-score/3' } }))
    fetchMock.mockResolvedValueOnce(fakeResponse(200, body))
    fetchMock.mockResolvedValueOnce(fakeResponse(200, body, { headers: { 'X-Verdict-Scoring-Version': 'verdict-score/2' } }))
    fetchMock.mockResolvedValueOnce(fakeResponse(200, body))
    const versions = []
    for (let i = 0; i < 4; i += 1) versions.push(((await postFormData('/api/analyze', new FormData())) as { scoringVersion: string }).scoringVersion)
    expect(versions).toEqual(['current', 'unversioned', 'unsupported', 'unversioned'])
  })

  it('never takes the version from the body', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, { status: 'complete', scoring_version: 'verdict-score/3', scoringVersion: 'verdict-score/3' }))
    expect(await postFormData('/api/analyze', new FormData())).toMatchObject({ ok: true, scoringVersion: 'unversioned' })
  })

  it('leaves error responses as they were, even with the header', async () => {
    fetchMock.mockResolvedValue(fakeResponse(503, { error: 'service_unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' }, { headers: { 'X-Verdict-Scoring-Version': 'verdict-score/3' } }))
    expect(await postFormData('/api/analyze', new FormData())).toEqual({ ok: false, kind: 'unavailable', status: 503, errorCode: 'service_unavailable', title: 'Service Unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' })
  })

  it('gives the Style DNA endpoint, which sends no such header, unversioned and otherwise the same result', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, { traits: [] }))
    expect(await postFormData('/api/generate-profile', new FormData())).toEqual({ ok: true, data: { traits: [] }, analysisMode: 'unknown', scoringVersion: 'unversioned' })
  })
})
