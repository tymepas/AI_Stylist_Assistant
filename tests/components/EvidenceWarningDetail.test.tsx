/**
 * @jest-environment jsdom
 *
 * Stage 3B-4a: an `excellent_despite_image_limit` flag whose detail holds unexpected words still renders. The valid
 * warning is kept, unknown words (including names every object inherits) are left out, and the verdict, the score and
 * the rating are shown as calculated.
 */
import { cleanup, render, screen, within } from '@testing-library/react'
import DecisionReport from '@/components/fashion/DecisionReport'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { computeVerdict } from '@/lib/services/analysisService'
import type { CompleteAnalysisResult, ConsistencyFlag } from '@/types/schema'
import { allRated } from '../helpers/fixtures'

jest.mock('next/link', () => {
  const React = jest.requireActual('react')
  return { __esModule: true, default: (props: { href: string; children?: unknown; className?: string }) => React.createElement('a', { href: props.href, className: props.className }, props.children) }
})

const TAIL = ', so the details that decide it may not be fully visible. This is a possible evidence limitation, not a correction of the rating.'

function resultWithDetail(detail: string | undefined): CompleteAnalysisResult {
  const base = buildCompleteAnalysisResult(allRated('Excellent') as never)
  const flag = { dimension: 'occasion', code: 'excellent_despite_image_limit', ...(detail === undefined ? {} : { detail }) } as ConsistencyFlag
  return { ...base, consistency: { flags: [flag] } }
}

function occasionNote(): string {
  const heading = screen.getByRole('heading', { name: 'Occasion fit' })
  const card = heading.closest('li')
  if (!card) throw new Error('no rating card for occasion fit')
  return within(card).getByRole('note').textContent ?? ''
}

afterEach(() => cleanup())

describe('an evidence warning with an unexpected detail', () => {
  it.each([
    ['a valid limit', 'blur', ' (blurred)'],
    ['several valid limits', 'blur, cropped', ' (blurred; partly out of frame)'],
    ['an unknown name', 'smudge', ''],
    ['constructor', 'constructor', ''],
    ['toString', 'toString', ''],
    ['__proto__', '__proto__', ''],
    ['an empty detail', '', ''],
    ['no detail', undefined, ''],
    ['valid and invalid names mixed', 'constructor, blur, smudge, __proto__', ' (blurred)'],
  ])('%s: renders, keeps the warning and shows only known limits', (_name, detail, words) => {
    const result = resultWithDetail(detail)
    expect(() => render(<DecisionReport result={result} occasion="Client Meeting" onReset={() => undefined} onCompare={() => undefined} />)).not.toThrow()
    expect(occasionNote()).toBe(`Check this explanation. It is rated Excellent although the garment photo is limited${words}${TAIL} The rating itself is shown as given.`)
    // The verdict and the score are the calculated ones; the warning changed neither.
    const verdict = computeVerdict(result.dimensions)
    expect({ overall_recommendation: result.overall_recommendation, verdict_score: result.verdict_score }).toEqual(verdict)
    expect(screen.getByTestId('verdict-band').textContent).toBe(verdict.overall_recommendation)
  })
})
