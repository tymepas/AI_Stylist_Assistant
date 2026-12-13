/**
 * R1 through the real route: POST /api/analyze measures the garment photos, never the personal photo, and reports
 * what it measured as application metadata.
 *
 * Fail closed: every test starts with a `fetch` that throws, so a request this file did not answer on purpose can
 * never reach the model provider. The OpenAI branch only ever sees mocked Responses API bodies. Images are flat
 * synthetic PNGs.
 */

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'

jest.mock('server-only', () => ({}), { virtual: true })

import { POST } from '@/app/api/[[...path]]/route'
import { PHOTO_CHECKS_VERSION } from '@/lib/constants/photoChecks'
import * as photoBrightness from '@/lib/images/photoBrightness'
import { checkAnalysisResponse } from '@/lib/services/analysisResponseValidation'
import { NEXT_STEP_SENTENCES } from '@/lib/services/reportSummary'
import { SCORING_VERSION_HEADER, scoringVersionFromHeader } from '@/lib/services/scoringVersion'
import { setSpendStoreForTesting } from '@/lib/spend/spendGuard'
import { allRated, makePng, openAIResponse } from '../helpers/fixtures'
import { evidenceFor, image } from '../helpers/visualFixtures'
import { installMemorySpendStore } from '../helpers/memorySpendStore'

const originalEnv = { ...process.env }
const HOST = 'verdict.example.com'
const BRIGHT = 220
const DARK = 60
const MEASURED_LINE = 'The garment photo has low measured brightness, which may make colour and garment details harder to assess.'

let fetchSpy: jest.SpiedFunction<typeof fetch>

function context(path: string) {
  return { params: Promise.resolve({ path: path.split('/').filter(Boolean) }) }
}

function form({ photoShade = BRIGHT, garments = [BRIGHT], garmentMode }: { photoShade?: number; garments?: number[]; garmentMode?: string } = {}) {
  const data = new FormData()
  data.append('occasion', 'Client Presentation')
  data.append('photo', makePng(800, 800, 'photo.png', photoShade))
  // Each garment photo differs in size as well as shade, so two of the same shade are never the same file.
  garments.forEach((shade, index) => data.append('garment', makePng(800 + index * 8, 800, `garment-${index + 1}.png`, shade)))
  if (garmentMode) data.append('garmentMode', garmentMode)
  data.append('styleProfile', JSON.stringify({ preferredStyles: ['Classic'], favoriteColors: [], occasionPreferences: [] }))
  return data
}

function post(data: FormData) {
  return POST(new Request(`https://${HOST}/api/analyze`, { method: 'POST', body: data, headers: { host: HOST } }), context('analyze'))
}

function instantMock(roll: number) {
  process.env.ANALYSIS_MODE = 'mock'
  jest.spyOn(global, 'setTimeout').mockImplementation((callback) => {
    if (typeof callback === 'function') callback()
    return 0 as unknown as ReturnType<typeof setTimeout>
  })
  jest.spyOn(Math, 'random').mockReturnValue(roll)
}

/** A complete model answer with valid observations and evidence for one garment photo, and no reported limit. */
function answerModel(rating: 'Excellent' | 'Good' | 'Fair' | 'Poor') {
  const dimensions = allRated(rating)
  fetchSpy.mockImplementation(async () => openAIResponse({ status: 'complete', observations: { images: [image(1)] }, dimensions, evidence: evidenceFor(dimensions), shopping_advisor: { recommendations: [] } }))
}

