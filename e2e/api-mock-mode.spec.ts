import { readFileSync } from 'node:fs'
import { expect, test } from './support/test'
import { GARMENT_PHOTOS, PERSON_PHOTO, TEXT_FILE } from './support/files'
import { errorScenario } from './support/scenarios'
import { E2E_SERVER_ENV } from '../playwright.config'

/**
 * The real `/api/analyze` route, called directly, in the application's own
 * mock mode. No browser is used.
 *
 * This is the only spec that lets a request reach the route. It exists for two
 * reasons: to check that the error bodies the browser tests answer with are
 * the ones the running route really sends, and to check that the route accepts
 * a well-formed upload end to end (parsing, image intake, mock analysis).
 *
 * Why this cannot start a paid model call:
 * - the server was started by Playwright, never reused, with
 *   `ANALYSIS_MODE=mock` and an empty `OPENAI_API_KEY` (playwright.config.ts).
 *   The check below fails the whole file before any request if that is not so;
 * - in mock mode the route returns a canned result and never constructs a
 *   model request (app/api/[[...path]]/route.js);
 * - the two validation tests are refused with HTTP 400 before the route looks
 *   at the mode at all.
 *
 * The mock service picks one of three canned results at random, so the valid
 * request accepts either outcome and checks only what is fixed.
 */

const ENDPOINT = '/api/analyze'

function image(path: string, name: string, mimeType: string) {
  return { name, mimeType, buffer: readFileSync(path) }
}

const PHOTO = image(PERSON_PHOTO, 'photo.jpg', 'image/jpeg')
const GARMENT = image(GARMENT_PHOTOS[0], 'garment.png', 'image/png')

test.beforeAll(() => {
  const server = test.info().config.webServer
  expect(server, 'Playwright must start the server itself').not.toBeNull()
  expect(server?.reuseExistingServer, 'an already running server is never used').toBe(false)
  expect(server?.env, 'the server is started in mock mode with no API key').toMatchObject({ ANALYSIS_MODE: 'mock', OPENAI_API_KEY: '' })
  expect(E2E_SERVER_ENV).toMatchObject({ ANALYSIS_MODE: 'mock', OPENAI_API_KEY: '' })
})

test('a request without a garment image is refused with the missing-image error', async ({ request }) => {
  const expected = errorScenario('error-missing-image')
  const response = await request.post(ENDPOINT, { multipart: { occasion: 'Office Work', photo: PHOTO } })

  expect(response.status()).toBe(expected.status)
  expect(await response.json()).toEqual(expected.body)
  // A refused request was not analysed by either branch, so it carries no provenance.
  expect(response.headers()['x-verdict-analysis-mode']).toBeUndefined()
})

test('an occasion the application does not offer is refused with the invalid-occasion error', async ({ request }) => {
  const expected = errorScenario('error-invalid-occasion')
  const response = await request.post(ENDPOINT, { multipart: { occasion: 'Moon Landing', photo: PHOTO, garment: GARMENT } })

  expect(response.status()).toBe(expected.status)
  expect(await response.json()).toEqual(expected.body)
})

test('a file that is not an image is refused before any analysis', async ({ request }) => {
  const response = await request.post(ENDPOINT, {
    multipart: { occasion: 'Office Work', photo: PHOTO, garment: { name: 'garment.png', mimeType: 'image/png', buffer: readFileSync(TEXT_FILE) } },
  })

  expect(response.status()).toBe(400)
  expect(await response.json()).toMatchObject({ error: 'invalid_upload', message: expect.any(String) })
})

test('a valid upload is answered by the mock analysis service', async ({ request }) => {
  const response = await request.post(ENDPOINT, {
    multipart: {
      occasion: 'Office Work',
      photo: PHOTO,
      garment: GARMENT,
      garmentMode: 'single',
      styleProfile: JSON.stringify({ preferredStyles: [], favoriteColors: [], occasionPreferences: [] }),
    },
  })

  expect(response.status()).toBe(200)
  expect(response.headers()['x-request-id']).toBeTruthy()
  // The route says which branch produced the body (engineering backlog item A1), whichever canned result it is.
  expect(response.headers()['x-verdict-analysis-mode']).toBe('mock')
  const body = await response.json()
  expect(['complete', 'unable_to_analyze']).toContain(body.status)

  if (body.status === 'complete') {
    // A complete result names the scoring contract its verdict was calculated under (backlog E).
    expect(response.headers()['x-verdict-scoring-version']).toBe('verdict-score/2')
    expect(Object.keys(body.dimensions).sort()).toEqual(['color', 'formality', 'occasion', 'seasonality', 'style', 'style_preference_match'])
    expect(body.occasion_context).toMatchObject({ occasion: 'Office Work', profile_version: 'occasion-profiles/1' })
    // No Style DNA was sent, so the advisor asks for one.
    expect(body.shopping_advisor).toEqual({ availability: 'requires_style_dna', recommendations: [] })
    // Mock mode says plainly that no image was analysed.
    expect(body.observations.availability).toBe('available')
    expect(body.observations.images[0].details).toEqual(['Mock example: no image was analysed'])
  } else {
    // An abstention has no verdict, so no scoring version.
    expect(response.headers()['x-verdict-scoring-version']).toBeUndefined()
    expect(body).toMatchObject({ confidence: 'Low', reason: expect.any(String), next_step: expect.any(String) })
  }
})
