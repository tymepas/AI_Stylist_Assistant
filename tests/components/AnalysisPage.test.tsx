/**
 * @jest-environment jsdom
 *
 * Outfit analysis flow with one garment photo: camera hints per step, no upload
 * before Analyze is pressed, one request for a double press, and loading and
 * error states. Several garment photos are covered in GarmentJourney.test.tsx.
 * `fetch` is a mock and image preparation is mocked; no model is ever called.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AnalysisPage from '@/app/dashboard/analysis/page'
import { OCCASION_GROUPS } from '@/lib/constants/options'
import { prepareImageForUpload } from '@/lib/images/prepareImageForUpload'
import { deferred, fakeResponse, installObjectUrlMocks, setNavigatorOnline, syntheticFile, type ObjectUrlMocks, completeResultBody, highlyRecommendedResultBody } from '../helpers/uploadTestUtils'

jest.mock('@/lib/images/prepareImageForUpload', () => ({
  ...jest.requireActual('@/lib/images/prepareImageForUpload'),
  prepareImageForUpload: jest.fn(),
}))

// Animations are presentation only; without them step changes are immediate.
jest.mock('framer-motion', () => {
  const React = jest.requireActual('react')
  const Plain = React.forwardRef(function Plain(props: Record<string, unknown>, ref: unknown) {
    const { initial, animate, exit, transition, variants, whileHover, whileTap, whileInView, viewport, layout, ...rest } = props
    return React.createElement('div', { ...rest, ref })
  })
  return {
    AnimatePresence: (props: { children?: unknown }) => React.createElement(React.Fragment, null, props.children),
    motion: new Proxy({}, { get: () => Plain }),
  }
})

jest.mock('next/link', () => {
  const React = jest.requireActual('react')
  return {
    __esModule: true,
    default: (props: { href: string; children?: unknown; className?: string }) =>
      React.createElement('a', { href: props.href, className: props.className }, props.children),
  }
})

// The occasion picker (Radix Popover + cmdk) needs layout APIs jsdom lacks; it has its own tests
// (tests/components/OccasionPicker.test.tsx). A native select exercises the same page logic here.
jest.mock('@/components/fashion/OccasionPicker', () => {
  const React = jest.requireActual('react')
  const { OCCASION_OPTIONS } = jest.requireActual('@/lib/constants/options')
  return {
    __esModule: true,
    default: (props: { value: string; onChange: (value: string) => void }) =>
      React.createElement(
        'select',
        { 'data-testid': 'occasion-select', value: props.value, onChange: (event: { target: { value: string } }) => props.onChange(event.target.value) },
        React.createElement('option', { value: '' }, 'Select an occasion'),
        ...OCCASION_OPTIONS.map((option: string) => React.createElement('option', { key: option, value: option }, option))
      ),
  }
})

// The report itself has its own tests (DecisionReport.test.tsx). This double shows which result and which
// provenance the page handed over, takes the page's ref like the real report (so focus can be checked),
// exposes the report's two ways back to the form, and has local state of its own, like an opened disclosure.
jest.mock('@/components/fashion/DecisionReport', () => {
  const React = jest.requireActual('react')
  type Props = { result: { overall_recommendation: string }; analysisMode?: string; analysisId?: string; onReset: () => void; onCompare: () => void }
  const Report = React.forwardRef(function Report(props: Props, ref: unknown) {
    const [opened, setOpened] = React.useState(false)
    return React.createElement(
      'div',
      { ref, tabIndex: -1, 'data-testid': 'decision-report', 'data-analysis-mode': props.analysisMode ?? 'not passed', 'data-analysis-id': props.analysisId ?? 'none' },
      props.result.overall_recommendation,
      React.createElement('button', { type: 'button', onClick: props.onReset }, 'Report: New Analysis'),
      React.createElement('button', { type: 'button', onClick: props.onCompare }, 'Report: Compare'),
      React.createElement('button', { type: 'button', onClick: () => setOpened(!opened) }, opened ? 'Report: details open' : 'Report: open details')
    )
  })
  return { __esModule: true, default: Report }
})

const prepareMock = prepareImageForUpload as jest.MockedFunction<typeof prepareImageForUpload>
const OCCASION = OCCASION_GROUPS[0].options[0]
const PHOTO_BYTES = 1_111
const GARMENT_BYTES = 2_222

const COMPLETE_RESULT = completeResultBody()

let fetchMock: jest.Mock
let setItemSpy: jest.SpyInstance
let objectUrls: ObjectUrlMocks
// jsdom has no layout and does not implement window.scrollTo; the calls are recorded instead.
let scrollToSpy: jest.SpyInstance

beforeEach(() => {
  scrollToSpy = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
  window.localStorage.clear()
  window.sessionStorage.clear()
  objectUrls = installObjectUrlMocks()
  setNavigatorOnline(true)
  fetchMock = jest.fn()
  ;(globalThis as { fetch?: unknown }).fetch = fetchMock
  setItemSpy = jest.spyOn(Storage.prototype, 'setItem')
  prepareMock.mockReset()
  prepareMock.mockImplementation(async (file) => ({
    file: syntheticFile(file.name.replace(/\.\w+$/, '.jpg'), 'image/jpeg', file.name.startsWith('garment') ? GARMENT_BYTES : PHOTO_BYTES),
    width: 1152,
    height: 1536,
    quality: 0.86,
    sourceWidth: 3024,
    sourceHeight: 4032,
  }))
})

/**
 * Walks the journey for one garment photo (photo, garment mode, garment, occasion,
 * optional preferences, review) and returns the Analyze button, without pressing it.
 */
