/**
 * @jest-environment jsdom
 *
 * R1: the report's "Photo evidence" note. It states what the application measured and what the model reported, each
 * with its source, apart from the verdict. It is shown only for a result that carries photo checks; a result from
 * before R1 renders exactly as it did. The verdict, the score and the ratings are shown as calculated.
 */
import { cleanup, render, screen, within } from '@testing-library/react'
import DecisionReport from '@/components/fashion/DecisionReport'
import { PHOTO_CHECKS_VERSION, type PhotoBrightness, type PhotoChecks } from '@/lib/constants/photoChecks'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { computeVerdict } from '@/lib/services/analysisService'
import { NEXT_STEP_SENTENCES } from '@/lib/services/reportSummary'
import { NO_PHOTO_LIMITATION, PHOTO_EVIDENCE_CAVEAT } from '@/lib/services/photoEvidence'
import type { GarmentMode } from '@/lib/constants/garmentModes'
import type { ImageLimitation, Observations } from '@/types/schema'
import { allRated } from '../helpers/fixtures'

jest.mock('next/link', () => {
  const React = jest.requireActual('react')
  return { __esModule: true, default: (props: { href: string; children?: unknown; className?: string }) => React.createElement('a', { href: props.href, className: props.className }, props.children) }
})

const checks = (...brightness: PhotoBrightness[]): PhotoChecks => ({ version: PHOTO_CHECKS_VERSION, garment_images: brightness.map((value, index) => ({ image: index + 1, brightness: value })) })

