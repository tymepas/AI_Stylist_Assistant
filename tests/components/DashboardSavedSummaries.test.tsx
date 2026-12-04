/**
 * @jest-environment jsdom
 *
 * Dashboard: the compact saved-summary cards say where each analysis came from
 * (version 2), a stored version-1 document is shown as "unknown" without being
 * rewritten, and the built-in examples are unchanged when nothing is saved.
 * Synthetic summaries only.
 */

import { render, screen, within } from '@testing-library/react'
import DashboardPage from '@/app/dashboard/page'
import { SAVED_SUMMARIES_KEY } from '@/lib/services/savedSummaryService'

jest.mock('next/link', () => {
  const React = jest.requireActual('react')
  return { __esModule: true, default: (props: { href: string; children?: unknown; className?: string }) => React.createElement('a', { href: props.href, className: props.className }, props.children) }
})

const RATINGS = { occasion: 'Good', color: 'Good', formality: 'Excellent', seasonality: 'Fair', style: 'Good', style_preference_match: 'Good' }
const entry = (id: string, hour: number, extra: Record<string, unknown> = {}) => ({
  id, savedAt: `2026-11-20T${String(hour).padStart(2, '0')}:00:00.000Z`, occasion: 'Office Work', garmentMode: 'single', verdict: 'Recommended', score: 3.9, ratings: RATINGS, ...extra,
})

beforeEach(() => window.localStorage.clear())

const savedList = () => screen.getByRole('list', { name: 'Your saved summaries' })
const sources = () => within(savedList()).getAllByTestId('summary-source').map((element) => element.getAttribute('data-analysis-mode'))

describe('Dashboard saved summaries', () => {
  it('labels each compact card with its source, mock clearly apart from the others', async () => {
    window.localStorage.setItem(SAVED_SUMMARIES_KEY, JSON.stringify({ version: 2, summaries: [
      entry('dash-mock-0001', 12, { analysisMode: 'mock' }),
      entry('dash-openai-0001', 11, { analysisMode: 'openai' }),
      entry('dash-unknown-0001', 10, { analysisMode: 'unknown' }),
    ] }))
    render(<DashboardPage />)

    await screen.findByRole('list', { name: 'Your saved summaries' })
    expect(sources()).toEqual(['mock', 'openai', 'unknown'])
    const [mock, openai, unknown] = within(savedList()).getAllByRole('article')
    expect(within(mock).getByTestId('summary-source').textContent).toBe('Mock exampleNo photo was analysed.')
    expect(within(openai).getByTestId('summary-source').textContent).toBe('OpenAI analysis')
    expect(within(unknown).getByTestId('summary-source').textContent).toContain('Analysis source unknown')
  })

  it('shows a version-1 document as unknown and does not rewrite it', async () => {
    const raw = JSON.stringify({ version: 1, summaries: [entry('dash-legacy-0001', 9), entry('dash-legacy-0002', 8, { score: null, verdict: 'Consider Alternatives' })] })
    window.localStorage.setItem(SAVED_SUMMARIES_KEY, raw)
    const setItem = jest.spyOn(Storage.prototype, 'setItem')
    render(<DashboardPage />)

    await screen.findByRole('list', { name: 'Your saved summaries' })
    expect(sources()).toEqual(['unknown', 'unknown'])
    expect(setItem).not.toHaveBeenCalledWith(SAVED_SUMMARIES_KEY, expect.anything())
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe(raw)
    setItem.mockRestore()
  })

  it('keeps the built-in examples, labelled as examples, when nothing is saved', async () => {
    render(<DashboardPage />)
    const examples = await screen.findByRole('list', { name: 'Example reports, not your data' })
    expect(within(examples).getAllByText('Example').length).toBeGreaterThan(0)
    expect(screen.queryByTestId('summary-source')).toBeNull()
  })
})
