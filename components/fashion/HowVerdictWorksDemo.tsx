'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion'
import { ArrowUpRight, Check, ImagePlus, Layers, Pause, Play, Search, Shirt, Sparkles, UserRound } from 'lucide-react'
import { DEMO_EXAMPLE, DEMO_VERDICT } from '@/lib/constants/homeExamples'
import { BAND_TONE, RATING_STEPS, RATING_TONE } from '@/lib/constants/verdictTones'
import { BAND_FLOORS, DIMENSION_DISPLAY, MAX_SCORE } from '@/lib/services/evidenceSummary'
import { cn } from '@/lib/utils'

const STEPS = [
  { id: 'inputs', title: 'Add your photo and the garment', caption: 'One garment, several views of it, or up to three pieces of an outfit.' },
  { id: 'occasion', title: 'Choose the occasion', caption: 'Search 32 occasions in everyday words, such as "shaadi" or "office".' },
  { id: 'ratings', title: 'Six dimensions are rated', caption: 'Each one on its own, with a reason and the confidence the model reported.' },
  { id: 'verdict', title: 'The verdict is calculated', caption: 'One fixed, weighted formula turns the ratings into a verdict. The AI never sets it.' },
  { id: 'explain', title: 'Read why, and what else to try', caption: 'The weakest rating is explained, and the Shopping Advisor suggests a direction.' },
] as const

const STEP_MS = 3800

/**
 * "See Verdict at work": an illustrated walk through one analysis, using fixed
 * example data (lib/constants/homeExamples.ts). It is labelled as an example
 * throughout and makes no request.
 *
 * It advances on its own only while it is on screen, the user has not chosen
 * a step, and reduced motion is off. A Pause button stops it at any time
 * (WCAG 2.2.2). The steps are tabs: arrow keys move between them.
 */