async function fillForm(user: ReturnType<typeof userEvent.setup>) {
  render(<AnalysisPage />)
  const next = () => user.click(screen.getByRole('button', { name: /continue/i }))

  expect(screen.getByTestId('upload-camera-input').getAttribute('capture')).toBe('user')
  await user.upload(screen.getByTestId('upload-gallery-input'), syntheticFile('selfie-original.png', 'image/png', 50_000))
  await screen.findByAltText('Current Photo preview')
  await next()

  // The garment mode is always chosen by the user; nothing is preselected.
  await user.click(screen.getByTestId('garment-mode-single'))
  await next()

  expect(screen.getByTestId('upload-camera-input').getAttribute('capture')).toBe('environment')
  await user.upload(screen.getByTestId('upload-gallery-input'), syntheticFile('garment-original.webp', 'image/webp', 60_000))
  await screen.findByAltText('Clothing Image preview')
  await next()

  await user.selectOptions(screen.getByTestId('occasion-select'), OCCASION)
  await next()

  // Style preferences are optional: continue without choosing any.
  await next()

  return screen.getByRole('button', { name: /analyze/i }) as HTMLButtonElement
}

describe('AnalysisPage capture', () => {
  it('uses the front camera for the personal photo and the rear camera for the garment', async () => {
    const user = userEvent.setup()
    await fillForm(user)
    expect(prepareMock).toHaveBeenCalledTimes(2)
  })

  it('keeps Continue disabled until a photo has been prepared', async () => {
    const user = userEvent.setup()
    render(<AnalysisPage />)
    const continueButton = screen.getByRole('button', { name: /continue/i }) as HTMLButtonElement
    expect(continueButton.disabled).toBe(true)

    await user.upload(screen.getByTestId('upload-gallery-input'), syntheticFile('selfie.jpg'))
    await screen.findByAltText('Current Photo preview')
    expect(continueButton.disabled).toBe(false)
  })

  it('still shows the chosen photo after going to the next step and back', async () => {
    const user = userEvent.setup()
    render(<AnalysisPage />)
    await user.upload(screen.getByTestId('upload-gallery-input'), syntheticFile('selfie.jpg'))
    await screen.findByAltText('Current Photo preview')

    await user.click(screen.getByRole('button', { name: /continue/i }))
    await user.click(screen.getByRole('button', { name: /back/i }))

    expect(await screen.findByAltText('Current Photo preview')).toBeTruthy()
  })
})