beforeEach(() => {
  process.env = { ...originalEnv, ANALYSIS_MODE: 'openai', OPENAI_API_KEY: 'sk-test-fake-key-photo-000000', OPENAI_MODEL: 'gpt-4.1' }
  delete process.env.CORS_ORIGINS
  installMemorySpendStore()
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

describe('the analysis route reports what it measured', () => {
  it('a normally lit garment photo: not low, and the positive next step is not qualified', async () => {
    answerModel('Excellent')
    const body = await (await post(form())).json()
    expect(body.photo_checks).toEqual({ version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'not_low' }] })
    expect(body.overall_recommendation).toBe('Highly Recommended')
    expect(body.next_step).toBe(NEXT_STEP_SENTENCES.highly_recommended)
    expect(body.things_to_consider).not.toContain(MEASURED_LINE)
  })

  it.each([
    ['Excellent', 'Highly Recommended'],
    ['Good', 'Recommended'],
  ] as const)('a dark garment photo, all %s: %s is kept and the next step is qualified', async (rating, band) => {
    answerModel(rating)
    const response = await post(form({ garments: [DARK] }))
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.photo_checks).toEqual({ version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'low' }] })
    expect(body.overall_recommendation).toBe(band)
    expect(body.next_step).toBe(NEXT_STEP_SENTENCES.low_measured_brightness)
    expect(body.things_to_consider).toContain(MEASURED_LINE)
    // The browser accepts it: the score and band are still exactly what computeVerdict gives the ratings.
    const checked = checkAnalysisResponse(body, scoringVersionFromHeader(response.headers.get(SCORING_VERSION_HEADER)))
    expect(checked.ok).toBe(true)
  })

  it('darkness never changes the ratings, the score or the band', async () => {
    answerModel('Excellent')
    const lit = await (await post(form())).json()
    answerModel('Excellent')
    const dark = await (await post(form({ garments: [DARK] }))).json()
    for (const key of ['dimensions', 'verdict_score', 'overall_recommendation', 'observations', 'evidence', 'consistency', 'shopping_advisor', 'analysis_based_on']) expect(dark[key]).toEqual(lit[key])
  })

  it('a negative verdict keeps its own next step with a dark photo', async () => {
    answerModel('Poor')
    const body = await (await post(form({ garments: [DARK] }))).json()
    expect(body.overall_recommendation).toBe('Not Recommended')
    expect(body.next_step).toBe(NEXT_STEP_SENTENCES.not_recommended)
    expect(body.photo_checks.garment_images[0].brightness).toBe('low')
  })

  it('the personal photo is never measured: a dark personal photo with a lit garment changes nothing', async () => {
    const measure = jest.spyOn(photoBrightness, 'measureGarmentPhotos')
    answerModel('Excellent')
    const body = await (await post(form({ photoShade: 20 }))).json()
    expect(body.photo_checks).toEqual({ version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'not_low' }] })
    expect(body.next_step).toBe(NEXT_STEP_SENTENCES.highly_recommended)
    expect(measure).toHaveBeenCalledTimes(1)
    const files = measure.mock.calls[0][0] as File[]
    expect(files.map((file) => file.name)).toEqual(['garment.jpg'])
  })

  it('nothing measured is sent to the model, and the request makes exactly one provider call', async () => {
    answerModel('Excellent')
    await post(form({ garments: [DARK] }))
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const sent = String((fetchSpy.mock.calls[0][1] as RequestInit).body)
    expect(sent).not.toMatch(/photo_checks|brightness|photo-checks/)
  })

  it('several views: each photo is measured and numbered in upload order', async () => {
    fetchSpy.mockImplementation(async () => openAIResponse({ status: 'complete', dimensions: allRated('Excellent'), shopping_advisor: { recommendations: [] } }))
    const body = await (await post(form({ garments: [BRIGHT, DARK, BRIGHT], garmentMode: 'same_garment_views' }))).json()
    expect(body.photo_checks.garment_images).toEqual([{ image: 1, brightness: 'not_low' }, { image: 2, brightness: 'low' }, { image: 3, brightness: 'not_low' }])
    expect(body.things_to_consider).toContain('View 2 has low measured brightness, which may make colour and garment details harder to assess.')
    expect(body.next_step).not.toBe(NEXT_STEP_SENTENCES.low_measured_brightness)
  })

  it('an outfit with one dark item names that item only', async () => {
    const dimensions = allRated('Good')
    fetchSpy.mockImplementation(async () => openAIResponse({ status: 'complete', observations: { images: [image(1), image(2, { garment: 'trousers', category: 'bottom' })] }, dimensions, evidence: evidenceFor(dimensions), shopping_advisor: { recommendations: [] } }))
    const body = await (await post(form({ garments: [BRIGHT, DARK], garmentMode: 'outfit_items' }))).json()
    expect(body.overall_recommendation).toBe('Recommended')
    expect(body.observations.availability).toBe('available')
    expect(body.next_step).toBe('The ratings are positive, but low brightness was measured for Item 2; check that item with a clearer photo before purchasing.')
    expect(body.photo_checks.garment_images).toEqual([{ image: 1, brightness: 'not_low' }, { image: 2, brightness: 'low' }])
    expect(body.things_to_consider).toContain('Item 2 has low measured brightness, which may make colour and garment details harder to assess.')
    expect(body.things_to_consider.join(' ')).not.toMatch(/Item 1 has low|Items 1 and 2/)
  })
})

