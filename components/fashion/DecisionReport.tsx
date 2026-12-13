'use client'

import { forwardRef } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, CircleDashed, CircleHelp, FlaskConical, Info, RefreshCw, RotateCcw, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfidenceMeter, RatingMeter, ScoreScale } from '@/components/fashion/RatingBadge'
import ShoppingAdvisor from '@/components/fashion/ShoppingAdvisor'
import VisualObservations from '@/components/fashion/VisualObservations'
import OccasionContext from '@/components/fashion/OccasionContext'
import LimitationsSummary, { limitationSentences } from '@/components/fashion/LimitationsSummary'
import PhotoEvidence from '@/components/fashion/PhotoEvidence'
import ReportSectionBoundary from '@/components/fashion/ReportSectionBoundary'
import SaveSummaryPanel from '@/components/fashion/SaveSummaryPanel'
import { SOURCE_LABELS, SUPPORT_LABELS, describeCites, describeLimitCites, limitDetailWords } from '@/lib/services/visualEvidenceDisplay'
import { labelOf } from '@/lib/services/evidenceSummary'
import type { GarmentMode } from '@/lib/constants/garmentModes'
import { GARMENT_MODE_LABELS } from '@/lib/constants/garmentModes'
import { BAND_TONE, RATING_TONE } from '@/lib/constants/verdictTones'
import { DIMENSION_DISPLAY, describeEvidence, describeVerdictCap, summarizeEvidence } from '@/lib/services/evidenceSummary'
import { verdictCap } from '@/lib/services/analysisService'
import { cn } from '@/lib/utils'
import type { AnalysisMode } from '@/lib/services/analysisProvenance'
import type { CompleteAnalysisResult, ComponentContribution, ConsistencyFlag, DimensionEvidence, DimensionResult, Observations, OutfitComponent } from '@/types/schema'

interface DecisionReportProps {
  result: CompleteAnalysisResult
  /**
   * Where the server says this result came from, read from the response that carried it.
   * Only `mock` changes the report: it adds a fixed notice above the verdict. `openai` and
   * `unknown` (or leaving it out) show the report as before; neither is presented as proof
   * that a photo was analysed. A saved summary of this report stores the same value.
   */
  analysisMode?: AnalysisMode
  onReset: () => void
  onCompare: () => void
  occasion: string
  /** A local id for this result. When given, the report offers to keep a short summary of it on this device. */
  analysisId?: string
  /** The garment mode the user chose, for the saved summary of results that do not state it. */
  garmentMode?: GarmentMode | null
}

const DELAYS = ['', 'delay-1', 'delay-2', 'delay-3', 'delay-4', 'delay-5']

const GARMENT_TYPE_LABELS: Record<OutfitComponent['garment_type'], string> = {
  top: 'Top',
  bottom: 'Bottom',
  outerwear: 'Outerwear',
  dress: 'Dress',
  footwear: 'Footwear',
  accessory: 'Accessory',
  suiting: 'Suiting',
  traditional_wear: 'Traditional wear',
}

function humanize(value: string): string {
  return value.replace(/_/g, ' ')
}

/**
 * What one outfit item does to the outfit-level ratings, in plain words. The
 * ratings themselves stay those of the whole outfit; this only explains them.
 */
function ItemContribution({ contribution, observations }: { contribution: ComponentContribution; observations?: Observations }) {
  const rows: Array<[string, Array<keyof CompleteAnalysisResult['dimensions']>]> = [
    ['Helps', contribution.supports],
    ['Works against', contribution.tension],
    ['Too little to judge', contribution.unclear],
  ]
  const basis = describeCites({ sources: [], cites: contribution.cites, support: 'sufficient' }, observations, undefined)
  return (
    <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-border pt-3 text-xs" data-testid="item-contribution">
      {rows.filter(([, keys]) => keys.length > 0).map(([label, keys]) => (
        <div key={label} className="contents">
          <dt className={cn('text-muted-foreground', label === 'Works against' ? 'text-verdict-caution' : '')}>{label}</dt>
          <dd className="text-foreground">{keys.length === 6 ? 'all six ratings' : keys.map((key) => labelOf(key).toLowerCase()).join(', ')}</dd>
        </div>
      ))}
      {basis.length > 0 ? (
        <div className="contents">
          <dt className="text-muted-foreground">Seen</dt>
          <dd className="break-words text-foreground">{basis.join('; ')}</dd>
        </div>
      ) : null}
    </dl>
  )
}