describe('AnalysisPage submission', () => {
  it('uploads nothing and stores no image before Analyze is pressed', async () => {
    const user = userEvent.setup()
    const analyze = await fillForm(user)

    expect(analyze.disabled).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(setItemSpy).not.toHaveBeenCalled()
    expect(window.sessionStorage.length).toBe(0)
  })

  it('sends both prepared images once, under generic file names, with the occasion', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, COMPLETE_RESULT))
    const analyze = await fillForm(user)

    await user.click(analyze)

    await screen.findByTestId('decision-report')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/analyze')
    expect(init.method).toBe('POST')
    const body = init.body as FormData
    expect(body.get('occasion')).toBe(OCCASION)
    const photo = body.get('photo') as File
    const garment = body.get('garment') as File
    expect([photo.name, photo.type, photo.size]).toEqual(['photo.jpg', 'image/jpeg', PHOTO_BYTES])
    expect([garment.name, garment.type, garment.size]).toEqual(['garment.jpg', 'image/jpeg', GARMENT_BYTES])
    // Exactly one garment file, and the mode the user chose is sent explicitly.
    expect(body.getAll('garment')).toHaveLength(1)
    expect(body.get('garmentMode')).toBe('single')
    expect(JSON.parse(String(body.get('styleProfile')))).toEqual({ preferredStyles: [], favoriteColors: [], occasionPreferences: [] })
    expect(body.has('aiStyleProfile')).toBe(false)
  })

  it('sends one request when Analyze is pressed twice before the page updates', async () => {
    const user = userEvent.setup()
    const pending = deferred<ReturnType<typeof fakeResponse>>()
    fetchMock.mockReturnValue(pending.promise)
    const analyze = await fillForm(user)

    // Both presses land before React re-renders, so only the in-flight guard can stop the second.
    act(() => {
      analyze.click()
      analyze.click()
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => pending.resolve(fakeResponse(200, COMPLETE_RESULT)))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows the loading state, with no Analyze button, while the request is in flight', async () => {
    const user = userEvent.setup()
    const pending = deferred<ReturnType<typeof fakeResponse>>()
    fetchMock.mockReturnValue(pending.promise)
    const analyze = await fillForm(user)

    await user.click(analyze)

    expect(screen.getByRole('status').textContent).toMatch(/Analyzing your decision/)
    expect(screen.queryByRole('button', { name: /analyze/i })).toBeNull()

    await act(async () => pending.resolve(fakeResponse(200, COMPLETE_RESULT)))
    expect(await screen.findByTestId('decision-report')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('never writes an image to browser storage during a full analysis', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, COMPLETE_RESULT))
    const analyze = await fillForm(user)

    await user.click(analyze)
    await screen.findByTestId('decision-report')

    expect(setItemSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it('releases every preview URL when the page unmounts', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<AnalysisPage />)
    await user.upload(screen.getByTestId('upload-gallery-input'), syntheticFile('selfie.jpg'))
    await screen.findByAltText('Current Photo preview')
    expect(objectUrls.live().length).toBeGreaterThan(0)

    unmount()

    expect(objectUrls.live()).toEqual([])
  })
})

describe('AnalysisPage error states', () => {
  const cases: Array<[string, number, unknown, string, RegExp]> = [
    ['400 invalid upload', 400, { error: 'invalid_upload', message: 'Garment photo: Image must be at least 512×512 pixels.' }, 'Invalid Upload', /Garment photo: Image must be at least 512×512 pixels/],
    ['400 missing image', 400, { error: 'missing_image', message: 'Please upload a personal photo, a garment image, and select an occasion before analyzing.' }, 'Missing Information', /select an occasion/],
    ['413 payload too large', 413, 'not json', 'Photos Too Large', /too large to send/],
    ['429 rate limited', 429, { error: 'rate_limit', message: 'You have reached the analysis limit for now. Please try again later.' }, 'Please Wait', /reached the analysis limit/],
    ['503 unavailable (spend guard fails closed)', 503, { error: 'service_unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' }, 'Service Unavailable', /temporarily unavailable/],
    ['504 timeout', 504, { error: 'server_error', message: 'The analysis took too long. Please try again.' }, 'Taking Too Long', /took too long/],
    ['502 unreliable output', 502, { error: 'server_error', message: 'The analysis could not be completed reliably. Please try again.' }, 'Something Went Wrong', /could not be completed reliably/],
  ]

  it.each(cases)('shows the right title and message for HTTP %s', async (_label, status, body, title, message) => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(status, body))
    const analyze = await fillForm(user)

    await user.click(analyze)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(title)
    expect(alert.textContent).toMatch(message)
    // No automatic retry.
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports being offline without sending the photos', async () => {
    const user = userEvent.setup()
    const analyze = await fillForm(user)
    setNavigatorOnline(false)

    await user.click(analyze)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('You Are Offline')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports a network failure without retrying', async () => {
    const user = userEvent.setup()
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const analyze = await fillForm(user)

    await user.click(analyze)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Connection Problem')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows the unable-to-analyze reason returned by the API', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, { status: 'unable_to_analyze', reason: 'No person is visible.', confidence: 'Low', next_step: 'Retake the photo.' }))
    const analyze = await fillForm(user)

    await user.click(analyze)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Unable to Analyze')
    expect(alert.textContent).toContain('No person is visible. Retake the photo.')
  })

  it('rejects a success response with an unexpected shape', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, { hello: 'world' }))
    const analyze = await fillForm(user)

    await user.click(analyze)

    expect((await screen.findByRole('alert')).textContent).toMatch(/unexpected response/)
    expect(screen.queryByTestId('decision-report')).toBeNull()
  })

  // A body that claims to be a result but is not one. Before the browser validated responses, the first of
  // these reached the report and crashed it (see e2e/failure-states.spec.ts).
  const MALFORMED: Array<[string, unknown]> = [
    ['"complete" with nothing else', { status: 'complete' }],
    ['"complete" without one of the six ratings', (() => { const body = completeResultBody(); delete (body.dimensions as Record<string, unknown>).seasonality; return body })()],
    ['"complete" with a rating outside the scale', completeResultBody({ dimensions: { ...completeResultBody().dimensions, occasion: { rating: 'Great', reason: 'x', confidence: 'High' } } })],
    ['"complete" with a score that is not a number', completeResultBody({ verdict_score: '4.1' })],
    ['"complete" with an unknown verdict band', completeResultBody({ overall_recommendation: 'Buy it' })],
    ['"unable_to_analyze" without its reason', { status: 'unable_to_analyze', confidence: 'Low', next_step: 'Try a clearer photo.' }],
  ]

  it.each(MALFORMED)('treats %s as an unexpected response, keeps every input, and sends nothing again', async (_label, body) => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, body))
    const analyze = await fillForm(user)

    await user.click(analyze)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Something Went Wrong')
    expect(alert.textContent).toContain('We received an unexpected response. Please try again.')
    expect(alert.textContent).toContain('Your photos and choices are still here.')
    expect(screen.queryByTestId('decision-report')).toBeNull()

    // Back to the review step with the photo, the garment and the occasion still chosen.
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(screen.getByRole('heading', { name: 'Review and analyze' })).toBeTruthy()
    expect(screen.getByAltText('Your photo, as it will be sent')).toBeTruthy()
    expect(screen.getByAltText('Garment, as it will be sent')).toBeTruthy()
    expect(screen.getByText(OCCASION)).toBeTruthy()
    expect((screen.getByRole('button', { name: /analyze/i }) as HTMLButtonElement).disabled).toBe(false)

    // Nothing was sent again on its own: a second request needs a second press.
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('returns to the form with both photos kept after an error, and allows a new attempt', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(fakeResponse(503, { error: 'service_unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' }))
    fetchMock.mockResolvedValueOnce(fakeResponse(200, COMPLETE_RESULT))
    const analyze = await fillForm(user)

    await user.click(analyze)
    await screen.findByRole('alert')
    await user.click(screen.getByRole('button', { name: /try again/i }))

    const retryAnalyze = screen.getByRole('button', { name: /analyze/i }) as HTMLButtonElement
    expect(retryAnalyze.disabled).toBe(false)
    await user.click(retryAnalyze)

    await screen.findByTestId('decision-report')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  })
})

