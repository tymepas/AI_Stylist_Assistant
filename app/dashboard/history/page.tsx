'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowRight, Check, HardDrive, Trash2, X } from 'lucide-react'
import * as Switch from '@radix-ui/react-switch'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import ConfirmDialog from '@/components/fashion/ConfirmDialog'
import SavedSummaryCard, { formatSavedAt } from '@/components/fashion/SavedSummaryCard'
import {
  MAX_SAVED_SUMMARIES,
  clearSavedSummaries,
  deleteSummary,
  isAutoSaveEnabled,
  readSavedSummaries,
  setAutoSaveEnabled,
  type SavedSummariesRead,
} from '@/lib/services/savedSummaryService'

const KEPT = [
  'The verdict and score, as calculated',
  'The occasion and garment mode',
  'The six rating labels',
  'The analysis source: mock example, OpenAI analysis or unknown',
  'When it was saved',
  'A random ID, used only to tell summaries apart on this device',
]
const NEVER_KEPT = ['Photos of you or the garment', 'Explanations, observations or any other report text', 'Style DNA or your style preferences', 'Anything on a server: there is no account or sync']

/**
 * History: saved summaries, kept only when the user chooses, only in this
 * browser. A summary is a few labels and numbers; the full report and the
 * photos are never stored, so an analysis that was not saved cannot be
 * recovered and the page says so.
 */
