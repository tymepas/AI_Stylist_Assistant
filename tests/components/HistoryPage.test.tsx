/**
 * @jest-environment jsdom
 *
 * History: saved summaries are opt-in, listed from this browser only, and can
 * be deleted one at a time or all at once after a confirmation.
 */

import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import HistoryPage from '@/app/dashboard/history/page'
import { AUTO_SAVE_KEY, SAVED_SUMMARIES_KEY, readSavedSummaries, saveSummary, type SavedSummary } from '@/lib/services/savedSummaryService'

jest.mock('next/link', () => {
  const React = jest.requireActual('react')
  return { __esModule: true, default: (props: { href: string; children?: unknown; className?: string }) => React.createElement('a', { href: props.href, className: props.className }, props.children) }
})
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))

const RATINGS = { occasion: 'Excellent', color: 'Good', formality: 'Excellent', seasonality: 'Good', style: 'Good', style_preference_match: 'Fair' } as const

function summary(id: string, occasion: string, savedAt: string, analysisMode: SavedSummary['analysisMode'] = 'unknown'): SavedSummary {
  return { id, occasion, savedAt, garmentMode: 'single', verdict: 'Recommended', score: 3.9, ratings: { ...RATINGS }, analysisMode }
}

beforeAll(() => {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

beforeEach(() => window.localStorage.clear())

describe('History', () => {
  it('explains that nothing is stored by default and that unsaved analyses cannot be recovered', async () => {
    render(<HistoryPage />)
    expect(screen.getByRole('heading', { level: 2, name: 'No saved analyses' })).toBeTruthy()
    expect(screen.getByText(/Analyses you ran without saving a summary cannot be recovered/)).toBeTruthy()
    expect(await screen.findByTestId('history-empty')).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Save summaries automatically' }).getAttribute('aria-checked')).toBe('false')
  })

  it('turns automatic saving on and off in this browser', async () => {
    const user = userEvent.setup()
    render(<HistoryPage />)
    const toggle = screen.getByRole('switch', { name: 'Save summaries automatically' })
    await user.click(toggle)
    expect(window.localStorage.getItem(AUTO_SAVE_KEY)).toBe('true')
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    await user.click(toggle)
    expect(window.localStorage.getItem(AUTO_SAVE_KEY)).toBeNull()
  })

  it('lists saved summaries newest first, with their verdict, score, occasion and ratings only', () => {
    saveSummary(summary('aaaaaaaa-1', 'College', '2026-11-01T09:00:00.000Z'))
    saveSummary(summary('bbbbbbbb-2', 'Wedding Guest', '2026-12-01T09:00:00.000Z'))
    render(<HistoryPage />)
    expect(screen.getByRole('heading', { level: 2, name: 'Saved summaries' })).toBeTruthy()
    const cards = screen.getAllByRole('article')
    expect(cards.map((card) => card.getAttribute('aria-label')?.replace(/, saved .*$/, ''))).toEqual(['Saved summary: Recommended for Wedding Guest', 'Saved summary: Recommended for College'])
    // Each name carries its date, so two summaries for the same occasion are told apart.
    expect(cards[0].getAttribute('aria-label')).toMatch(/, saved .*2026/)
    expect(within(cards[0]).getByText('3.9')).toBeTruthy()
    expect(within(cards[0]).getByRole('list', { name: 'The six ratings' }).children).toHaveLength(6)
  })

  it('deletes one summary only after confirmation', async () => {
    const user = userEvent.setup()
    saveSummary(summary('aaaaaaaa-1', 'College', '2026-11-01T09:00:00.000Z'))
    saveSummary(summary('bbbbbbbb-2', 'Wedding Guest', '2026-12-01T09:00:00.000Z'))
    render(<HistoryPage />)

    await user.click(screen.getByRole('button', { name: /^Delete the summary for College, saved / }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this summary?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(readSavedSummaries().summaries).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: /^Delete the summary for College, saved / }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete summary' }))
    expect(readSavedSummaries().summaries.map((entry) => entry.id)).toEqual(['bbbbbbbb-2'])
    expect(screen.getAllByRole('article')).toHaveLength(1)
    // The deleted card's button is gone; focus is on the page heading, not lost.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2 })))
  })

  it('clears every summary after confirmation', async () => {
    const user = userEvent.setup()
    saveSummary(summary('aaaaaaaa-1', 'College', '2026-11-01T09:00:00.000Z'))
    saveSummary(summary('bbbbbbbb-2', 'Wedding Guest', '2026-12-01T09:00:00.000Z'))
    render(<HistoryPage />)

    await user.click(screen.getByRole('button', { name: 'Delete all' }))
    await user.click(within(screen.getByRole('alertdialog', { name: 'Delete all saved summaries?' })).getByRole('button', { name: 'Delete all' }))
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: 'No saved analyses' })).toBeTruthy()
  })

  it('says when stored summaries cannot be read, and when storage is blocked', () => {
    window.localStorage.setItem(SAVED_SUMMARIES_KEY, 'not json')
    const { unmount } = render(<HistoryPage />)
    expect(screen.getByTestId('history-unreadable')).toBeTruthy()
    unmount()

    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('SecurityError') })
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
    render(<HistoryPage />)
    expect(screen.getByTestId('history-storage-unavailable')).toBeTruthy()
    expect((screen.getByRole('switch', { name: 'Save summaries automatically' }) as HTMLButtonElement).disabled).toBe(true)
    jest.restoreAllMocks()
  })
})