describe('AnalysisPage report provenance (X-Verdict-Analysis-Mode)', () => {
  const MODE = 'X-Verdict-Analysis-Mode'
  const LEGACY_OUTPUT_1 = JSON.parse(readFileSync(path.join(process.cwd(), 'e2e', 'fixtures', 'analysis-responses', 'legacy-analysis-output-1.json'), 'utf8')).body
  const LEGACY_OUTPUT_3 = JSON.parse(readFileSync(path.join(process.cwd(), 'e2e', 'fixtures', 'analysis-responses', 'legacy-analysis-output-3.json'), 'utf8')).body
  const reportMode = () => screen.getByTestId('decision-report').getAttribute('data-analysis-mode')

  /** After "Compare": the photo and the mode are kept; a new garment and occasion are needed. */
  async function refillAfterCompare(user: ReturnType<typeof userEvent.setup>) {
    await user.upload(screen.getByTestId('upload-gallery-input'), syntheticFile('garment-second.webp', 'image/webp', 60_000))
    await screen.findByAltText('Clothing Image preview')
    await user.click(screen.getByRole('button', { name: /continue/i }))
    await user.selectOptions(screen.getByTestId('occasion-select'), OCCASION)
    await user.click(screen.getByRole('button', { name: /continue/i }))
    await user.click(screen.getByRole('button', { name: /continue/i }))
    return screen.getByRole('button', { name: /analyze/i })
  }

  /** After "New Analysis": the whole form again, on the page that is already rendered. */
  async function refillAfterReset(user: ReturnType<typeof userEvent.setup>) {
    const next = () => user.click(screen.getByRole('button', { name: /continue/i }))
    await user.upload(screen.getByTestId('upload-gallery-input'), syntheticFile('selfie-second.png', 'image/png', 50_000))
    await screen.findByAltText('Current Photo preview')
    await next()
    await user.click(screen.getByTestId('garment-mode-single'))
    await next()
    await user.upload(screen.getByTestId('upload-gallery-input'), syntheticFile('garment-third.webp', 'image/webp', 60_000))
    await screen.findByAltText('Clothing Image preview')
    await next()
    await user.selectOptions(screen.getByTestId('occasion-select'), OCCASION)
    await next()
    await next()
    return screen.getByRole('button', { name: /analyze/i })
  }

  it.each([
    ['mock', { [MODE]: 'mock' }],
    ['openai', { [MODE]: 'openai' }],
    ['unknown', {}],
    ['unknown', { [MODE]: 'production' }],
  ] as const)('hands %s to the report for %j', async (expected, headers) => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, COMPLETE_RESULT, headers))
    await user.click(await fillForm(user))

    await screen.findByTestId('decision-report')
    expect(reportMode()).toBe(expected)
  })

  it('does not let a valid header carry a malformed body past validation', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, { status: 'complete', overall_recommendation: 'Recommended' }, { [MODE]: 'openai' }))
    await user.click(await fillForm(user))

    expect((await screen.findByRole('alert')).textContent).toContain('We received an unexpected response. Please try again.')
    expect(screen.queryByTestId('decision-report')).toBeNull()
  })

  it('shows unable_to_analyze as before, with no report, whatever the header', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, { status: 'unable_to_analyze', reason: 'No person is visible.', confidence: 'Low', next_step: 'Upload a clearer photo.' }, { [MODE]: 'mock' }))
    await user.click(await fillForm(user))

    expect((await screen.findByRole('alert')).textContent).toContain('Unable to Analyze')
    expect(screen.queryByTestId('decision-report')).toBeNull()
  })

  it('shows a failed request as an error, never as a report', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(503, { error: 'service_unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' }, { [MODE]: 'mock' }))
    await user.click(await fillForm(user))

    expect((await screen.findByRole('alert')).textContent).toContain('Service Unavailable')
    expect(screen.queryByTestId('decision-report')).toBeNull()
  })

  it('aborts an in-flight request when the page is left, and renders no report', async () => {
    const user = userEvent.setup()
    const pending = deferred<unknown>()
    fetchMock.mockReturnValue(pending.promise)
    const analyze = await fillForm(user)
    await user.click(analyze)
    const signal = (fetchMock.mock.calls[0][1] as RequestInit).signal as AbortSignal
    expect(signal.aborted).toBe(false)

    // Unmounting the page is how a request is cancelled: the page aborts what is in flight.
    cleanup()
    expect(signal.aborted).toBe(true)
    pending.resolve(fakeResponse(200, COMPLETE_RESULT, { [MODE]: 'mock' }))
    await act(async () => { await pending.promise })

    expect(screen.queryByTestId('decision-report')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('a mock report followed, after Compare, by an openai response shows openai', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(fakeResponse(200, COMPLETE_RESULT, { [MODE]: 'mock' }))
    fetchMock.mockResolvedValueOnce(fakeResponse(200, highlyRecommendedResultBody(), { [MODE]: 'openai' }))
    await user.click(await fillForm(user))
    await screen.findByTestId('decision-report')
    expect(reportMode()).toBe('mock')

    await user.click(screen.getByRole('button', { name: 'Report: Compare' }))
    expect(screen.queryByTestId('decision-report')).toBeNull()
    await user.click(await refillAfterCompare(user))

    await waitFor(() => expect(screen.getByTestId('decision-report').textContent).toContain('Highly Recommended'))
    expect(reportMode()).toBe('openai')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('a mock report followed, after New Analysis, by a response without the header shows unknown', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(fakeResponse(200, COMPLETE_RESULT, { [MODE]: 'mock' }))
    fetchMock.mockResolvedValueOnce(fakeResponse(200, highlyRecommendedResultBody()))
    await user.click(await fillForm(user))
    await screen.findByTestId('decision-report')
    expect(reportMode()).toBe('mock')

    await user.click(screen.getByRole('button', { name: 'Report: New Analysis' }))
    expect(screen.queryByTestId('decision-report')).toBeNull()
    await user.click(await refillAfterReset(user))

    await waitFor(() => expect(screen.getByTestId('decision-report').textContent).toContain('Highly Recommended'))
    expect(reportMode()).toBe('unknown')
  })

  it('a mock report, then a failed attempt, then a retry with an unexpected header shows unknown', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(fakeResponse(200, COMPLETE_RESULT, { [MODE]: 'mock' }))
    fetchMock.mockResolvedValueOnce(fakeResponse(503, { error: 'service_unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' }))
    fetchMock.mockResolvedValueOnce(fakeResponse(200, highlyRecommendedResultBody(), { [MODE]: 'mock, openai' }))
    await user.click(await fillForm(user))
    await screen.findByTestId('decision-report')

    await user.click(screen.getByRole('button', { name: 'Report: Compare' }))
    await user.click(await refillAfterCompare(user))
    await screen.findByRole('alert')
    expect(screen.queryByTestId('decision-report')).toBeNull()

    await user.click(screen.getByRole('button', { name: /try again/i }))
    await user.click(screen.getByRole('button', { name: /analyze/i }))

    await waitFor(() => expect(screen.getByTestId('decision-report').textContent).toContain('Highly Recommended'))
    expect(reportMode()).toBe('unknown')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it.each([
    ['analysis-output/1', LEGACY_OUTPUT_1],
    ['analysis-output/3', LEGACY_OUTPUT_3],
  ])('still accepts a legacy %s response without the header, as unknown', async (_format, body) => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, body))
    await user.click(await fillForm(user))

    await screen.findByTestId('decision-report')
    expect(reportMode()).toBe('unknown')
  })
})