export default function HistoryPage() {
  const [read, setRead] = useState<SavedSummariesRead | null>(null)
  const [autoSave, setAutoSave] = useState(false)
  // Focus lands on the page heading after a delete removes the button that opened the dialog.
  const headingRef = useRef<HTMLHeadingElement>(null)

  function refresh() {
    setRead(readSavedSummaries())
    setAutoSave(isAutoSaveEnabled())
  }

  useEffect(refresh, [])

  function handleToggle(next: boolean) {
    if (!setAutoSaveEnabled(next)) {
      toast.error('Your browser did not allow this setting to be saved on this device.')
      return
    }
    setAutoSave(next)
    toast.success(next ? 'Saved summaries are on. New analyses will be summarised on this device.' : 'Saved summaries are off. Existing summaries are kept until you delete them.')
  }

  /**
   * A delete removes the button (and its dialog) that started it, so focus would fall back to the
   * page body. It is moved to the page heading once the dialog has closed and the list has updated.
   */
  function focusHeadingAfterUpdate() {
    window.setTimeout(() => headingRef.current?.focus(), 0)
  }

  function handleDelete(id: string) {
    if (!deleteSummary(id)) {
      toast.error('Your browser did not allow the summary to be deleted.')
      return
    }
    refresh()
    focusHeadingAfterUpdate()
    toast.success('Summary deleted.')
  }

  function handleClearAll() {
    if (!clearSavedSummaries()) {
      toast.error('Your browser did not allow the summaries to be deleted.')
      return
    }
    refresh()
    focusHeadingAfterUpdate()
    toast.success('All saved summaries were deleted from this device.')
  }

  const summaries = read?.summaries ?? []
  const storageBlocked = read?.status === 'storage_unavailable'
  const unreadable = read?.status === 'unreadable'

  return (
    <div className="page-shell space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h2 ref={headingRef} tabIndex={-1} className="font-display text-4xl text-foreground outline-none sm:text-5xl">{summaries.length > 0 ? 'Saved summaries' : 'No saved analyses'}</h2>
          <p className="mt-3 max-w-2xl leading-relaxed text-muted-foreground">
            {summaries.length > 0
              ? `Short summaries of decisions you chose to keep, newest first. They are stored in this browser only, up to ${MAX_SAVED_SUMMARIES}.`
              : 'Full reports are shown once and are not stored. Analyses you ran without saving a summary cannot be recovered. To keep a record from now on, save a summary from a report or turn on saved summaries below.'}
          </p>
        </div>
        <Button asChild size="lg" className="focus-ring">
          <Link href="/dashboard/analysis">Start an analysis <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
        <div className="min-w-0 space-y-6">
          {storageBlocked ? (
            <div role="status" className="surface-quiet flex items-start gap-3 p-5 text-sm leading-relaxed text-foreground/90" data-testid="history-storage-unavailable">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-verdict-caution" aria-hidden="true" />
              <p>This browser does not allow Verdict to store anything on this device, for example in private browsing. Saved summaries are not available here. Analyses still work as usual.</p>
            </div>
          ) : null}

          {unreadable ? (
            <div role="status" className="surface-quiet flex flex-wrap items-start justify-between gap-4 p-5 text-sm leading-relaxed text-foreground/90" data-testid="history-unreadable">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-verdict-caution" aria-hidden="true" />
                <p>Saved summaries on this device could not be read. They may be damaged or from an unsupported version. Nothing new is saved over them. Clearing them lets you start again.</p>
              </div>
              <ConfirmDialog
                trigger={<Button variant="outline" size="sm" className="focus-ring">Clear unreadable data</Button>}
                title="Clear unreadable data?"
                description="This removes the saved summary data on this device that could not be read. It cannot be undone."
                confirmLabel="Clear data"
                onConfirm={handleClearAll}
              />
            </div>
          ) : null}

          {read && read.skipped > 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="history-skipped">{read.skipped === 1 ? 'One stored summary could not be read and is not shown.' : `${read.skipped} stored summaries could not be read and are not shown.`}</p>
          ) : null}

          {summaries.length > 0 ? (
            <section aria-labelledby="saved-list-heading">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 id="saved-list-heading" className="text-sm font-medium text-foreground">{summaries.length === 1 ? '1 saved summary' : `${summaries.length} saved summaries`}</h3>
                <ConfirmDialog
                  trigger={<Button variant="ghost" size="sm" className="focus-ring"><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete all</Button>}
                  title="Delete all saved summaries?"
                  description={`This removes ${summaries.length === 1 ? 'the saved summary' : `all ${summaries.length} saved summaries`} from this browser. It cannot be undone.`}
                  confirmLabel="Delete all"
                  onConfirm={handleClearAll}
                />
              </div>
              <ul className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                {summaries.map((summary) => (
                  <li key={summary.id} className="min-w-0">
                    <SavedSummaryCard
                      summary={summary}
                      actions={
                        <ConfirmDialog
                          trigger={<Button variant="ghost" size="sm" className="focus-ring" aria-label={`Delete the summary for ${summary.occasion}, saved ${formatSavedAt(summary.savedAt)}`}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete</Button>}
                          title="Delete this summary?"
                          description={`The ${summary.verdict} summary for ${summary.occasion} will be removed from this browser. It cannot be undone.`}
                          confirmLabel="Delete summary"
                          onConfirm={() => handleDelete(summary.id)}
                        />
                      }
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : read && !storageBlocked ? (
            <div className="surface-quiet flex flex-col items-start gap-3 p-6 sm:p-8" data-testid="history-empty">
              <HardDrive className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <p className="font-display text-2xl text-foreground">Nothing is stored yet</p>
              <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">When you save a summary, it appears here. Each one shows the verdict, the score, the occasion, the six ratings and where the analysis came from.</p>
            </div>
          ) : null}
        </div>

        <aside className="space-y-6" aria-label="Saved summary settings">
          <section aria-labelledby="auto-save-heading" className="surface p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="auto-save-heading" className="font-medium text-foreground">Save summaries automatically</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground" id="auto-save-description">
                  Off by default. When on, each new analysis is summarised on this device as soon as its report opens. You can still remove any summary.
                </p>
              </div>
              <Switch.Root
                checked={autoSave}
                onCheckedChange={handleToggle}
                disabled={storageBlocked || read === null}
                aria-labelledby="auto-save-heading"
                aria-describedby="auto-save-description"
                className="focus-ring relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:bg-input"
              >
                <Switch.Thumb className="block h-5 w-5 rounded-full bg-foreground shadow transition-transform data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0.5" />
              </Switch.Root>
            </div>
            <p className="mt-4 text-xs text-muted-foreground" aria-live="polite">{autoSave ? 'Automatic saving is on for this browser.' : 'Automatic saving is off.'}</p>
          </section>

          <section aria-labelledby="kept-heading" className="surface-quiet p-6">
            <h3 id="kept-heading" className="eyebrow">What a summary keeps</h3>
            <ul className="mt-3 space-y-2">
              {KEPT.map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground/90">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-verdict-high" aria-hidden="true" /> {item}
                </li>
              ))}
            </ul>
            <h3 className="eyebrow mt-6">Never kept</h3>
            <ul className="mt-3 space-y-2">
              {NEVER_KEPT.map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground">
                  <X className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {item}
                </li>
              ))}
            </ul>
            <p className="mt-5 text-xs leading-relaxed text-muted-foreground">Summaries stay in this browser on this device. Clearing the browser&apos;s site data also removes them.</p>
          </section>
        </aside>
      </div>
    </div>
  )
}
