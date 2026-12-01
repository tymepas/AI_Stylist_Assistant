/**
 * @jest-environment jsdom
 *
 * The decision report when parts of a result are malformed. A malformed
 * optional block is shown as unavailable, a fault inside one optional section
 * is contained to that section, and a result without its ratings is never
 * rendered as a report.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { render, screen } from '@testing-library/react'
import DecisionReport from '@/components/fashion/DecisionReport'
import { checkAnalysisResponse } from '@/lib/services/analysisResponseValidation'
import type { CompleteAnalysisResult } from '@/types/schema'

jest.mock('next/link', () => {
  const React = jest.requireActual('react')
  return { __esModule: true, default: (props: { href: string; children?: unknown; className?: string }) => React.createElement('a', { href: props.href, className: props.className }, props.children) }
})

const FIXTURES = path.join(__dirname, '..', '..', 'e2e', 'fixtures', 'analysis-responses')
const body = (name: string) => JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), 'utf8')).body as CompleteAnalysisResult

function renderReport(result: CompleteAnalysisResult) {
  return render(<DecisionReport result={result} occasion="Corporate Interview" onReset={() => undefined} onCompare={() => undefined} />)
}

beforeEach(() => {
  jest.restoreAllMocks()
})

describe('malformed parts of a result', () => {
  it('renders a result whose optional blocks were malformed, with each gap stated and the verdict intact', () => {
    const malformed = { ...body('single-garment-full'), observations: { availability: 'available', images: [{ image: 1 }] }, evidence: 'none', occasion_context: { occasion: 1 }, shopping_advisor: { availability: 'available', recommendations: 'many' } }
    const checked = checkAnalysisResponse(malformed)
    if (!checked.ok || checked.result.status !== 'complete') throw new Error('the core is valid')

    renderReport(checked.result)
    expect(screen.getByTestId('verdict-band').textContent).toBe('Highly Recommended')
    expect(screen.getByTestId('observations-unavailable')).toBeTruthy()
    expect(screen.getByTestId('observations-unavailable').textContent).toContain('The evidence behind each rating is not available either.')
    expect(screen.getByTestId('shopping-advisor-unavailable')).toBeTruthy()
    expect(screen.queryByTestId('occasion-context')).toBeNull()
    expect(screen.getAllByRole('heading', { level: 4 }).slice(0, 6).map((heading) => heading.textContent)).toEqual(['Occasion fit', 'Formality', 'Style preference match', 'Color harmony', 'Seasonality', 'Style consistency'])
  })

  it('contains a failure inside one optional section and keeps the verdict and ratings', () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
    // Bypasses validation on purpose: an observation without its colours makes that section throw.
    const result = { ...body('single-garment-full'), observations: { availability: 'available', images: [{ image: 1, garment: 'blazer', category: 'suiting', identification: 'observed', colour_status: 'observed', pattern: 'solid', details: [], limits: [] }] } } as unknown as CompleteAnalysisResult

    renderReport(result)
    // Each optional part that reads the broken observation is contained on its own: the section and the evidence panels.
    const notes = screen.getAllByTestId('report-section-failed').map((note) => note.textContent)
    expect(notes).toContainEqual(expect.stringContaining('What Verdict AI observed could not be shown for this analysis.'))
    expect(notes.every((note) => /could not be shown for this analysis\. The verdict and the six ratings do not depend on it\./.test(note ?? ''))).toBe(true)
    expect(screen.getByTestId('verdict-band').textContent).toBe('Highly Recommended')
    expect(screen.getByRole('img', { name: /Calculated score 4\.9 out of 5/ })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'The six ratings' })).toBeTruthy()
  })

  it('does not hide a result without its ratings behind a section note: the report itself fails', () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const broken = { ...body('single-garment-full'), dimensions: undefined } as unknown as CompleteAnalysisResult
    expect(() => renderReport(broken)).toThrow()
  })
})
