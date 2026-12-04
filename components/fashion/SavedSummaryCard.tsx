'use client'

import type { ReactNode } from 'react'
import { CircleHelp, Cpu, FlaskConical, type LucideIcon } from 'lucide-react'
import { GARMENT_MODE_LABELS } from '@/lib/constants/garmentModes'
import { BAND_TONE, RATING_STEPS, RATING_TONE } from '@/lib/constants/verdictTones'
import type { AnalysisMode } from '@/lib/services/analysisProvenance'
import { DIMENSION_DISPLAY } from '@/lib/services/evidenceSummary'
import type { SavedSummary } from '@/lib/services/savedSummaryService'
import { cn } from '@/lib/utils'

export function formatSavedAt(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Unknown date'
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date)
}

/**
 * Where a summary's analysis came from, in words. Mock uses the decorative mauve of the report's
 * mock notice so an example never looks like an ordinary summary; the other two are neutral. None
 * uses a verdict or rating colour, and none says anything about how accurate the analysis was.
 */
const SOURCE: Record<AnalysisMode, { label: string; detail: string | null; icon: LucideIcon; tone: string }> = {
  mock: { label: 'Mock example', detail: 'No photo was analysed.', icon: FlaskConical, tone: 'border-mauve/60 bg-mauve/[0.14] text-foreground' },
  openai: { label: 'OpenAI analysis', detail: null, icon: Cpu, tone: 'border-border bg-secondary text-foreground/90' },
  unknown: { label: 'Analysis source unknown', detail: 'The original execution mode is unavailable.', icon: CircleHelp, tone: 'border-border text-muted-foreground' },
}

/**
 * One saved summary. It shows only what a summary holds: the verdict and
 * score as calculated, the occasion, the garment mode, when it was saved, the
 * six rating labels and where the analysis came from. There is no report
 * behind it to open.
 */
export default function SavedSummaryCard({ summary, actions, compact = false }: { summary: SavedSummary; actions?: ReactNode; compact?: boolean }) {
  const tone = BAND_TONE[summary.verdict]
  const source = SOURCE[summary.analysisMode] ?? SOURCE.unknown
  const SourceIcon = source.icon
  return (
    <article className={cn('surface-quiet flex min-w-0 flex-col', compact ? 'p-4' : 'p-5 sm:p-6')} aria-label={`Saved summary: ${summary.verdict} for ${summary.occasion}, saved ${formatSavedAt(summary.savedAt)}, ${source.label}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">{summary.occasion}</p>
          <p className={cn('mt-1.5 font-display', compact ? 'text-2xl' : 'text-3xl', tone.text)}>{summary.verdict}</p>
        </div>
        <p className="shrink-0 text-right text-sm text-muted-foreground">
          {summary.score === null ? 'No score' : (
            <>
              <span className={cn('font-display text-2xl', tone.text)}>{summary.score.toFixed(1)}</span> of 5
            </>
          )}
        </p>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {GARMENT_MODE_LABELS[summary.garmentMode].title} · saved <time dateTime={summary.savedAt}>{formatSavedAt(summary.savedAt)}</time>
      </p>
      <p className="mt-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs" data-testid="summary-source" data-analysis-mode={summary.analysisMode}>
        <span className={cn('inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium', source.tone)}>
          <SourceIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {source.label}
        </span>
        {source.detail ? <span className="min-w-0 text-muted-foreground">{source.detail}</span> : null}
      </p>
      {!compact ? (
        <ul className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2 border-t border-border pt-4 sm:grid-cols-2" aria-label="The six ratings">
          {DIMENSION_DISPLAY.map((entry) => {
            const rating = summary.ratings[entry.key]
            const ratingTone = RATING_TONE[rating]
            return (
              // flex-wrap: in a narrow card (two cards per row at 1024 px) the rating moves under its label instead of overflowing the card.
              <li key={entry.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                <span className="min-w-0 text-muted-foreground">{entry.label}</span>
                <span className="ml-auto flex items-center gap-2">
                  <span className="flex gap-0.5" aria-hidden="true">
                    {[1, 2, 3, 4].map((step) => (
                      <span key={step} className={cn('h-1.5 w-3 rounded-full', step <= RATING_STEPS[rating] ? ratingTone.fill : 'bg-secondary')} />
                    ))}
                  </span>
                  <span className={cn('font-medium', ratingTone.text)}>{rating}</span>
                </span>
              </li>
            )
          })}
        </ul>
      ) : null}
      {actions ? <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">{actions}</div> : null}
    </article>
  )
}