/** The image limits named by a flag's detail, in their display words. Only known limits are shown; anything else is left out. */
function limitWords(detail: string | undefined): string {
  const words = limitDetailWords(detail)
  return words.length > 0 ? ` (${words.join('; ')})` : ''
}

/** One plain sentence for a consistency flag. The detail comes from fixed vocabularies, never from model text. */
function flagSentence(flag: ConsistencyFlag): string {
  if (flag.code === 'colour_not_observed') return `It mentions ${flag.detail}, which was not among the colours observed in your photos.`
  if (flag.code === 'occasion_not_selected') return `It refers to ${flag.detail}, not the occasion you chose.`
  if (flag.code === 'excellent_despite_image_limit') return `It is rated Excellent although the garment photo is limited${limitWords(flag.detail)}, so the details that decide it may not be fully visible. This is a possible evidence limitation, not a correction of the rating.`
  if (flag.code === 'person_photo_cited') return 'It cites your personal photo where evidence from the garment photo is expected.'
  return 'It is rated with high confidence, although its evidence is only partial.'
}

const SUPPORT_ICONS = { sufficient: CheckCircle2, partial: CircleDashed, insufficient: CircleHelp } as const
const SUPPORT_TONES = { sufficient: 'text-verdict-high', partial: 'text-verdict-caution', insufficient: 'text-muted-foreground' } as const

/**
 * "Why this rating": what one rating rests on, behind a native disclosure so it
 * is keyboard accessible and adds no clutter until asked for. It separates
 * observed facts from the explanation above, which is Verdict's interpretation
 * of them. `null` means the evidence for this dimension did not pass
 * validation; that is said plainly instead of being left out silently.
 */
function RatingEvidencePanel({ label, evidence, observations, mode }: { label: string; evidence: DimensionEvidence | null; observations?: Observations; mode?: GarmentMode }) {
  if (evidence === null) {
    return <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground" data-testid="dimension-evidence-unavailable">The evidence behind this rating is not available.</p>
  }
  const cites = describeCites(evidence, observations, mode)
  const limits = describeLimitCites(evidence.cites, observations, mode)
  const Icon = SUPPORT_ICONS[evidence.support]
  return (
    <details className="group mt-4 border-t border-border pt-3" data-testid="dimension-evidence">
      <summary className="focus-ring inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded text-xs font-medium uppercase tracking-[0.14em] text-primary [&::-webkit-details-marker]:hidden">
        Why this rating<span className="sr-only"> for {label}</span>
        <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-2 min-w-0 space-y-2.5 border-l-2 border-primary/30 pl-4 text-sm leading-relaxed">
        <p className={cn('inline-flex items-center gap-1.5 font-medium', SUPPORT_TONES[evidence.support])}>
          <Icon className="h-4 w-4" aria-hidden="true" /> {SUPPORT_LABELS[evidence.support]}
        </p>
        {cites.length > 0 ? (
          <div>
            <p className="text-xs text-muted-foreground">Observed</p>
            <ul className="mt-1 space-y-0.5">
              {cites.map((cite, index) => <li key={index} className="break-words text-foreground">{cite}</li>)}
            </ul>
          </div>
        ) : null}
        <p className="text-muted-foreground">Based on: <span className="text-foreground">{evidence.sources.map((source) => SOURCE_LABELS[source]).join(', ')}</span></p>
        {limits.length > 0 ? <p className="text-muted-foreground">Limited by: <span className="text-foreground">{limits.join('; ')}</span></p> : null}
        {evidence.missing ? <p className="break-words text-muted-foreground">Missing or unclear: <span className="text-foreground">{evidence.missing}</span></p> : null}
        <p className="text-xs text-muted-foreground">These are the facts the rating rests on. The explanation above is Verdict&apos;s reading of them.</p>
      </div>
    </details>
  )
}

/**
 * One rating card. Its parts always come in the same order: the dimension and
 * its weight (or display-only status); then two separate signals, the rating
 * and the confidence the model reported for it; then the explanation, any
 * conflict or consistency note, and the evidence behind it. Rating and
 * confidence are kept in their own labelled panels: a high-confidence "Poor"
 * is still a poor rating, and confidence is what the model reported, not a
 * measured probability. The panels sit side by side only when the card is wide
 * enough (a container query in globals.css), so nothing collides.
 */
