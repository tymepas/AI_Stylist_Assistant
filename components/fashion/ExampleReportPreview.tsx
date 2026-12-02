'use client'

import { motion } from 'framer-motion'
import { REPORT_EXAMPLE, REPORT_VERDICT } from '@/lib/constants/homeExamples'
import { BAND_TONE, RATING_STEPS, RATING_TONE } from '@/lib/constants/verdictTones'
import { DIMENSION_DISPLAY, MAX_SCORE } from '@/lib/services/evidenceSummary'
import { cn } from '@/lib/utils'

/**
 * A compact example of a decision report for the homepage. The ratings are
 * example data; the verdict and score are calculated from them by the
 * application's own formula (lib/constants/homeExamples.ts).
 */
export default function ExampleReportPreview() {
  const tone = BAND_TONE[REPORT_VERDICT.overall_recommendation]
  return (
    <motion.figure
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      className="surface-feature mx-auto w-full max-w-lg p-6 sm:p-8"
      aria-label={`Example decision report: ${REPORT_VERDICT.overall_recommendation}, ${REPORT_VERDICT.verdict_score.toFixed(1)} out of ${MAX_SCORE}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <span className="example-tag">Example report</span>
          <p className="eyebrow mt-3">For {REPORT_EXAMPLE.occasion}</p>
          <p className={cn('mt-2 font-display text-4xl leading-tight', tone.text)}>{REPORT_VERDICT.overall_recommendation}</p>
        </div>
        <p className="shrink-0 text-right text-sm text-muted-foreground">
          <span className={cn('font-display text-5xl leading-none', tone.text)}>{REPORT_VERDICT.verdict_score.toFixed(1)}</span>
          <span className="block text-xs">of {MAX_SCORE}, calculated</span>
        </p>
      </div>

      <ul className="mt-6 space-y-2">
        {DIMENSION_DISPLAY.map((entry) => {
          const dimension = REPORT_EXAMPLE.dimensions[entry.key]
          const ratingTone = RATING_TONE[dimension.rating]
          return (
            <li key={entry.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border bg-background/40 px-3.5 py-2.5">
              <span className="min-w-0 text-sm text-foreground">
                {entry.label}
                <span className="ml-2 text-xs text-muted-foreground">{entry.weightPercent === null ? 'context only' : `${entry.weightPercent}%`}</span>
              </span>
              <span className="flex items-center gap-2.5">
                <span className="hidden gap-0.5 sm:flex" aria-hidden="true">
                  {[1, 2, 3, 4].map((segment) => <span key={segment} className={cn('h-1.5 w-3 rounded-full', segment <= RATING_STEPS[dimension.rating] ? ratingTone.fill : 'bg-secondary')} />)}
                </span>
                <span className={cn('w-20 text-right text-xs font-medium', ratingTone.text)}>{dimension.rating}</span>
              </span>
            </li>
          )
        })}
      </ul>
      <figcaption className="mt-5 text-xs leading-relaxed text-muted-foreground">Example data. The verdict and score above are calculated from these ratings by the same fixed formula a real report uses.</figcaption>
    </motion.figure>
  )
}