describe('a measurement that cannot be completed never blocks or changes an analysis', () => {
  it('reports unavailable and returns the analysis it would have returned', async () => {
    jest.spyOn(photoBrightness, 'measureGarmentPhotos').mockResolvedValue({ version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'unavailable' }] })
    answerModel('Excellent')
    const failed = await post(form({ garments: [DARK] }))
    const body = await failed.json()
    expect(failed.status).toBe(200)
    expect(body.photo_checks).toEqual({ version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'unavailable' }] })
    expect(body.next_step).toBe(NEXT_STEP_SENTENCES.highly_recommended)
    expect(body.things_to_consider).not.toContain(MEASURED_LINE)
    expect(body.verdict_score).toBe(5)
  })

  it('even a measurement that throws does not fail the request: the analysis is returned without the field', async () => {
    jest.spyOn(photoBrightness, 'measureGarmentPhotos').mockRejectedValue(new Error('measurement exploded'))
    answerModel('Good')
    const response = await post(form({ garments: [DARK] }))
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.status).toBe('complete')
    expect('photo_checks' in body).toBe(false)
    expect(body.next_step).toBe(NEXT_STEP_SENTENCES.recommended)
    expect(body.things_to_consider).not.toContain(MEASURED_LINE)
    // Mock mode too.
    instantMock(0)
    const mock = await (await post(form({ garments: [DARK] }))).json()
    expect(mock.status).toBe('complete')
    expect('photo_checks' in mock).toBe(false)
  })

  it('an invalid upload is still refused before anything is measured', async () => {
    const measure = jest.spyOn(photoBrightness, 'measureGarmentPhotos')
    const data = form()
    data.set('garment', new File([new TextEncoder().encode('not an image')], 'garment.png', { type: 'image/png' }))
    const response = await post(data)
    expect(response.status).toBe(400)
    expect(measure).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('logs nothing about the photos: no brightness, no value, no file name', async () => {
    const logged: string[] = []
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) jest.spyOn(console, method).mockImplementation((...args: unknown[]) => { logged.push(args.map(String).join(' ')) })
    answerModel('Excellent')
    await post(form({ garments: [DARK] }))
    expect(logged.join('\n')).not.toMatch(/brightness|photo_checks|photo-checks|luma|percentile|garment\.jpg|garment-1\.png/i)
  })
})

describe('mock mode measures the real photos too, and calls no provider', () => {
  it('a dark garment photo in mock mode: reported, with the measured next step for the positive demo', async () => {
    instantMock(0)
    const response = await post(form({ garments: [DARK] }))
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.overall_recommendation).toBe('Highly Recommended')
    expect(body.photo_checks).toEqual({ version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'low' }] })
    expect(body.next_step).toBe(NEXT_STEP_SENTENCES.low_measured_brightness)
    expect(body.things_to_consider).toContain(MEASURED_LINE)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(checkAnalysisResponse(body, scoringVersionFromHeader(response.headers.get(SCORING_VERSION_HEADER))).ok).toBe(true)
  })

  it('a lit garment photo in mock mode: the demo text is as it is, without the old unqualified sentence', async () => {
    instantMock(0)
    const body = await (await post(form())).json()
    expect(body.photo_checks.garment_images).toEqual([{ image: 1, brightness: 'not_low' }])
    expect(body.next_step).toBe(NEXT_STEP_SENTENCES.highly_recommended)
    expect(JSON.stringify(body)).not.toMatch(/with confidence/)
  })

  it('an unable_to_analyze mock answer carries no photo checks', async () => {
    instantMock(0.99)
    const body = await (await post(form({ garments: [DARK] }))).json()
    expect(body.status).toBe('unable_to_analyze')
    expect('photo_checks' in body).toBe(false)
  })
})