function DimensionRow({ label, weightPercent, dim, delayClass, conflict, evidence, observations, mode, flags = [] }: { label: string; weightPercent: number | null; dim: DimensionResult; delayClass: string; conflict: boolean; evidence?: DimensionEvidence | null; observations?: Observations; mode?: GarmentMode; flags?: ConsistencyFlag[] }) {
  const tone = RATING_TONE[dim.rating]
  return (
    <li className={cn('rating-card animate-rise surface flex min-w-0 flex-col p-5 sm:p-6', delayClass)}>
      <div className="flex min-w-0 flex-col gap-2">
        <h4 className="break-words font-display text-2xl leading-tight text-foreground">{label}</h4>
        <p className={cn('w-fit rounded-full border px-2.5 py-0.5 text-xs', weightPercent === null ? 'border-dashed border-border text-muted-foreground' : 'border-primary/35 bg-primary/[0.07] text-gold-soft')}>{weightPercent === null ? 'Shown for context, not part of the verdict' : `${weightPercent}% of the verdict`}</p>
      </div>

      <div className="rating-signals mt-4">
        <div className="min-w-0 rounded-xl border border-border bg-background/40 px-3.5 py-3">
          <p className="text-[0.6875rem] font-medium uppercase tracking-[0.14em] text-muted-foreground">Rating</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className={cn('text-base font-semibold', tone.text)}>{dim.rating}</span>
            <RatingMeter rating={dim.rating} delayClass={delayClass} />
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-border bg-background/40 px-3.5 py-3">
          <p className="text-[0.6875rem] font-medium uppercase tracking-[0.14em] text-muted-foreground">Model confidence</p>
          <div className="mt-1.5">
            <ConfidenceMeter confidence={dim.confidence} wordOnly />
          </div>
        </div>
      </div>

      {conflict ? (
        <p className="mt-4 inline-flex items-start gap-1.5 text-xs font-medium uppercase tracking-[0.14em] text-verdict-low">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Conflicts with your stated preference
        </p>
      ) : null}
      {dim.reason.trim() ? (
        <p className="mt-4 max-w-prose break-words text-[0.9375rem] leading-relaxed text-foreground/85">{dim.reason}</p>
      ) : (
        // Stated plainly rather than left blank; nothing is written on the analysis's behalf.
        <p className="mt-4 max-w-prose text-sm italic leading-relaxed text-muted-foreground">No explanation was given for this rating.</p>
      )}
      {flags.length > 0 ? (
        <div role="note" data-testid="consistency-flag" className="mt-3 max-w-prose rounded-lg border border-verdict-caution/30 bg-verdict-caution/[0.06] px-3 py-2 text-xs leading-relaxed text-foreground/90">
          <span className="font-medium">Check this explanation.</span> {flags.map(flagSentence).join(' ')} The rating itself is shown as given.
        </div>
      ) : null}
      {evidence !== undefined ? (
        // Pushed to the bottom of the card, so "Why this rating" lines up across a row of cards.
        <div className="mt-auto pt-1">
          <ReportSectionBoundary name={`The evidence behind ${label.toLowerCase()}`}>
            <RatingEvidencePanel label={label} evidence={evidence} observations={observations} mode={mode} />
          </ReportSectionBoundary>
        </div>
      ) : null}
    </li>
  )
}

/**
 * Shown above the verdict of a result the server produced in mock mode. Fixed text, not
 * dismissible, not a live region: it is part of the report from its first render. Mauve
 * and the flask icon keep it apart from the verdict and rating colours; the words carry
 * the meaning.
 */
function MockResultNotice() {
  return (
    <div role="note" data-testid="mock-result-notice" className="flex min-w-0 items-start gap-3 rounded-xl border border-mauve/60 bg-mauve/[0.14] px-4 py-3 text-sm leading-relaxed text-foreground sm:px-5">
      <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-gold-soft" aria-hidden="true" />
      <p className="min-w-0 break-words"><span className="font-medium">Example result:</span> mock mode. No photo was analysed.</p>
    </div>
  )
}

