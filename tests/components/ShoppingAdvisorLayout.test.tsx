/**
 * @jest-environment jsdom
 *
 * The Shopping Advisor layout by number of suggestions: one suggestion is a
 * single wide card, several form a responsive grid. Advice carries no score.
 */

import { render, screen, within } from '@testing-library/react'
import DecisionReport from '@/components/fashion/DecisionReport'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import type { CompleteAnalysisResult, ShoppingRecommendation } from '@/types/schema'
import { allRated, VALID_RECOMMENDATION } from '../helpers/fixtures'

jest.mock('next/link', () => {
  const React = jest.requireActual('react')
  return { __esModule: true, default: (props: { href: string; children?: unknown; className?: string }) => React.createElement('a', { href: props.href, className: props.className }, props.children) }
})

function renderReport(result: CompleteAnalysisResult) {
  return render(<DecisionReport result={result} occasion="Corporate Interview" onReset={() => undefined} onCompare={() => undefined} />)
}

describe('Shopping Advisor layout', () => {
  const recommendation = (title: string): ShoppingRecommendation => ({ ...(VALID_RECOMMENDATION as ShoppingRecommendation), title })

  it('lays out one suggestion as a single wide card', () => {
    renderReport(buildCompleteAnalysisResult(allRated('Good'), { availability: 'available', recommendations: [recommendation('Navy blazer')] }))
    const advisor = screen.getByRole('region', { name: 'Shopping Advisor' })
    const grid = advisor.querySelector('[data-count]') as HTMLElement
    expect(grid.getAttribute('data-count')).toBe('1')
    expect(grid.className).not.toMatch(/grid-cols-2|grid-cols-3/)
    expect(within(advisor).getByRole('article').className).toMatch(/md:grid-cols-/)
    expect(within(advisor).getAllByRole('link')).toHaveLength(3)
  })

  it('lays out several suggestions in a responsive grid of equal cards', () => {
    renderReport(buildCompleteAnalysisResult(allRated('Good'), { availability: 'available', recommendations: [recommendation('One'), recommendation('Two'), recommendation('Three')] }))
    const advisor = screen.getByRole('region', { name: 'Shopping Advisor' })
    const grid = advisor.querySelector('[data-count]') as HTMLElement
    expect(grid.getAttribute('data-count')).toBe('3')
    expect(grid.className).toMatch(/xl:grid-cols-3/)
    expect(within(advisor).getAllByRole('article')).toHaveLength(3)
    // Advice carries no score of its own.
    expect(advisor.textContent).not.toMatch(/\d\.\d of 5/)
  })
})
