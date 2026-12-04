/**
 * @jest-environment jsdom
 *
 * Saving a summary from the decision report: only when asked (or when the
 * user turned automatic saving on), once per result, removable, and honest
 * when the browser refuses to store it.
 */

import { StrictMode } from 'react'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DecisionReport from '@/components/fashion/DecisionReport'
import SaveSummaryPanel from '@/components/fashion/SaveSummaryPanel'
import type { AnalysisMode } from '@/lib/services/analysisProvenance'
import { AUTO_SAVE_KEY, SAVED_SUMMARIES_KEY, readSavedSummaries } from '@/lib/services/savedSummaryService'
import type { CompleteAnalysisResult } from '@/types/schema'

jest.mock('next/link', () => {
  const React = jest.requireActual('react')
  return { __esModule: true, default: (props: { href: string; children?: unknown; className?: string }) => React.createElement('a', { href: props.href, className: props.className }, props.children) }
})

const FIXTURES = path.join(__dirname, '..', '..', 'e2e', 'fixtures', 'analysis-responses')
const body = (name: string) => JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), 'utf8')).body as CompleteAnalysisResult

function renderReport(result: CompleteAnalysisResult, extra: { analysisId?: string } = {}) {
  return render(<DecisionReport result={result} occasion="Corporate Interview" garmentMode="single" onReset={() => undefined} onCompare={() => undefined} {...extra} />)
}

beforeEach(() => {
  window.localStorage.clear()
  jest.restoreAllMocks()
})

describe('saving a summary from the report', () => {
  it('offers to save only when asked, saves the summary once, and can remove it', async () => {
    const user = userEvent.setup()
    renderReport(body('single-garment-full'), { analysisId: 'report-test-0001' })

    const panel = await screen.findByTestId('save-summary')
    expect(panel.textContent).toContain('Keep a summary of this decision?')
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBeNull()

    await user.click(within(panel).getByRole('button', { name: 'Save summary' }))
    expect(panel.textContent).toContain('Summary saved on this device')
    expect(readSavedSummaries().summaries.map((entry) => [entry.id, entry.occasion, entry.verdict])).toEqual([['report-test-0001', 'Corporate Interview', 'Highly Recommended']])

    await user.click(within(panel).getByRole('button', { name: 'Remove summary' }))
    expect(panel.textContent).toContain('Summary removed')
    expect(readSavedSummaries().summaries).toEqual([])
  })

  it('saves automatically, once, when the user turned saved summaries on', async () => {
    window.localStorage.setItem(AUTO_SAVE_KEY, 'true')
    render(
      <StrictMode>
        <DecisionReport result={body('single-garment-full')} occasion="Corporate Interview" garmentMode="single" analysisId="report-test-0002" onReset={() => undefined} onCompare={() => undefined} />
      </StrictMode>
    )
    expect((await screen.findByTestId('save-summary')).textContent).toContain('Saved automatically because you turned on saved summaries.')
    expect(readSavedSummaries().summaries.map((entry) => entry.id)).toEqual(['report-test-0002'])
  })

  it('says so when the browser refuses to store the summary', async () => {
    const user = userEvent.setup()
    renderReport(body('single-garment-full'), { analysisId: 'report-test-0003' })
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Quota exceeded', 'QuotaExceededError') })
    await user.click(await screen.findByRole('button', { name: 'Save summary' }))
    expect(screen.getByRole('alert').textContent).toContain('Your browser did not allow it to be stored. Nothing was saved.')
  })

  it('never saves over summaries it cannot read, and points to History instead', async () => {
    const user = userEvent.setup()
    window.localStorage.setItem(SAVED_SUMMARIES_KEY, JSON.stringify({ version: 99, summaries: [] }))
    renderReport(body('single-garment-full'), { analysisId: 'report-test-0004' })
    await user.click(await screen.findByRole('button', { name: 'Save summary' }))
    expect(screen.getByRole('alert').textContent).toContain('Summaries already stored on this device could not be read, so nothing was changed.')
    expect(screen.getByRole('link', { name: 'Open History' }).getAttribute('href')).toBe('/dashboard/history')
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe(JSON.stringify({ version: 99, summaries: [] }))
  })

  it('shows no save option without an analysis id', () => {
    renderReport(body('single-garment-full'))
    expect(screen.queryByTestId('save-summary')).toBeNull()
  })
})