describe('AnalysisPage report entry: start of the page, focus on the report, once per result', () => {
  const MODE = 'X-Verdict-Analysis-Mode'
  const UNAVAILABLE = { error: 'service_unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' }
  const toTop = { top: 0, left: 0, behavior: 'instant' }

  it.each([
    ['mock', { [MODE]: 'mock' }],
    ['openai', { [MODE]: 'openai' }],
    ['unknown', {}],
  ] as const)('a %s report starts at the top of the page, instantly, with focus on the report', async (_mode, headers) => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, COMPLETE_RESULT, headers))
    const analyze = await fillForm(user)
    expect(scrollToSpy).not.toHaveBeenCalled()

    await user.click(analyze)
    const report = await screen.findByTestId('decision-report')

    expect(scrollToSpy).toHaveBeenCalledTimes(1)
    expect(scrollToSpy).toHaveBeenCalledWith(toTop)
    expect(document.activeElement).toBe(report)
  })

  it('does not move again when something inside the report changes', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, COMPLETE_RESULT, { [MODE]: 'mock' }))
    await user.click(await fillForm(user))
    await screen.findByTestId('decision-report')

    await user.click(screen.getByRole('button', { name: 'Report: open details' }))
    await user.click(screen.getByRole('button', { name: 'Report: details open' }))

    expect(scrollToSpy).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Report: open details' }))
  })

  it('moves once more for the report of a comparison, and not for leaving a report', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(fakeResponse(200, COMPLETE_RESULT, { [MODE]: 'mock' }))
    fetchMock.mockResolvedValueOnce(fakeResponse(200, highlyRecommendedResultBody(), { [MODE]: 'openai' }))
    await user.click(await fillForm(user))
    await screen.findByTestId('decision-report')

    await user.click(screen.getByRole('button', { name: 'Report: Compare' }))
    expect(scrollToSpy).toHaveBeenCalledTimes(1)

    const garment = syntheticFile('garment-second.webp', 'image/webp', 60_000)
    await user.upload(screen.getByTestId('upload-gallery-input'), garment)
    await screen.findByAltText('Clothing Image preview')
    await user.click(screen.getByRole('button', { name: /continue/i }))
    await user.selectOptions(screen.getByTestId('occasion-select'), OCCASION)
    await user.click(screen.getByRole('button', { name: /continue/i }))
    await user.click(screen.getByRole('button', { name: /continue/i }))
    await user.click(screen.getByRole('button', { name: /analyze/i }))

    await waitFor(() => expect(screen.getByTestId('decision-report').textContent).toContain('Highly Recommended'))
    expect(scrollToSpy).toHaveBeenCalledTimes(2)
    expect(document.activeElement).toBe(screen.getByTestId('decision-report'))
  })

  it.each([
    ['a failed request', () => fakeResponse(503, UNAVAILABLE, { [MODE]: 'mock' }), 'Service Unavailable'],
    ['unable_to_analyze', () => fakeResponse(200, { status: 'unable_to_analyze', reason: 'No person is visible.', confidence: 'Low', next_step: 'Upload a clearer photo.' }, { [MODE]: 'mock' }), 'Unable to Analyze'],
    ['a malformed body', () => fakeResponse(200, { status: 'complete' }, { [MODE]: 'openai' }), 'Something Went Wrong'],
  ] as const)('leaves the page where it is for %s, as before', async (_label, response, title) => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(response())
    await user.click(await fillForm(user))

    expect((await screen.findByRole('alert')).textContent).toContain(title)
    expect(scrollToSpy).not.toHaveBeenCalled()
  })

  it('leaves the page where it is when the request is cancelled', async () => {
    const user = userEvent.setup()
    const pending = deferred<unknown>()
    fetchMock.mockReturnValue(pending.promise)
    await user.click(await fillForm(user))

    cleanup()
    pending.resolve(fakeResponse(200, COMPLETE_RESULT, { [MODE]: 'mock' }))
    await act(async () => { await pending.promise })

    expect(scrollToSpy).not.toHaveBeenCalled()
  })
})

