/**
 * @jest-environment jsdom
 *
 * Navigation order: Style profile comes before New analysis, because many
 * people set preferences first. It is optional, and the link says so.
 */

import { render, screen, within } from '@testing-library/react'
import Sidebar, { NAV_ITEMS } from '@/components/fashion/Sidebar'

jest.mock('next/navigation', () => ({ usePathname: () => '/dashboard/profile' }))
jest.mock('next/link', () => {
  const React = jest.requireActual('react')
  return {
    __esModule: true,
    default: (props: { href: string; children?: unknown; className?: string; 'aria-current'?: string }) =>
      React.createElement('a', { href: props.href, className: props.className, 'aria-current': props['aria-current'] }, props.children),
  }
})

describe('Sidebar', () => {
  it('lists the pages in the order Dashboard, Style profile, New analysis, History, Settings, on their existing routes', () => {
    expect(NAV_ITEMS.map((item) => [item.label, item.href])).toEqual([
      ['Dashboard', '/dashboard'],
      ['Style profile', '/dashboard/profile'],
      ['New analysis', '/dashboard/analysis'],
      ['History', '/dashboard/history'],
      ['Settings', '/dashboard/settings'],
    ])
  })

  it('renders that order, marks the current page, and keeps the "Optional" note out of the link name', () => {
    render(<Sidebar mobileOpen={false} onMobileOpenChange={() => undefined} />)
    const navigation = screen.getByRole('navigation', { name: 'Primary' })
    const links = within(navigation).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/dashboard', '/dashboard/profile', '/dashboard/analysis', '/dashboard/history', '/dashboard/settings'])
    expect(within(navigation).getByRole('link', { name: 'Style profile' }).getAttribute('aria-current')).toBe('page')
    expect(within(navigation).getByRole('link', { name: 'New analysis' }).getAttribute('aria-current')).toBeNull()
    expect(within(navigation).getByText('Optional').getAttribute('aria-hidden')).toBe('true')
  })
})