/**
 * The decision report.
 *
 * Reading order: the verdict and its calculated score, the next step, the
 * occasion it was judged against, the six ratings it was calculated from,
 * what was observed and what limited it, what to consider and what the
 * analysis rests on, then the Shopping Advisor as separate advice, then the
 * follow-up actions. Everything shown here was computed by the application
 * or validated by it; this component decides only how it looks. When the
 * verdict rests on few or uncertain ratings, the report says so next to it.
 *
 * Layout follows the content: on wide screens the verdict sits beside the
 * occasion context, ratings form a grid of cards, and observations sit beside
 * their limitations. On a phone every section is one column in that order.
 *
 * Optional sections are wrapped in ReportSectionBoundary so a fault in one of
 * them cannot take the verdict down with it. The verdict and ratings are not.
 *
 * The ref is the report's article. The analysis page moves focus to it when a new result
 * is shown (it can take focus, but is not in the tab order).
 */
const DecisionReport = forwardRef<HTMLElement, DecisionReportProps>(function DecisionReport({ result, analysisMode = 'unknown', onReset, onCompare, occasion, analysisId, garmentMode: chosenMode = null }, ref) {
  const tone = BAND_TONE[result.overall_recommendation]
  const evidence = summarizeEvidence(result.dimensions)
  const evidenceNotes = describeEvidence(evidence)
  // Stage 3B-1: when a cap lowered the score, say so. Derived from the ratings by the same rules as the verdict
  // (the result was already checked against computeVerdict), never from anything the model wrote.
  const capNotes = describeVerdictCap(verdictCap(result.dimensions))
  const outfitItems = result.outfit_components?.availability === 'available' ? result.outfit_components.items : []
  // An outfit of several items whose per-item notes did not come back in a usable form.
  const outfitNotesMissing = result.garment_mode === 'outfit_items' && outfitItems.length === 0
  const modeLabel = result.garment_mode && result.garment_mode !== 'single' ? GARMENT_MODE_LABELS[result.garment_mode].title : null
  // A section with nothing in it is left out, so the report never shows a heading over an empty space.
  const considerations = result.things_to_consider.filter((item) => item.trim().length > 0)
  const { considered, not_considered: notConsidered } = result.analysis_based_on
  // Evidence per rating, only when the block came back usable at least in part. An unavailable block is
  // stated once, under the observations; a single dimension that did not validate is stated on its row.
  const ratingEvidence = result.evidence && result.evidence.availability !== 'unavailable' ? result.evidence : undefined
  const garmentMode = result.garment_mode ?? (result.observations ? 'single' : undefined)
  const reportOccasion = result.occasion_context?.occasion ?? occasion
  const hasContext = Boolean(result.occasion_context)
  const hasObservations = result.observations !== undefined
  const hasLimitations = limitationSentences(result.observations, garmentMode).length > 0

  return (
    <article ref={ref} tabIndex={-1} className="page-shell space-y-10 focus:outline-none lg:space-y-14" aria-label="Decision report">
      {analysisMode === 'mock' ? <MockResultNotice /> : null}
      {/* 1 to 3: the verdict, its score and next step, beside the occasion it was judged against. */}
      <div className={cn('grid gap-6', hasContext && 'xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]')}>
        <header className="surface-feature animate-reveal p-6 sm:p-10">
          <div className={cn('pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full blur-3xl', tone.soft)} aria-hidden="true" />
          {/* The header's own width decides its layout and heading size (see .verdict-header in globals.css), never the viewport. */}
          <div className="verdict-header relative">
            <p className="eyebrow-gold">
              Your verdict{reportOccasion ? ` for ${reportOccasion}` : ''}
              {modeLabel ? ` · ${modeLabel}` : ''}
            </p>
            <div className="verdict-layout mt-4">
              <div className="min-w-0" data-testid="verdict-text">
                <h2 className={cn('verdict-title font-display', tone.text)} data-testid="verdict-band">
                  {result.overall_recommendation}
                </h2>
                <p className="mt-5 max-w-xl break-words text-base leading-relaxed text-foreground/90 sm:text-lg">{result.next_step}</p>
              </div>
              <div className="verdict-score min-w-0 rounded-2xl border border-primary/25 bg-background/50 p-5" data-testid="verdict-score">
                {evidence.level === 'insufficient' ? (
                  <p className="text-sm leading-relaxed text-muted-foreground">No score: nothing that counts towards the verdict could be evaluated.</p>
                ) : (
                  <ScoreScale score={result.verdict_score} band={result.overall_recommendation} />
                )}
              </div>
            </div>

            {evidenceNotes.length > 0 ? (
              <div role="note" data-testid="evidence-note" className="mt-6 flex max-w-2xl items-start gap-3 rounded-xl border border-verdict-caution/30 bg-verdict-caution/[0.07] p-4 text-sm leading-relaxed text-foreground/90">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-verdict-caution" aria-hidden="true" />
                <div className="space-y-1.5">
                  <p className="font-medium text-foreground">{evidence.level === 'insufficient' ? 'Not enough to go on' : 'Limited evidence'}</p>
                  {evidenceNotes.map((note) => <p key={note}>{note}</p>)}
                </div>
              </div>
            ) : null}

            {capNotes.length > 0 ? (
              <div role="note" data-testid="verdict-cap-note" className="mt-6 flex max-w-2xl items-start gap-3 rounded-xl border border-verdict-caution/30 bg-verdict-caution/[0.07] p-4 text-sm leading-relaxed text-foreground/90">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-verdict-caution" aria-hidden="true" />
                <div className="space-y-1.5">
                  <p className="font-medium text-foreground">Score capped</p>
                  {capNotes.map((note) => <p key={note}>{note}</p>)}
                </div>
              </div>
            ) : null}

            {/* R1: what is known about the garment photos, apart from the verdict. Only for results that carry photo checks. */}
            {result.photo_checks ? (
              <ReportSectionBoundary name="The photo evidence">
                <PhotoEvidence observations={result.observations} photoChecks={result.photo_checks} garmentMode={result.garment_mode ?? 'single'} />
              </ReportSectionBoundary>
            ) : null}

            <p className="mt-6 text-xs leading-relaxed text-muted-foreground">Calculated by Verdict from the six ratings below. The AI rates each dimension; it never sets the verdict.</p>
          </div>
        </header>

        {hasContext ? (
          <ReportSectionBoundary name="The occasion context">
            <OccasionContext context={result.occasion_context} occasionRating={result.dimensions.occasion} />
          </ReportSectionBoundary>
        ) : null}
      </div>

      {/* 4: the six ratings the verdict was calculated from. */}
      <section aria-labelledby="ratings-heading" className="animate-rise delay-2">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <p className="eyebrow-gold">How it was calculated</p>
            <h3 id="ratings-heading" className="mt-2 font-display text-4xl text-foreground">The six ratings</h3>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">Five ratings are weighted into the verdict. A Poor occasion fit or formality rating, or an occasion fit that could not be evaluated, caps the score. Style consistency is shown for context only.</p>
        </div>
        <ul className="mt-6 grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {DIMENSION_DISPLAY.map((entry, index) => (
            <DimensionRow
              key={entry.key}
              label={entry.label}
              weightPercent={entry.weightPercent}
              dim={result.dimensions[entry.key]}
              delayClass={DELAYS[index] ?? ''}
              conflict={entry.key === 'style_preference_match' && (result.dimensions[entry.key].rating === 'Poor' || result.dimensions[entry.key].rating === 'Fair')}
              evidence={ratingEvidence ? ratingEvidence.dimensions[entry.key] ?? null : undefined}
              flags={(result.consistency?.flags ?? []).filter((flag) => flag.dimension === entry.key)}
              observations={result.observations}
              mode={garmentMode}
            />
          ))}
        </ul>
      </section>

      {outfitItems.length > 0 ? (
        <ReportSectionBoundary name="The notes on each outfit item">
          <section aria-labelledby="outfit-items-heading" data-testid="outfit-components">
            <p className="eyebrow">Item by item</p>
            <h3 id="outfit-items-heading" className="mt-2 font-display text-4xl text-foreground">The pieces of the outfit</h3>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">Notes on each item you added. They are advisory: the verdict above is for the outfit as a whole and is not changed by them.</p>
            <ol className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {outfitItems.map((item) => (
                <li key={item.item} className="surface-quiet min-w-0 p-5">
                  <p className="eyebrow">Item {item.item} · {GARMENT_TYPE_LABELS[item.garment_type]}</p>
                  <p className={cn('mt-2 font-display text-2xl', item.assessment === 'Needs attention' ? 'text-verdict-caution' : item.assessment === 'Unable to tell' ? 'text-muted-foreground' : 'text-foreground')}>{item.assessment}</p>
                  <p className="mt-2 text-sm leading-relaxed text-foreground/80">{item.note}</p>
                  {item.contribution ? (
                    <ItemContribution contribution={item.contribution} observations={result.observations} />
                  ) : result.outfit_components?.contributions && result.outfit_components.contributions !== 'available' ? (
                    <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground" data-testid="item-contribution-unavailable">How this item affects each rating is not available.</p>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
        </ReportSectionBoundary>
      ) : outfitNotesMissing ? (
        <section aria-labelledby="outfit-items-heading" data-testid="outfit-components-unavailable" className="surface-quiet p-6 sm:p-8">
          <p className="eyebrow">Item by item</p>
          <h3 id="outfit-items-heading" className="mt-1 font-display text-3xl text-foreground">The pieces of the outfit</h3>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">Notes on the individual items are not available for this analysis. The verdict and the six ratings above cover the outfit as a whole and do not depend on them.</p>
        </section>
      ) : null}

      {/* 5 and 6: what was observed, then, directly under it and only when there is something to say, what limited it. */}
      {hasObservations || hasLimitations ? (
        <div className="space-y-5">
          {hasObservations ? (
            <ReportSectionBoundary name="What Verdict AI observed">
              <VisualObservations observations={result.observations} evidence={result.evidence} garmentMode={garmentMode} />
            </ReportSectionBoundary>
          ) : null}
          {hasLimitations ? (
            <ReportSectionBoundary name="What limited this assessment">
              <LimitationsSummary observations={result.observations} garmentMode={garmentMode} />
            </ReportSectionBoundary>
          ) : null}
        </div>
      ) : null}

      {/* 7: what to consider, and what the analysis did and did not look at. */}
      <div className={cn('grid gap-6', considerations.length > 0 ? 'lg:grid-cols-2 lg:items-start' : '')}>
        {considerations.length > 0 ? (
          <section aria-labelledby="consider-heading" className="surface-quiet min-w-0 p-6 sm:p-8">
            <h3 id="consider-heading" className="font-display text-3xl text-foreground">Things to consider</h3>
            <ul className="mt-4 space-y-3">
              {considerations.map((item, index) => (
                <li key={index} className="flex gap-3 text-[0.9375rem] leading-relaxed text-foreground/80">
                  <span className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                  <span className="min-w-0 break-words">{item}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="basis-heading" className="surface-quiet min-w-0 p-6 sm:p-8">
          <h3 id="basis-heading" className="font-display text-3xl text-foreground">What this is based on</h3>
          <div className="mt-4 space-y-4">
            {considered.length > 0 ? (
              <div>
                <p className="eyebrow">Considered</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {considered.map((item) => (
                    <li key={item} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs text-foreground/90">
                      <CheckCircle2 className="h-3 w-3 text-verdict-high" aria-hidden="true" /> {humanize(item)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div>
              {notConsidered.length > 0 ? (
                <>
                  <p className="eyebrow">Not considered</p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {notConsidered.map((item) => (
                      <li key={item} className="inline-flex items-center gap-1.5 rounded-full border border-border/60 px-3 py-1 text-xs text-muted-foreground">
                        <XCircle className="h-3 w-3" aria-hidden="true" /> {humanize(item)}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Verdict cannot see price, material quality, brand, durability or comfort in a photo, so it does not judge them.</p>
            </div>
          </div>
        </section>
      </div>

      {/* 8: the Shopping Advisor, apart from the verdict. */}
      <div className="border-t border-border pt-10 lg:pt-14">
        <ReportSectionBoundary name="The Shopping Advisor">
          <ShoppingAdvisor advisor={result.shopping_advisor} occasion={occasion} />
        </ReportSectionBoundary>
      </div>

      {/* 9: follow-up. */}
      <div className="space-y-6 border-t border-border pt-8">
        {analysisId ? (
          <ReportSectionBoundary name="Saving a summary">
            <SaveSummaryPanel result={result} analysisId={analysisId} occasion={reportOccasion} garmentMode={chosenMode} analysisMode={analysisMode} />
          </ReportSectionBoundary>
        ) : null}
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          <Button onClick={onCompare} size="lg" className="focus-ring w-full sm:w-auto">
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Compare Another Outfit
          </Button>
          <Button onClick={onReset} size="lg" variant="outline" className="focus-ring w-full sm:w-auto">
            <RotateCcw className="h-4 w-4" aria-hidden="true" /> Start New Analysis
          </Button>
        </div>
      </div>
    </article>
  )
})

export default DecisionReport