describe('AnalysisPage: no summary without a report (A2)', () => {
  it.each([
    ['a failed request', () => fakeResponse(503, { error: 'service_unavailable', message: 'The analysis service is temporarily unavailable. Please try again later.' }, { 'X-Verdict-Analysis-Mode': 'mock' })],
    ['unable_to_analyze', () => fakeResponse(200, { status: 'unable_to_analyze', reason: 'No person is visible.', confidence: 'Low', next_step: 'Upload a clearer photo.' }, { 'X-Verdict-Analysis-Mode': 'openai' })],
    // Backlog E: a refused verdict never reaches the report, so nothing can save it.
    ['a contradictory verdict', () => fakeResponse(200, completeResultBody({ overall_recommendation: 'Not Recommended', verdict_score: 2.3 }), { 'X-Verdict-Analysis-Mode': 'openai', 'X-Verdict-Scoring-Version': 'verdict-score/2' })],
    ['an unsupported scoring version', () => fakeResponse(200, COMPLETE_RESULT, { 'X-Verdict-Analysis-Mode': 'openai', 'X-Verdict-Scoring-Version': 'verdict-score/3' })],
  ] as const)('writes no saved summary for %s, even with automatic saving on', async (_label, response) => {
    const user = userEvent.setup()
    window.localStorage.setItem('verdict_saved_summaries_auto', 'true')
    fetchMock.mockResolvedValue(response())
    await user.click(await fillForm(user))

    await screen.findByRole('alert')
    expect(window.localStorage.getItem('verdict_saved_summaries')).toBeNull()
  })
})

