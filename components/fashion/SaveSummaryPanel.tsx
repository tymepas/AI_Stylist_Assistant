'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { BookmarkCheck, BookmarkPlus, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { GarmentMode } from '@/lib/constants/garmentModes'
import type { AnalysisMode } from '@/lib/services/analysisProvenance'
import { buildSavedSummary, deleteSummary, hasSavedSummary, isAutoSaveEnabled, saveSummary } from '@/lib/services/savedSummaryService'
import type { CompleteAnalysisResult } from '@/types/schema'
import type { SaveOutcome } from '@/lib/services/savedSummaryService'

/** What the panel shows after an attempt to save. `invalid` cannot normally happen: the summary is built from validated fields. */
function stateAfter(outcome: SaveOutcome, success: PanelState): PanelState {
  if (outcome === 'saved' || outcome === 'duplicate') return success
  if (outcome === 'unreadable') return 'unreadable'
  if (outcome === 'invalid') return 'not_saveable'
  return 'failed'
}

interface SaveSummaryPanelProps {
  result: CompleteAnalysisResult
  analysisId: string
  occasion: string
  garmentMode: GarmentMode | null
  /** The validated execution mode of this report (A1), stored with its summary. Left out, it is stored as unknown. */
  analysisMode?: AnalysisMode
}

type PanelState = 'loading' | 'offer' | 'saved' | 'auto_saved' | 'removed' | 'failed' | 'unreadable' | 'not_saveable'

/**
 * Keeping a short summary of this decision on this device.
 *
 * With automatic saving off (the default) nothing is stored unless the user
 * presses "Save summary". With it on, the summary is saved once when the
 * report opens, and the panel says so and offers to remove it. Either way the
 * panel states exactly what is kept: no photos, no descriptions, no text.
 */
export default function SaveSummaryPanel({ result, analysisId, occasion, garmentMode, analysisMode = 'unknown' }: SaveSummaryPanelProps) {
  const [state, setState] = useState<PanelState>('loading')
  const attempted = useRef(false)

  useEffect(() => {
    if (attempted.current) return
    attempted.current = true
    // Automatic and manual saving build the same summary, with the same source.
    const summary = buildSavedSummary(result, { id: analysisId, occasion, garmentMode, analysisMode })
    if (!summary) {
      setState('not_saveable')
      return
    }
    if (hasSavedSummary(analysisId)) {
      setState('saved')
      return
    }
    if (!isAutoSaveEnabled()) {
      setState('offer')
      return
    }
    setState(stateAfter(saveSummary(summary), 'auto_saved'))
  }, [result, analysisId, occasion, garmentMode, analysisMode])

  function handleSave() {
    const summary = buildSavedSummary(result, { id: analysisId, occasion, garmentMode, analysisMode })
    if (!summary) {
      setState('not_saveable')
      return
    }
    setState(stateAfter(saveSummary(summary), 'saved'))
  }

  function handleRemove() {
    setState(deleteSummary(analysisId) ? 'removed' : 'failed')
  }

  if (state === 'loading' || state === 'not_saveable') return null

  const saved = state === 'saved' || state === 'auto_saved'

  return (
    <section aria-labelledby="save-summary-heading" data-testid="save-summary" className="surface-quiet flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-primary">
          {saved ? <BookmarkCheck className="h-4 w-4" aria-hidden="true" /> : <BookmarkPlus className="h-4 w-4" aria-hidden="true" />}
        </span>
        <div className="min-w-0">
          <h3 id="save-summary-heading" className="text-base font-medium text-foreground">
            {saved ? 'Summary saved on this device' : state === 'failed' || state === 'unreadable' ? 'The summary could not be saved' : state === 'removed' ? 'Summary removed' : 'Keep a summary of this decision?'}
          </h3>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground" role={state === 'failed' || state === 'unreadable' ? 'alert' : undefined}>
            {state === 'failed'
              ? 'Your browser did not allow it to be stored. Nothing was saved.'
              : state === 'unreadable'
                ? 'Summaries already stored on this device could not be read, so nothing was changed. You can clear them in History.'
              : state === 'auto_saved'
                ? 'Saved automatically because you turned on saved summaries. It keeps the verdict, score, occasion, garment mode, the six rating labels, the analysis source (mock example, OpenAI analysis or unknown), when it was saved and a random ID, in this browser only. No photos or descriptions.'
                : state === 'removed'
                  ? 'It is no longer stored on this device.'
                  : 'A summary keeps the verdict, score, occasion, garment mode, the six rating labels, the analysis source (mock example, OpenAI analysis or unknown), when it was saved and a random ID, in this browser only. Photos, descriptions and the full report are never kept.'}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {state === 'offer' || state === 'removed' ? (
          <Button variant="outline" className="focus-ring" onClick={handleSave}>
            <BookmarkPlus className="h-4 w-4" aria-hidden="true" /> Save summary
          </Button>
        ) : null}
        {saved ? (
          <>
            <Button asChild variant="outline" className="focus-ring">
              <Link href="/dashboard/history">View saved summaries</Link>
            </Button>
            <Button variant="ghost" className="focus-ring" onClick={handleRemove}>Remove summary</Button>
          </>
        ) : null}
        {state === 'unreadable' ? (
          <Button asChild variant="outline" className="focus-ring">
            <Link href="/dashboard/history">Open History</Link>
          </Button>
        ) : null}
        {state === 'offer' ? (
          <Link href="/dashboard/history" className="focus-ring inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
            <Info className="h-3.5 w-3.5" aria-hidden="true" /> About saved summaries
          </Link>
        ) : null}
      </div>
    </section>
  )
}
