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