describe('AnalysisPage verdict integrity (backlog E)', () => {
  const SCORING = 'X-Verdict-Scoring-Version'
  const MODE = 'X-Verdict-Analysis-Mode'
  const CURRENT = { [SCORING]: 'verdict-score/2', [MODE]: 'openai' }
  // The ratings of COMPLETE_RESULT calculate to Recommended, 4.3.
  const CONTRADICTORY = completeResultBody({ overall_recommendation: 'Not Recommended', verdict_score: 2.3 })
  const NOT_VERIFIED = ['Verdict Could Not Be Verified', 'The analysis returned a score or recommendation that could not be verified against its ratings. No verdict has been displayed or saved.']
  const VERSION = ['Analysis Version Mismatch', 'This analysis was produced using an incompatible scoring version. Refresh the page before starting another analysis. No verdict has been saved.']

  /** After "Compare": the photo and the mode are kept; a new garment and occasion are needed. */
  async function refillAfterCompare(user: ReturnType<typeof userEvent.setup>) {
    await user.upload(screen.getByTestId('upload-gallery-input'), syntheticFile('garment-second.webp', 'image/webp', 60_000))
    await screen.findByAltText('Clothing Image preview')
    await user.click(screen.getByRole('button', { name: /continue/i }))
    await user.selectOptions(screen.getByTestId('occasion-select'), OCCASION)
    await user.click(screen.getByRole('button', { name: /continue/i }))
    await user.click(screen.getByRole('button', { name: /continue/i }))
    return screen.getByRole('button', { name: /analyze/i })
  }

  it.each([
    ['a current scoring version', CURRENT],
    ['no scoring version (unversioned, still checked)', { [MODE]: 'openai' }],
  ] as const)('shows a result whose verdict matches its ratings, exactly as received, with %s', async (_label, headers) => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, COMPLETE_RESULT, headers))
    await user.click(await fillForm(user))

    const report = await screen.findByTestId('decision-report')
    expect(report.textContent).toContain('Recommended')
    expect(report.getAttribute('data-analysis-id')).not.toBe('none')
  })

  it.each([
    ['a current scoring version', CURRENT],
    ['no scoring version', { [MODE]: 'openai' }],
  ] as const)('refuses a contradictory verdict with %s: its own message, no report, inputs kept, nothing sent again', async (_label, headers) => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, CONTRADICTORY, headers))
    await user.click(await fillForm(user))

    const alert = await screen.findByRole('alert')
    expect(screen.getByRole('heading', { name: NOT_VERIFIED[0] })).toBeTruthy()
    expect(alert.textContent).toContain(NOT_VERIFIED[1])
    expect(alert.textContent).toContain('Your photos and choices are still here.')
    // Neither the received verdict nor a calculated replacement is shown.
    expect(alert.textContent).not.toMatch(/Not Recommended|Recommended,|2\.3|4\.3/)
    expect(screen.queryByTestId('decision-report')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Try Again' }))
    expect(screen.getByRole('heading', { name: 'Review and analyze' })).toBeTruthy()
    expect(screen.getByText(OCCASION)).toBeTruthy()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each(['verdict-score/3', 'verdict-score/1', '', 'Verdict-Score/2', 'verdict-score/2, verdict-score/2'])(
    'refuses a complete result whose scoring version is %j, even when its numbers match, and does not reload',
    async (version) => {
      const user = userEvent.setup()
      fetchMock.mockResolvedValue(fakeResponse(200, COMPLETE_RESULT, { [SCORING]: version, [MODE]: 'openai' }))
      await user.click(await fillForm(user))

      const alert = await screen.findByRole('alert')
      expect(screen.getByRole('heading', { name: VERSION[0] })).toBeTruthy()
      expect(alert.textContent).toContain(VERSION[1])
      expect(alert.textContent).toContain('Your photos and choices are still here, but refreshing the page will clear them.')
      expect(screen.queryByTestId('decision-report')).toBeNull()

      // The button only returns to the review step, with the inputs in place; it sends nothing.
      await user.click(screen.getByRole('button', { name: 'Back to Review' }))
      expect(screen.getByRole('heading', { name: 'Review and analyze' })).toBeTruthy()
      expect(screen.getByAltText('Your photo, as it will be sent')).toBeTruthy()
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(fetchMock).toHaveBeenCalledTimes(1)
    }
  )

  it('still shows unable_to_analyze as an abstention, whatever scoring version is sent with it', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, { status: 'unable_to_analyze', reason: 'No person is visible.', confidence: 'Low', next_step: 'Upload a clearer photo.' }, { [SCORING]: 'verdict-score/9' }))
    await user.click(await fillForm(user))

    expect(await screen.findByRole('heading', { name: 'Unable to Analyze' })).toBeTruthy()
    expect(screen.queryByTestId('decision-report')).toBeNull()
  })

  it('keeps structural problems as unexpected responses, distinct from a verdict that cannot be verified', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(fakeResponse(200, completeResultBody({ verdict_score: 'high' }), CURRENT))
    await user.click(await fillForm(user))

    expect(await screen.findByRole('heading', { name: 'Something Went Wrong' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: NOT_VERIFIED[0] })).toBeNull()
  })

  it('a verified report, then a refused one, then a verified one: the refusal shows nothing of the first, the last gets its own id and source', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(fakeResponse(200, COMPLETE_RESULT, { [SCORING]: 'verdict-score/2', [MODE]: 'mock' }))
    fetchMock.mockResolvedValueOnce(fakeResponse(200, CONTRADICTORY, CURRENT))
    fetchMock.mockResolvedValueOnce(fakeResponse(200, highlyRecommendedResultBody()))
    await user.click(await fillForm(user))
    const first = await screen.findByTestId('decision-report')
    const firstId = first.getAttribute('data-analysis-id')
    expect(first.getAttribute('data-analysis-mode')).toBe('mock')

    await user.click(screen.getByRole('button', { name: 'Report: Compare' }))
    await user.click(await refillAfterCompare(user))
    await screen.findByRole('heading', { name: NOT_VERIFIED[0] })
    expect(screen.queryByTestId('decision-report')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Try Again' }))
    await user.click(screen.getByRole('button', { name: /analyze/i }))
    const last = await screen.findByTestId('decision-report')
    expect(last.textContent).toContain('Highly Recommended')
    // Read from its own response, which had neither header: never the first report's mock source.
    expect(last.getAttribute('data-analysis-mode')).toBe('unknown')
    expect(last.getAttribute('data-analysis-id')).not.toBe('none')
    expect(last.getAttribute('data-analysis-id')).not.toBe(firstId)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('accepts the legitimate no-score result: nothing weighted rated, Consider Alternatives, 0', async () => {
    const user = userEvent.setup()
    const unrated = { rating: 'Unable to Evaluate', reason: 'Not visible.', confidence: 'Low' }
    const dimensions = { occasion: unrated, color: unrated, formality: unrated, seasonality: unrated, style: { rating: 'Good', reason: 'Consistent.', confidence: 'Low' }, style_preference_match: unrated }
    fetchMock.mockResolvedValue(fakeResponse(200, completeResultBody({ dimensions, overall_recommendation: 'Consider Alternatives', verdict_score: 0 }), CURRENT))
    await user.click(await fillForm(user))

    expect((await screen.findByTestId('decision-report')).textContent).toContain('Consider Alternatives')
  })
})
