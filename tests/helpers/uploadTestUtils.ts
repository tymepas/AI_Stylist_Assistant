/**
 * Shared helpers for component tests that involve photo selection and upload.
 * Files are small synthetic byte arrays, never real photographs, and `fetch` is
 * always a mock, so nothing leaves the test process.
 */

export function syntheticFile(name: string, type = 'image/jpeg', size = 2_048): File {
  return new File([new Uint8Array(size)], name, { type })
}

export interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/**
 * A fetch response with real `Headers`, as `fetch` returns: names are
 * case-insensitive and a header sent twice reads back as one combined value.
 * Headers are given separately from the body, which stays the fixture JSON.
 */
export function fakeResponse(status: number, body: unknown, headers: HeadersInit = {}) {
  return { ok: status >= 200 && status < 300, status, headers: new Headers(headers), json: async () => body }
}

export interface ObjectUrlMocks {
  create: jest.Mock<string, [Blob]>
  revoke: jest.Mock<void, [string]>
  /** URLs created and not yet revoked. */
  live: () => string[]
}

/** jsdom has no object URLs. Installs counting fakes and returns them. */
export function installObjectUrlMocks(): ObjectUrlMocks {
  const live = new Set<string>()
  let counter = 0
  const create = jest.fn((_blob: Blob) => {
    counter += 1
    const url = `blob:verdict-test/${counter}`
    live.add(url)
    return url
  })
  const revoke = jest.fn((url: string) => {
    live.delete(url)
  })
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: create })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revoke })
  return { create, revoke, live: () => [...live] }
}

export function setNavigatorOnline(online: boolean): void {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online })
}

const dimension = (rating: string) => ({ rating, reason: `A ${rating.toLowerCase()} fit for the occasion.`, confidence: 'High' })

/**
 * A complete analysis response with every core field the browser validates
 * (lib/services/analysisResponseValidation.ts). Page-flow tests that only care
 * about what was sent use it as the reply; the text is arbitrary but valid.
 *
 * The score and band are what computeVerdict gives for these ratings, because
 * the browser now refuses any other (backlog E): (4·30 + 5·25 + 4·20 + 4·15 +
 * 4·10) / 100 = 4.25, rounded half up to 4.3, Recommended. (Until backlog E
 * the score here was an arbitrary 4.1, which the page accepted unchecked.)
 */
export function completeResultBody(overrides: Record<string, unknown> = {}) {
  return {
    status: 'complete',
    overall_recommendation: 'Recommended',
    verdict_score: 4.3,
    dimensions: {
      occasion: dimension('Good'),
      color: dimension('Good'),
      formality: dimension('Excellent'),
      seasonality: dimension('Good'),
      style: dimension('Good'),
      style_preference_match: dimension('Good'),
    },
    things_to_consider: ['No significant concerns were identified in the available assessment.'],
    analysis_based_on: { considered: ['photo', 'garment', 'occasion', 'style_preference'], not_considered: ['price'] },
    next_step: 'The ratings indicate a good fit for this occasion; review the considerations before deciding.',
    shopping_advisor: { availability: 'unavailable', recommendations: [] },
    ...overrides,
  }
}

/**
 * A second, different complete response for tests that need two reports in a row: Highly
 * Recommended, 4.6, which is what computeVerdict gives for these ratings ((5·30 + 4·25 + 5·20 +
 * 4·15 + 5·10) / 100 = 4.6). Until backlog E those tests overrode only the band and score of
 * completeResultBody(), a combination the application cannot produce.
 */
export function highlyRecommendedResultBody() {
  return completeResultBody({
    overall_recommendation: 'Highly Recommended',
    verdict_score: 4.6,
    dimensions: {
      occasion: dimension('Excellent'),
      color: dimension('Good'),
      formality: dimension('Good'),
      seasonality: dimension('Excellent'),
      style: dimension('Good'),
      style_preference_match: dimension('Excellent'),
    },
  })
}