describe('the analysis source is saved with the summary (version 2)', () => {
  const stored = () => JSON.parse(window.localStorage.getItem(SAVED_SUMMARIES_KEY) as string) as { version: number; summaries: Array<Record<string, unknown>> }
  const renderWithMode = (analysisMode: AnalysisMode | undefined, analysisId: string, ui: 'report' | 'panel' = 'report') =>
    ui === 'report'
      ? render(<DecisionReport result={body('single-garment-full')} analysisMode={analysisMode} occasion="Corporate Interview" garmentMode="single" analysisId={analysisId} onReset={() => undefined} onCompare={() => undefined} />)
      : render(<SaveSummaryPanel result={body('single-garment-full')} analysisMode={analysisMode} occasion="Corporate Interview" garmentMode="single" analysisId={analysisId} />)

  it.each(['mock', 'openai', 'unknown'] as const)('a manual save of a %s report stores that source in a version-2 summary', async (mode) => {
    const user = userEvent.setup()
    renderWithMode(mode, `manual-${mode}-0001`)
    await user.click(await screen.findByRole('button', { name: 'Save summary' }))

    expect(stored().version).toBe(2)
    expect(stored().summaries).toHaveLength(1)
    expect(stored().summaries[0]).toMatchObject({ id: `manual-${mode}-0001`, analysisMode: mode, verdict: 'Highly Recommended', score: 4.9 })
    expect(Object.keys(stored().summaries[0])).toHaveLength(8)
  })

  it.each(['mock', 'openai'] as const)('an automatic save of a %s report stores the same source', async (mode) => {
    window.localStorage.setItem(AUTO_SAVE_KEY, 'true')
    renderWithMode(mode, `auto-${mode}-0001`)
    expect((await screen.findByTestId('save-summary')).textContent).toContain('Saved automatically')
    expect(stored().summaries).toEqual([expect.objectContaining({ id: `auto-${mode}-0001`, analysisMode: mode })])
  })

  it.each([
    ['missing', undefined],
    ['not a known mode', 'production' as AnalysisMode],
  ])('stores unknown when the source is %s', async (_label, mode) => {
    const user = userEvent.setup()
    renderWithMode(mode, 'source-unknown-0001', 'panel')
    await user.click(await screen.findByRole('button', { name: 'Save summary' }))
    expect(stored().summaries[0].analysisMode).toBe('unknown')
  })

  it('with automatic saving off, a mock report writes nothing until the user saves', async () => {
    renderWithMode('mock', 'opt-out-0001')
    await screen.findByRole('button', { name: 'Save summary' })
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBeNull()
  })

  it('says that the analysis source and a random ID are kept, and still that photos and the full report are not', async () => {
    renderWithMode('mock', 'disclosure-0001')
    const panel = await screen.findByTestId('save-summary')
    expect(panel.textContent).toContain('the analysis source (mock example, OpenAI analysis or unknown), when it was saved and a random ID, in this browser only')
    expect(panel.textContent).toContain('Photos, descriptions and the full report are never kept.')
  })

  it('stores null for a report that showed no score', async () => {
    const user = userEvent.setup()
    const noScore = JSON.parse(JSON.stringify(body('single-garment-full'))) as CompleteAnalysisResult
    for (const key of ['occasion', 'color', 'formality', 'seasonality', 'style_preference_match'] as const) noScore.dimensions[key].rating = 'Unable to Evaluate'
    noScore.overall_recommendation = 'Consider Alternatives'
    noScore.verdict_score = 0
    render(<SaveSummaryPanel result={noScore} analysisMode="openai" occasion="Corporate Interview" garmentMode="single" analysisId="no-score-0001" />)
    await user.click(await screen.findByRole('button', { name: 'Save summary' }))
    expect(stored().summaries[0]).toMatchObject({ score: null, verdict: 'Consider Alternatives', analysisMode: 'openai' })
  })
})