describe('History: where each summary came from (version 2)', () => {
  const sourceOf = (card: HTMLElement) => within(card).getByTestId('summary-source')

  it('labels every card in words: mock example, OpenAI analysis or unknown', () => {
    saveSummary(summary('aaaaaaaa-1', 'College', '2026-11-01T09:00:00.000Z', 'unknown'))
    saveSummary(summary('bbbbbbbb-2', 'Wedding Guest', '2026-11-02T09:00:00.000Z', 'openai'))
    saveSummary(summary('cccccccc-3', 'Office Work', '2026-11-03T09:00:00.000Z', 'mock'))
    render(<HistoryPage />)
    const [mock, openai, unknown] = screen.getAllByRole('article')

    expect(sourceOf(mock).textContent).toBe('Mock exampleNo photo was analysed.')
    expect(sourceOf(openai).textContent).toBe('OpenAI analysis')
    expect(sourceOf(unknown).textContent).toBe('Analysis source unknownThe original execution mode is unavailable.')
    // The label is part of each card's name, so it is announced with the card.
    expect(mock.getAttribute('aria-label')).toMatch(/, Mock example$/)
    expect(unknown.getAttribute('aria-label')).toMatch(/, Analysis source unknown$/)
    // Nothing claims more than the source: no accuracy or "live" wording.
    expect(document.body.textContent).not.toMatch(/verified|accurate analysis|live analysis/i)
  })

  it('lists a stored version-1 document with every summary marked unknown, and does not rewrite it', () => {
    const legacy = { version: 1, summaries: [
      { id: 'legacy-0001', savedAt: '2026-11-20T09:00:00.000Z', occasion: 'College', garmentMode: 'single', verdict: 'Recommended', score: 3.9, ratings: { ...RATINGS } },
      { id: 'legacy-0002', savedAt: '2026-11-19T09:00:00.000Z', occasion: 'Office Work', garmentMode: 'outfit_items', verdict: 'Consider Alternatives', score: null, ratings: { ...RATINGS } },
    ] }
    const raw = JSON.stringify(legacy)
    window.localStorage.setItem(SAVED_SUMMARIES_KEY, raw)
    const setItem = jest.spyOn(Storage.prototype, 'setItem')

    render(<HistoryPage />)

    const cards = screen.getAllByRole('article')
    expect(cards).toHaveLength(2)
    for (const card of cards) expect(sourceOf(card).getAttribute('data-analysis-mode')).toBe('unknown')
    expect(within(cards[1]).getByText('No score')).toBeTruthy()
    expect(setItem).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe(raw)
    jest.restoreAllMocks()
  })

  it('deletes a legacy summary after confirmation and keeps the other one, now stored as version 2', async () => {
    const user = userEvent.setup()
    window.localStorage.setItem(SAVED_SUMMARIES_KEY, JSON.stringify({ version: 1, summaries: [
      { id: 'legacy-0001', savedAt: '2026-11-20T09:00:00.000Z', occasion: 'College', garmentMode: 'single', verdict: 'Recommended', score: 3.9, ratings: { ...RATINGS } },
      { id: 'legacy-0002', savedAt: '2026-11-19T09:00:00.000Z', occasion: 'Office Work', garmentMode: 'single', verdict: 'Recommended', score: 3.9, ratings: { ...RATINGS } },
    ] }))
    render(<HistoryPage />)

    await user.click(screen.getByRole('button', { name: /^Delete the summary for College, saved / }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete summary' }))

    const stored = JSON.parse(window.localStorage.getItem(SAVED_SUMMARIES_KEY) as string)
    expect(stored.version).toBe(2)
    expect(stored.summaries).toEqual([{ id: 'legacy-0002', savedAt: '2026-11-19T09:00:00.000Z', occasion: 'Office Work', garmentMode: 'single', verdict: 'Recommended', score: 3.9, ratings: { ...RATINGS }, analysisMode: 'unknown' }])
  })

  it('turning automatic saving off keeps earlier summaries, their sources and their stored form', async () => {
    const user = userEvent.setup()
    saveSummary(summary('aaaaaaaa-1', 'College', '2026-11-01T09:00:00.000Z', 'mock'))
    window.localStorage.setItem(AUTO_SAVE_KEY, 'true')
    const before = window.localStorage.getItem(SAVED_SUMMARIES_KEY)
    render(<HistoryPage />)

    await user.click(screen.getByRole('switch', { name: 'Save summaries automatically' }))

    expect(window.localStorage.getItem(AUTO_SAVE_KEY)).toBeNull()
    expect(window.localStorage.getItem(SAVED_SUMMARIES_KEY)).toBe(before)
    expect(readSavedSummaries().summaries.map((entry) => entry.analysisMode)).toEqual(['mock'])
  })

  it('says what a summary keeps, including the analysis source and the random ID', () => {
    render(<HistoryPage />)
    const kept = screen.getByRole('heading', { name: 'What a summary keeps' }).nextElementSibling as HTMLElement
    expect(within(kept).getAllByRole('listitem').map((item) => item.textContent?.trim())).toEqual([
      'The verdict and score, as calculated',
      'The occasion and garment mode',
      'The six rating labels',
      'The analysis source: mock example, OpenAI analysis or unknown',
      'When it was saved',
      'A random ID, used only to tell summaries apart on this device',
    ])
  })
})