function observations(limits: ImageLimitation[][]): Observations {
  return {
    availability: 'available',
    images: limits.map((entry, index) => ({ image: index + 1, garment: 'Blazer', category: 'outerwear', identification: 'observed', colours: { dominant: ['navy'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: ['Notched lapels'], limits: entry })),
  } as Observations
}

function report(rating: 'Excellent' | 'Good', { limits = [[]] as ImageLimitation[][], photoChecks, garmentMode }: { limits?: ImageLimitation[][]; photoChecks?: unknown; garmentMode?: GarmentMode } = {}) {
  const result = buildCompleteAnalysisResult(allRated(rating) as never, undefined, { observations: observations(limits), photoChecks, ...(garmentMode ? { garmentMode } : {}) })
  render(<DecisionReport {...PROPS} result={result} />)
  return result
}

/** The props every report needs; none of them is exercised here. */
const PROPS = { onReset: () => undefined, onCompare: () => undefined, occasion: 'Client Presentation' }

const note = () => screen.queryByTestId('photo-evidence')

afterEach(cleanup)

describe('the photo-evidence note', () => {
  it('Highly Recommended with a dark photo: the band and score stand, the next step is qualified, and the note names the measurement', () => {
    const result = report('Excellent', { photoChecks: checks('low') })
    expect(screen.getByTestId('verdict-band').textContent).toBe('Highly Recommended')
    expect(result.verdict_score).toBe(computeVerdict(allRated('Excellent') as never).verdict_score)
    expect(screen.getByTestId('verdict-text').textContent).toContain(NEXT_STEP_SENTENCES.low_measured_brightness)
    const section = note() as HTMLElement
    expect(section.getAttribute('data-basis')).toBe('measured')
    expect(within(section).getByText('Photo evidence')).toBeTruthy()
    expect(within(section).getByText('Measured by the application: the garment photo has low brightness.')).toBeTruthy()
    expect(within(section).getByText(PHOTO_EVIDENCE_CAVEAT)).toBeTruthy()
    expect(screen.queryByText('You can move forward with this purchase with confidence.')).toBeNull()
  })

  it('Recommended with a dark photo', () => {
    report('Good', { photoChecks: checks('low') })
    expect(screen.getByTestId('verdict-band').textContent).toBe('Recommended')
    expect(screen.getByTestId('verdict-text').textContent).toContain(NEXT_STEP_SENTENCES.low_measured_brightness)
    expect((note() as HTMLElement).getAttribute('data-basis')).toBe('measured')
  })

  it('a positive result with nothing detected or reported: says exactly that, and the next step is the plain positive one', () => {
    report('Excellent', { photoChecks: checks('not_low') })
    const section = note() as HTMLElement
    expect(section.getAttribute('data-basis')).toBe('none')
    expect(within(section).getByText(NO_PHOTO_LIMITATION)).toBeTruthy()
    expect(screen.getByTestId('verdict-text').textContent).toContain(NEXT_STEP_SENTENCES.highly_recommended)
    expect(section.textContent).not.toMatch(/good photo|high quality|verified|clear photo/i)
  })

  it('a limit the model reported, with a measurement that is not low', () => {
    report('Excellent', { limits: [['blur']], photoChecks: checks('not_low') })
    const section = note() as HTMLElement
    expect(section.getAttribute('data-basis')).toBe('reported')
    expect(within(section).getByText('Reported by the model: blurred.')).toBeTruthy()
    expect(section.textContent).not.toContain('Measured by the application')
    expect(screen.getByTestId('verdict-text').textContent).toContain(NEXT_STEP_SENTENCES.limited_photo_evidence)
  })

  it('measured and reported together: two lines, each with its source, and no repeated sentence in the report', () => {
    report('Excellent', { limits: [['lighting']], photoChecks: checks('low') })
    const section = note() as HTMLElement
    expect(section.getAttribute('data-basis')).toBe('both')
    expect(within(section).getByText('Measured by the application: the garment photo has low brightness.')).toBeTruthy()
    expect(within(section).getByText('Reported by the model: lighting may affect the colours.')).toBeTruthy()
    expect(screen.queryAllByText('The garment photo has low measured brightness, which may make colour and garment details harder to assess.')).toHaveLength(0)
    expect(screen.getAllByText(/The garment photo limits this assessment: lighting may affect the colours\./)).toHaveLength(1)
  })

  it('measurement unavailable: stated, and nothing is claimed about the photo', () => {
    report('Excellent', { photoChecks: checks('unavailable') })
    const section = note() as HTMLElement
    expect(within(section).getByText('Brightness could not be measured for the garment photo.')).toBeTruthy()
    expect(within(section).getByText('The model reported no photo limitations.')).toBeTruthy()
    expect(section.textContent).not.toContain('No low-brightness warning')
    expect(section.textContent).not.toContain(NO_PHOTO_LIMITATION)
    expect(screen.getByTestId('verdict-text').textContent).toContain(NEXT_STEP_SENTENCES.highly_recommended)
  })

  it('several views, one dark: that view is named and the verdict text is not qualified', () => {
    report('Excellent', { limits: [[], [], []], photoChecks: checks('not_low', 'low', 'not_low'), garmentMode: 'same_garment_views' })
    const section = note() as HTMLElement
    expect(within(section).getByText('Measured by the application: view 2 has low brightness.')).toBeTruthy()
    expect(section.textContent).not.toMatch(/view 1|view 3|views/)
    expect(screen.getByTestId('verdict-text').textContent).not.toContain(NEXT_STEP_SENTENCES.low_measured_brightness)
  })

  it('an outfit, two of three items dark: both are named in the note and in the next step, the third is not', () => {
    report('Good', { limits: [[], [], []], photoChecks: checks('low', 'not_low', 'low'), garmentMode: 'outfit_items' })
    expect(screen.getByTestId('verdict-text').textContent).toContain('The ratings are positive, but low brightness was measured for Items 1 and 3; check those items with clearer photos before purchasing.')
    const section = note() as HTMLElement
    expect(within(section).getByText('Measured by the application: items 1 and 3 have low brightness.')).toBeTruthy()
    expect(section.textContent).not.toMatch(/item 2|items 1, 2/)
  })
})

describe('results without usable photo checks render as before', () => {
  it('a result from before R1 has no note and no other difference', () => {
    const { container: before } = render(<DecisionReport {...PROPS} result={buildCompleteAnalysisResult(allRated('Good') as never, undefined, { observations: observations([[]]) })} />)
    expect(note()).toBeNull()
    const html = before.innerHTML
    cleanup()
    // The same result with malformed checks: the server drops them, so the report is identical.
    const { container: malformed } = render(<DecisionReport {...PROPS} result={buildCompleteAnalysisResult(allRated('Good') as never, undefined, { observations: observations([[]]), photoChecks: { version: 'photo-checks/9', garment_images: [] } })} />)
    expect(note()).toBeNull()
    expect(malformed.innerHTML).toBe(html)
  })

  it('a legacy result with only the core fields renders without the note', () => {
    render(<DecisionReport {...PROPS} result={buildCompleteAnalysisResult(allRated('Excellent') as never)} />)
    expect(note()).toBeNull()
    expect(screen.getByTestId('verdict-band').textContent).toBe('Highly Recommended')
  })

  it('a note is the only thing the field adds to an otherwise identical report', () => {
    const base = { observations: observations([[]]) }
    const { container: without } = render(<DecisionReport {...PROPS} result={buildCompleteAnalysisResult(allRated('Good') as never, undefined, base)} />)
    const plain = without.innerHTML
    cleanup()
    const { container: withNote } = render(<DecisionReport {...PROPS} result={buildCompleteAnalysisResult(allRated('Good') as never, undefined, { ...base, photoChecks: checks('not_low') })} />)
    const section = note() as HTMLElement
    section.remove()
    expect(withNote.innerHTML).toBe(plain)
  })
})
