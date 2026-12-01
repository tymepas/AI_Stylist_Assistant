'use client'

import { useMemo, useRef, useState } from 'react'
import { Check, ChevronsUpDown, Info, Search, X } from 'lucide-react'
import * as Popover from '@radix-ui/react-popover'
import { Command } from 'cmdk'
import { OCCASION_GROUPS, OCCASION_OPTIONS } from '@/lib/constants/options'
import { QUICK_OCCASIONS, filterOccasionGroups, groupOfOccasion, isCanonicalOccasion, unsupportedOccasionFor } from '@/lib/constants/occasionSearch'
import { cn } from '@/lib/utils'

interface OccasionPickerProps {
  /** The selected canonical label, or '' for none. */
  value: string
  /** Called only with one of the canonical labels, or '' when the selection is cleared. */
  onChange: (value: string) => void
}

/**
 * Searchable, grouped occasion picker.
 *
 * Built from the existing Radix Popover (focus management, Escape to close,
 * outside click, collision-aware placement) and cmdk (combobox input, arrow
 * keys, Enter to select, listbox semantics). The list is bounded by the space
 * the popover has, so it never grows past the screen.
 *
 * The value it reports is always one of the 32 canonical labels the API
 * accepts. Search terms only help find a label (lib/constants/occasionSearch.ts);
 * an event Verdict has no profile for is named as unsupported, never mapped.
 */
export default function OccasionPicker({ value, onChange }: OccasionPickerProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const groups = useMemo(() => filterOccasionGroups(search), [search])
  const matchCount = groups.reduce((count, group) => count + group.options.length, 0)
  // Named only when nothing canonical matches, so a word that does find an occasion never reads as unsupported.
  const unsupported = matchCount === 0 ? unsupportedOccasionFor(search) : null
  const selectedGroup = value ? groupOfOccasion(value) : null

  function choose(next: string) {
    if (!isCanonicalOccasion(next)) return
    onChange(next)
    setOpen(false)
    setSearch('')
  }

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (!next) setSearch('')
  }

  return (
    <div className="space-y-4" data-testid="occasion-picker">
      <div>
        <label htmlFor="occasion-select" id="occasion-label" className="text-sm font-medium text-foreground">Choose the occasion</label>
        <p className="mt-1 text-sm text-muted-foreground" id="occasion-hint">
          {OCCASION_OPTIONS.length} occasions in {OCCASION_GROUPS.length} groups. Search by name or in everyday words, such as &ldquo;shaadi&rdquo;, &ldquo;office&rdquo; or &ldquo;college&rdquo;.
        </p>
      </div>

      <Popover.Root open={open} onOpenChange={handleOpenChange}>
        <div className="flex items-stretch gap-2">
          <Popover.Trigger asChild>
            {/* A button that opens a dialog (Radix sets aria-haspopup="dialog" and aria-expanded); the searchable list inside is the combobox. Its name includes the current choice. */}
            <button
              ref={triggerRef}
              id="occasion-select"
              type="button"
              aria-labelledby="occasion-label occasion-value"
              aria-describedby="occasion-hint"
              className={cn(
                'focus-ring flex h-12 min-w-0 flex-1 items-center justify-between gap-3 rounded-xl border border-input bg-background/40 px-4 text-left text-[0.9375rem] transition-colors hover:border-primary/50',
                open && 'border-primary/60'
              )}
            >
              <span id="occasion-value" className={cn('truncate', value ? 'text-foreground' : 'text-muted-foreground')}>{value || 'Select an occasion'}</span>
              <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          </Popover.Trigger>
          {value ? (
            <button
              type="button"
              onClick={() => {
                onChange('')
                // This button disappears once nothing is chosen; keep focus on the field instead of losing it.
                triggerRef.current?.focus()
              }}
              aria-label="Clear occasion"
              className="focus-ring flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-input text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="animate-fade-in z-50 flex w-[var(--radix-popover-trigger-width)] min-w-[min(20rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lift outline-none"
          style={{ maxHeight: 'min(28rem, var(--radix-popover-content-available-height))' }}
        >
          <Command shouldFilter={false} label="Search occasions" className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-border px-3">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <Command.Input
                value={search}
                onValueChange={setSearch}
                placeholder="Search occasions"
                aria-label="Search occasions"
                className="h-12 w-full bg-transparent text-[0.9375rem] text-foreground outline-none placeholder:text-muted-foreground"
              />
            </div>
            {/* Always rendered, so screen readers announce changes as the user types. */}
            <div aria-live="polite" aria-atomic="true">
              <p className="sr-only">{search.trim() ? (matchCount === 0 ? 'No matching occasions.' : `${matchCount} matching ${matchCount === 1 ? 'occasion' : 'occasions'}.`) : ''}</p>
              {unsupported ? (
                <p data-testid="occasion-unsupported" className="flex gap-2 border-b border-border bg-verdict-caution/[0.06] px-3 py-2.5 text-xs leading-relaxed text-foreground/90">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-verdict-caution" aria-hidden="true" />
                  <span>{unsupported} does not have its own occasion profile yet, so Verdict cannot judge an outfit for it as such. A nearby occasion is judged by that occasion&apos;s expectations instead.</span>
                </p>
              ) : null}
            </div>
            <Command.List className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
              <Command.Empty className="px-4 py-6 text-center text-sm text-muted-foreground">
                No occasion matches &ldquo;{search.trim()}&rdquo;. Try a shorter word, or browse the groups.
              </Command.Empty>
              {groups.map((group) => (
                <Command.Group
                  key={group.label}
                  heading={group.label}
                  className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-3"
                >
                  {group.options.map((option) => (
                    <Command.Item
                      key={option}
                      value={option}
                      onSelect={() => choose(option)}
                      data-checked={option === value ? 'true' : undefined}
                      className="flex min-h-11 cursor-pointer select-none items-center gap-2 rounded-lg px-3 text-[0.9375rem] text-foreground outline-none data-[checked=true]:text-primary data-[selected=true]:bg-accent"
                    >
                      <span className="flex-1">{option}</span>
                      {option === value ? <Check className="h-4 w-4 text-primary" aria-hidden="true" /> : null}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {value && selectedGroup ? (
        <p className="text-xs text-muted-foreground" data-testid="occasion-selected-group">In the {selectedGroup} group.</p>
      ) : null}

      <div>
        <p className="eyebrow" id="quick-occasions-label">Common choices</p>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby="quick-occasions-label">
          {QUICK_OCCASIONS.map((option) => {
            const active = option === value
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                onClick={() => choose(option)}
                className={cn(
                  'focus-ring min-h-10 rounded-full border px-4 py-2 text-sm transition-colors',
                  active ? 'border-primary/60 bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground'
                )}
              >
                {option}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
