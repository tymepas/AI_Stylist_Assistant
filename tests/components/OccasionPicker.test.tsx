/**
 * @jest-environment jsdom
 *
 * The occasion picker: searchable, grouped, keyboard operable, and only ever
 * reporting one of the 32 canonical labels the API accepts. Search terms help
 * find a label; events Verdict has no profile for are named, never mapped.
 */

import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OccasionPicker from '@/components/fashion/OccasionPicker'
import { OCCASION_GROUPS, OCCASION_OPTIONS } from '@/lib/constants/options'
import { OCCASION_SEARCH_TERMS, QUICK_OCCASIONS, filterOccasionGroups, occasionMatches, unsupportedOccasionFor } from '@/lib/constants/occasionSearch'

// Layout APIs jsdom does not implement, used by cmdk and Radix positioning.
beforeAll(() => {
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? function scrollIntoView() {}
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => undefined
})

function Harness({ onChange, initial = '' }: { onChange?: (value: string) => void; initial?: string }) {
  const [value, setValue] = useState(initial)
  return <OccasionPicker value={value} onChange={(next) => { setValue(next); onChange?.(next) }} />
}

const trigger = () => screen.getByRole('button', { name: /^Choose the occasion/ })

describe('search helpers', () => {
  it('lists search terms only for canonical labels', () => {
    for (const label of Object.keys(OCCASION_SEARCH_TERMS)) expect(OCCASION_OPTIONS).toContain(label)
    for (const label of QUICK_OCCASIONS) expect(OCCASION_OPTIONS).toContain(label)
  })

  it('finds labels by their own words, by prefixes and by everyday terms', () => {
    expect(occasionMatches('Wedding Guest', 'wed gu')).toBe(true)
    expect(occasionMatches('Wedding Guest', 'shaadi')).toBe(true)
    expect(occasionMatches('College', 'campus')).toBe(true)
    expect(occasionMatches('Rainy Day', 'monsoon')).toBe(true)
    expect(occasionMatches('Office Work', 'OFFICE')).toBe(true)
    expect(occasionMatches('Office Work', 'beach')).toBe(false)
    expect(filterOccasionGroups('interview').flatMap((group) => group.options)).toEqual(['Corporate Interview', 'Startup Interview'])
  })

  it('keeps every group and label, in catalogue order, when the search is empty', () => {
    expect(filterOccasionGroups('')).toEqual(OCCASION_GROUPS)
  })

  it('names events that have no occasion profile instead of mapping them to a nearby label', () => {
    expect(unsupportedOccasionFor('sangeet')).toBe('Sangeet')
    expect(unsupportedOccasionFor('mehndi outfit')).toBe('Mehendi')
    expect(unsupportedOccasionFor('Diwali party')).toBe('Diwali')
    expect(unsupportedOccasionFor('eid')).toBe('Eid')
    // Whole words only: a holiday is not Holi.
    expect(unsupportedOccasionFor('holiday')).toBeNull()
    // While typing, a prefix counts only from four letters.
    expect(unsupportedOccasionFor('hol')).toBeNull()
    expect(unsupportedOccasionFor('sang')).toBe('Sangeet')
    expect(unsupportedOccasionFor('wedding')).toBeNull()
    for (const term of ['sangeet', 'haldi', 'mehendi', 'diwali', 'garba']) {
      expect(filterOccasionGroups(term)).toEqual([])
    }
  })
})

describe('OccasionPicker', () => {
  it('opens a grouped list of all 32 occasions', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    expect(trigger().textContent).toBe('Select an occasion')
    // A button that opens a dialog, named by its label and the current choice.
    expect(trigger().getAttribute('aria-haspopup')).toBe('dialog')
    expect(trigger().getAttribute('role')).toBeNull()

    await user.click(trigger())
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    const list = screen.getByRole('listbox')
    expect(within(list).getAllByRole('group')).toHaveLength(OCCASION_GROUPS.length)
    expect(within(list).getAllByRole('option')).toHaveLength(OCCASION_OPTIONS.length)
  })

  it('filters as you type and selects with the keyboard', async () => {
    const user = userEvent.setup()
    const onChange = jest.fn()
    render(<Harness onChange={onChange} />)

    await user.click(trigger())
    const search = screen.getByRole('combobox', { name: 'Search occasions' })
    expect(document.activeElement).toBe(search)
    await user.type(search, 'shaadi')
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Wedding Guest', 'Wedding Reception'])

    await user.keyboard('{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenLastCalledWith('Wedding Reception')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(trigger().textContent).toBe('Wedding Reception')
    expect(screen.getByRole('button', { name: 'Choose the occasion Wedding Reception' })).toBe(trigger())
  })

  it('selects by pointer, and closes on Escape without changing the selection', async () => {
    const user = userEvent.setup()
    const onChange = jest.fn()
    render(<Harness onChange={onChange} />)

    await user.click(trigger())
    await user.click(screen.getByRole('option', { name: 'College' }))
    expect(onChange).toHaveBeenLastCalledWith('College')

    await user.click(trigger())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(trigger().textContent).toBe('College')
  })

  it('says when nothing matches, and explains an event that has no profile yet', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(trigger())

    await user.type(screen.getByRole('combobox', { name: 'Search occasions' }), 'sangeet')
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByText(/No occasion matches/).textContent).toContain('sangeet')
    expect(screen.getByTestId('occasion-unsupported').textContent).toContain('Sangeet does not have its own occasion profile yet')
    expect(screen.getByText('No matching occasions.').closest('[aria-live]')).toBeTruthy()
  })

  it('does not call a word unsupported when it finds a real occasion', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(trigger())
    const search = screen.getByRole('combobox', { name: 'Search occasions' })
    await user.type(search, 'church')
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Wedding Guest'])
    expect(screen.queryByTestId('occasion-unsupported')).toBeNull()
    await user.clear(search)
    await user.type(search, 'holi')
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Vacation'])
    expect(screen.queryByTestId('occasion-unsupported')).toBeNull()
    expect(screen.getByText('1 matching occasion.')).toBeTruthy()
  })

  it('offers common choices as one-tap buttons and a way to clear the selection', async () => {
    const user = userEvent.setup()
    const onChange = jest.fn()
    render(<Harness onChange={onChange} />)

    const quick = screen.getByRole('group', { name: 'Common choices' })
    await user.click(within(quick).getByRole('button', { name: 'Wedding Guest' }))
    expect(onChange).toHaveBeenLastCalledWith('Wedding Guest')
    expect(within(quick).getByRole('button', { name: 'Wedding Guest' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('occasion-selected-group').textContent).toBe('In the Formal group.')

    await user.click(screen.getByRole('button', { name: 'Clear occasion' }))
    expect(onChange).toHaveBeenLastCalledWith('')
    expect(trigger().textContent).toBe('Select an occasion')
    expect(document.activeElement).toBe(trigger())
  })

  it('only ever reports canonical labels', async () => {
    const user = userEvent.setup()
    const onChange = jest.fn()
    render(<Harness onChange={onChange} />)
    for (const term of ['office', 'monsoon', 'interview']) {
      await user.click(trigger())
      await user.type(screen.getByRole('combobox', { name: 'Search occasions' }), term)
      await user.keyboard('{Enter}')
    }
    for (const [value] of onChange.mock.calls) expect(OCCASION_OPTIONS).toContain(value)
    expect(onChange.mock.calls.map(([value]) => value)).toEqual(['Office Work', 'Rainy Day', 'Corporate Interview'])
  })
})
