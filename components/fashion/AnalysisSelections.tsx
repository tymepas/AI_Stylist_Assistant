'use client'

import { Check, Circle, Lock } from 'lucide-react'
import { GARMENT_MODE_LABELS, type GarmentMode } from '@/lib/constants/garmentModes'
import { cn } from '@/lib/utils'
import type { StyleProfile } from '@/types/schema'

interface AnalysisSelectionsProps {
  photoAdded: boolean
  garmentMode: GarmentMode | null
  garmentCount: number
  garmentReady: boolean
  occasion: string
  preferences: StyleProfile
  styleDnaActive: boolean
  currentStep: number
  onEdit: (step: number) => void
  steps: { photo: number; mode: number; garments: number; occasion: number; preferences: number; review: number }
}

/**
 * A quiet summary beside the form on wide screens: what has been chosen so
 * far, with a way back to each part. It holds no state of its own and sends
 * nothing. It is left out on the review step, which shows the same in full,
 * and below `xl`, where there is no room beside the form.
 */
export default function AnalysisSelections(props: AnalysisSelectionsProps) {
  const { photoAdded, garmentMode, garmentCount, garmentReady, occasion, preferences, styleDnaActive, currentStep, onEdit, steps } = props
  if (currentStep === steps.review) return null

  const preferenceCount = preferences.preferredStyles.length + preferences.favoriteColors.length
  const rows: Array<{ key: string; label: string; detail: string; done: boolean; step: number; reachable: boolean }> = [
    { key: 'photo', label: 'Your photo', detail: photoAdded ? 'Added' : 'Not added yet', done: photoAdded, step: steps.photo, reachable: true },
    {
      key: 'garments',
      label: 'Garment photos',
      detail: garmentMode ? `${GARMENT_MODE_LABELS[garmentMode].title}${garmentCount > 0 ? `, ${garmentCount} added` : ''}` : 'Not chosen yet',
      done: garmentReady,
      step: garmentMode ? steps.garments : steps.mode,
      reachable: photoAdded,
    },
    { key: 'occasion', label: 'Occasion', detail: occasion ? `For ${occasion}` : 'Not chosen yet', done: occasion !== '', step: steps.occasion, reachable: photoAdded && garmentReady },
    {
      key: 'preferences',
      label: 'Preferences',
      detail: preferenceCount > 0 ? `${preferenceCount} selected` : 'Optional',
      done: preferenceCount > 0,
      step: steps.preferences,
      reachable: photoAdded && garmentReady && occasion !== '',
    },
  ]

  return (
    <aside aria-label="Your selections so far" className="hidden xl:block">
      <div className="surface-quiet sticky top-24 p-5">
        <p className="eyebrow">Your selections</p>
        <ol className="mt-4 space-y-1">
          {rows.map((row) => (
            <li key={row.key}>
              <button
                type="button"
                disabled={!row.reachable || row.step === currentStep}
                onClick={() => onEdit(row.step)}
                aria-label={`${row.label}: ${row.detail}. Go to this step`}
                className={cn(
                  'focus-ring flex w-full items-start gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors enabled:hover:bg-accent/60 disabled:cursor-default',
                  row.step === currentStep && 'bg-accent/50'
                )}
              >
                <span className={cn('mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border', row.done ? 'border-primary/50 bg-primary/15 text-primary' : 'border-border text-muted-foreground/60')} aria-hidden="true">
                  {row.done ? <Check className="h-3 w-3" /> : <Circle className="h-1.5 w-1.5 fill-current" />}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-foreground">{row.label}</span>
                  <span className="block break-words text-xs leading-relaxed text-muted-foreground">{row.detail}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p className="mt-4 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
          Style DNA {styleDnaActive ? 'is active for this analysis' : 'is optional and not added'}.
        </p>
        <p className="mt-3 flex gap-2 text-xs leading-relaxed text-muted-foreground">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Photos stay in this browser until you press Analyze.
        </p>
      </div>
    </aside>
  )
}