export default function HowVerdictWorksDemo() {
  // Read the motion preference only after mounting: the server cannot know it, and rendering it during
  // hydration would make the first client render differ from the server's HTML.
  const prefersReducedMotion = useReducedMotion()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const reducedMotion = mounted && Boolean(prefersReducedMotion)
  const [active, setActive] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [userChose, setUserChose] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const inView = useInView(rootRef, { amount: 0.35 })
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const baseId = useId()
  const autoplay = playing && !reducedMotion && !userChose

  useEffect(() => {
    if (!autoplay || !inView) return
    const timer = window.setTimeout(() => setActive((current) => (current + 1) % STEPS.length), STEP_MS)
    return () => window.clearTimeout(timer)
  }, [active, autoplay, inView])

  function choose(index: number, focus = false) {
    setActive(index)
    setUserChose(true)
    if (focus) tabRefs.current[index]?.focus()
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = STEPS.length - 1
    const next = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
        : event.key === 'Home' ? 0 : event.key === 'End' ? last : null
    if (next === null) return
    event.preventDefault()
    choose(next, true)
  }

  const step = STEPS[active]

  return (
    <div ref={rootRef} className="grid gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-10" data-testid="how-it-works-demo">
      <div className="min-w-0">
        <div role="tablist" aria-label="Steps of an example analysis" aria-orientation="vertical" className="space-y-2">
          {STEPS.map((item, index) => {
            const selected = index === active
            return (
              <button
                key={item.id}
                ref={(element) => { tabRefs.current[index] = element }}
                role="tab"
                id={`${baseId}-tab-${item.id}`}
                aria-selected={selected}
                aria-controls={`${baseId}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => choose(index)}
                onKeyDown={(event) => onKeyDown(event, index)}
                className={cn(
                  'focus-ring group relative w-full overflow-hidden rounded-2xl border px-4 py-3.5 text-left transition-colors',
                  selected ? 'border-primary/45 bg-primary/[0.08]' : 'border-border bg-card/50 hover:border-primary/30 hover:bg-card'
                )}
              >
                <span className="flex items-start gap-3.5">
                  <span className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border font-display text-sm', selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground')}>{index + 1}</span>
                  <span className="min-w-0">
                    <span className={cn('block font-medium', selected ? 'text-foreground' : 'text-foreground/85')}>{item.title}</span>
                    <span className="mt-0.5 block text-sm leading-relaxed text-muted-foreground">{item.caption}</span>
                  </span>
                </span>
                {selected && autoplay && inView ? (
                  // Time to the next step. Decorative; the Pause button is the control.
                  <span key={`progress-${active}`} className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-primary/70" style={{ animation: `meter-fill ${STEP_MS}ms linear both` }} aria-hidden="true" />
                ) : null}
              </button>
            )
          })}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => { setPlaying((value) => !value); setUserChose(false) }}
            disabled={reducedMotion}
            className="focus-ring inline-flex min-h-10 items-center gap-2 rounded-full border border-border px-4 text-sm text-foreground/90 transition-colors hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {autoplay ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
            {reducedMotion ? 'Plays step by step only' : autoplay ? 'Pause the example' : 'Play the example'}
          </button>
          <span className="text-xs text-muted-foreground">{reducedMotion ? 'Reduced motion is on: choose a step.' : 'Choose a step, or let it play.'}</span>
        </div>
      </div>

      <div
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-tab-${step.id}`}
        className="surface-feature relative min-h-[23rem] min-w-0 p-5 sm:p-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="eyebrow">Step {active + 1} of {STEPS.length}</p>
          <span className="example-tag">Example, not a real analysis</span>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step.id}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="mt-5"
          >
            <StepStage id={step.id} />
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}

function StepStage({ id }: { id: (typeof STEPS)[number]['id'] }) {
  if (id === 'inputs') {
    return (
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          {[
            { icon: UserRound, label: 'Your photo', note: 'Stays on your device until you press Analyze' },
            { icon: Shirt, label: 'The garment', note: DEMO_EXAMPLE.garment },
          ].map((tile, index) => (
            <motion.div key={tile.label} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: index * 0.12 }} className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-primary/35 bg-background/40 px-4 py-7 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/15 text-primary"><tile.icon className="h-6 w-6" aria-hidden="true" /></span>
              <span className="font-medium text-foreground">{tile.label}</span>
              <span className="text-xs leading-relaxed text-muted-foreground">{tile.note}</span>
            </motion.div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {[{ icon: ImagePlus, label: 'One garment', on: true }, { icon: Layers, label: 'Views of one garment', on: false }, { icon: Sparkles, label: 'Pieces of an outfit', on: false }].map((mode) => (
            <span key={mode.label} className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5', mode.on ? 'border-primary/50 bg-primary/10 text-foreground' : 'border-border text-muted-foreground')}>
              <mode.icon className="h-3.5 w-3.5" aria-hidden="true" /> {mode.label}
            </span>
          ))}
        </div>
      </div>
    )
  }

  if (id === 'occasion') {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2 rounded-xl border border-border bg-background/50 px-3.5 py-3 text-sm">
          <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <span className="text-foreground">wedding</span>
          <motion.span className="h-4 w-px bg-primary" animate={{ opacity: [1, 0, 1] }} transition={{ duration: 1, repeat: 3 }} aria-hidden="true" />
        </div>
        <ul className="space-y-1.5">
          {['Wedding Guest', 'Wedding Reception'].map((label, index) => (
            <motion.li key={label} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + index * 0.1 }} className={cn('flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm', index === 0 ? 'bg-primary/15 text-foreground' : 'text-foreground/80')}>
              {label}
              {index === 0 ? <Check className="h-4 w-4 text-primary" aria-hidden="true" /> : null}
            </motion.li>
          ))}
        </ul>
        <p className="text-xs leading-relaxed text-muted-foreground">Each occasion has a profile of what it usually expects: formality, setting and what tends to suit. Events without a profile yet, such as a sangeet, are named as such rather than guessed.</p>
      </div>
    )
  }

  if (id === 'ratings') {
    return (
      <ul className="space-y-2.5">
        {DIMENSION_DISPLAY.map((entry, index) => {
          const rating = DEMO_EXAMPLE.dimensions[entry.key].rating
          const tone = RATING_TONE[rating]
          return (
            <motion.li key={entry.key} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.08 }} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-background/40 px-3.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_7rem_6rem]">
              <span className="min-w-0 truncate text-sm text-foreground">{entry.label}<span className="ml-2 text-xs text-muted-foreground">{entry.weightPercent === null ? 'context only' : `${entry.weightPercent}%`}</span></span>
              <span className="hidden items-center gap-1 sm:flex" aria-hidden="true">
                {[1, 2, 3, 4].map((segment) => (
                  <span key={segment} className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                    {segment <= RATING_STEPS[rating] ? <motion.span className={cn('block h-full rounded-full', tone.fill)} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} style={{ transformOrigin: 'left' }} transition={{ delay: 0.2 + index * 0.08 + segment * 0.05 }} /> : null}
                  </span>
                ))}
              </span>
              <span className={cn('text-right text-sm font-medium', tone.text)}>{rating}</span>
            </motion.li>
          )
        })}
      </ul>
    )
  }

  if (id === 'verdict') {
    const tone = BAND_TONE[DEMO_VERDICT.overall_recommendation]
    const percent = (DEMO_VERDICT.verdict_score / MAX_SCORE) * 100
    return (
      <div className="space-y-6">
        <div>
          <p className="eyebrow">Example verdict for {DEMO_EXAMPLE.occasion}</p>
          <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className={cn('mt-3 font-display text-5xl leading-none sm:text-6xl', tone.text)}>{DEMO_VERDICT.overall_recommendation}</motion.p>
        </div>
        <div className="rounded-2xl border border-primary/25 bg-background/50 p-5">
          <div className="flex items-end justify-between gap-4">
            <span className="eyebrow pb-1">Calculated score</span>
            <span className="text-sm text-muted-foreground"><span className={cn('font-display text-5xl leading-none', tone.text)}>{DEMO_VERDICT.verdict_score.toFixed(1)}</span> of {MAX_SCORE}</span>
          </div>
          <div className="relative mt-3 h-2 rounded-full bg-secondary" aria-hidden="true">
            <motion.div className={cn('h-full rounded-full', tone.fill)} initial={{ width: 0 }} animate={{ width: `${percent}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
            {BAND_FLOORS.filter((entry) => entry.floor > 0).map((entry) => (
              <span key={entry.band} className="absolute top-1/2 h-4 w-px -translate-y-1/2 bg-foreground/35" style={{ left: `${(entry.floor / MAX_SCORE) * 100}%` }} />
            ))}
          </div>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">Calculated from the five weighted ratings by one fixed formula. Style consistency is shown for context and is not part of it.</p>
      </div>
    )
  }

  const weakest = DEMO_EXAMPLE.dimensions.color
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-background/40 p-4">
        <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Color harmony · {weakest.rating} · {weakest.confidence} confidence</p>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-foreground/90">{weakest.reason}</p>
      </div>
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="rounded-2xl border border-primary/30 bg-primary/[0.06] p-4">
        <p className="eyebrow-gold">Shopping Advisor · advice, separate from the verdict</p>
        <p className="mt-2 font-display text-2xl text-foreground">{DEMO_EXAMPLE.alternative.title}</p>
        <p className="mt-1 text-sm text-muted-foreground">{DEMO_EXAMPLE.alternative.direction}</p>
        <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-foreground/90"><Check className="h-4 w-4 text-primary" aria-hidden="true" /> {DEMO_EXAMPLE.alternative.addresses}</p>
        <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground"><ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /> Opens a search on a retailer&apos;s site. No prices or stock are checked.</p>
      </motion.div>
    </div>
  )
}
