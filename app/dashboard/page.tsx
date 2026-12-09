'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, CalendarHeart, FileCheck2, Fingerprint, ImagePlus, Layers, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import SavedSummaryCard from '@/components/fashion/SavedSummaryCard'
import { GARMENT_MODE_LABELS, type GarmentMode } from '@/lib/constants/garmentModes'
import { RECENT_ANALYSES_PREVIEW } from '@/lib/constants/mockDashboard'
import { BAND_TONE } from '@/lib/constants/verdictTones'
import { DIMENSION_DISPLAY } from '@/lib/services/evidenceSummary'
import { getProfile as getAIStyleProfile } from '@/lib/services/aiStyleProfileService'
import { getProfile, getProfileCompletion, isProfileComplete } from '@/lib/services/styleProfileService'
import { readSavedSummaries, type SavedSummary } from '@/lib/services/savedSummaryService'
import { cn } from '@/lib/utils'
import type { AIStyleProfile, StyleProfile } from '@/types/schema'

const JOURNEY = [
  { icon: ImagePlus, title: 'Add your photo and the garment', text: 'One garment photo, several views of it, or the items of a whole outfit.' },
  { icon: CalendarHeart, title: 'Choose the occasion', text: 'Where you plan to wear it carries the most weight.' },
  { icon: FileCheck2, title: 'Read the verdict', text: 'Six ratings, one calculated recommendation, and what it is based on.' },
]

const MODES: Array<{ mode: GarmentMode; icon: typeof ImagePlus; frames: number }> = [
  { mode: 'single', icon: ImagePlus, frames: 1 },
  { mode: 'same_garment_views', icon: Layers, frames: 3 },
  { mode: 'outfit_items', icon: Sparkles, frames: 3 },
]

/**
 * The dashboard: a personal fashion studio. It answers three questions, in
 * this order: what Verdict does and the one next step, how an analysis can
 * be set up, and where the optional profile and saved summaries are. Saved
 * summaries are the user's own, kept in this browser only when they chose to;
 * when there are none, three examples are shown, each labelled as an example.
 * No activity, usage or saved decision is ever made up.
 */
export default function DashboardHome() {
  const [profile, setProfile] = useState<StyleProfile | null>(null)
  const [aiProfile, setAIProfile] = useState<AIStyleProfile | null>(null)
  const [saved, setSaved] = useState<SavedSummary[]>([])
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    setProfile(getProfile())
    setAIProfile(getAIStyleProfile())
    setSaved(readSavedSummaries().summaries)
    setHydrated(true)
  }, [])

  const profileComplete = hydrated && isProfileComplete(profile)
  const completion = getProfileCompletion(profile, hydrated ? aiProfile : undefined)
  const weighted = DIMENSION_DISPLAY.filter((entry) => entry.weightPercent !== null)

  return (
    <div className="page-shell space-y-8 lg:space-y-10">
      {/* grid-cols-1 (minmax(0, 1fr)), not the implicit auto column: a card may be narrower than its content's min-content, so truncated rows truncate instead of widening the page on a phone. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* What Verdict does, and the one primary action. */}
        <section className="surface-feature p-6 sm:p-10 xl:col-span-2" aria-labelledby="dashboard-hero-heading">
          <div className="bg-ambient pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
          <div className="relative">
            <div className="animate-rise flex items-center gap-3">
              <span className="gold-rule" aria-hidden="true" />
              <p className="eyebrow-gold">Your decision studio</p>
            </div>
            <h2 id="dashboard-hero-heading" className="animate-rise delay-1 mt-5 max-w-3xl font-display text-5xl leading-[1.02] text-foreground sm:text-6xl">
              Know before <em className="text-champagne pr-1">you buy.</em>
            </h2>
            <p className="animate-rise delay-2 mt-5 max-w-xl text-base leading-relaxed text-foreground/85 sm:text-lg">
              Add a photo of yourself and the garment, pick the occasion, and get one clear, explained recommendation.
            </p>
            <div className="animate-rise delay-3 mt-8 flex flex-wrap items-center gap-3">
              <Button asChild size="lg" className="focus-ring">
                <Link href="/dashboard/analysis">Start an analysis <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="focus-ring">
                <Link href="/dashboard/profile">{profileComplete ? 'Edit style profile' : 'Set up style profile'}</Link>
              </Button>
            </div>
            <p className="animate-rise delay-4 mt-4 text-sm text-muted-foreground">A style profile is optional. You can start an analysis right away.</p>
          </div>
        </section>

        {/* The profile: optional personal context, in its own colour. */}
        <section aria-labelledby="profile-heading" className="surface relative flex flex-col overflow-hidden border-mauve/40 p-6 sm:p-8">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_70%_at_100%_0%,hsl(var(--mauve)/0.22),transparent_65%)]" aria-hidden="true" />
          <div className="relative flex flex-1 flex-col">
            <div className="flex items-center justify-between gap-3">
              <p className="eyebrow">Your profile</p>
              <span className="rounded-full border border-mauve/50 bg-mauve/15 px-2.5 py-0.5 text-[0.6875rem] uppercase tracking-[0.12em] text-foreground/85">Optional</span>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-mauve/50 bg-mauve/20 text-foreground"><Fingerprint className="h-5 w-5" aria-hidden="true" /></span>
              <h3 id="profile-heading" className="font-display text-3xl text-foreground">{profileComplete || aiProfile ? 'Personal context' : 'Optional, but useful'}</h3>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Style preferences and Style DNA are both optional. They make one dimension, style preference match, more personal. An analysis works without them.
            </p>
            <div className="mt-6">
              <div className="flex items-baseline justify-between text-xs text-muted-foreground">
                <span>{completion.completedSections} of {completion.totalSections} sections added</span>
                <span>{completion.percent}%</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label="Profile completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completion.percent}>
                <div className="h-full" style={{ width: `${completion.percent}%` }}>
                  <div className="animate-meter h-full w-full rounded-full bg-gradient-to-r from-mauve to-primary" />
                </div>
              </div>
            </div>
            <dl className="mt-6 space-y-3 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Style DNA</dt>
                <dd className="text-foreground">{hydrated && aiProfile ? 'Active' : 'Not added'}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Styles you like</dt>
                <dd className="min-w-0 truncate text-right text-foreground">{profile?.preferredStyles?.length ? profile.preferredStyles.slice(0, 3).join(', ') : 'None'}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Colors you like</dt>
                <dd className="min-w-0 truncate text-right text-foreground">{profile?.favoriteColors?.length ? profile.favoriteColors.slice(0, 3).join(', ') : 'None'}</dd>
              </div>
            </dl>
            <Link href="/dashboard/profile" className="focus-ring mt-auto inline-flex items-center gap-1 self-start rounded-full pt-6 text-sm font-medium text-primary hover:underline">
              Open style profile <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>

      {/* The three ways an analysis can be set up, chosen on its second step. */}
      <section aria-labelledby="modes-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow-gold">Three ways to analyse</p>
            <h3 id="modes-heading" className="mt-2 font-display text-3xl text-foreground">One piece, several views, or a whole outfit</h3>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">You choose the mode on the second step of an analysis; Verdict never guesses it from the number of photos.</p>
        </div>
        <ul className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
          {MODES.map(({ mode, icon: Icon, frames }, index) => (
            <li key={mode} className={cn('card-hover surface animate-rise flex min-w-0 flex-col p-6', index === 1 ? 'delay-1' : index === 2 ? 'delay-2' : '')}>
              <div className="flex items-center justify-between gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                <span className="flex items-end" aria-hidden="true">
                  {Array.from({ length: frames }, (_, frame) => (
                    <span key={frame} className={cn('block h-12 w-9 rounded-md border border-primary/35 bg-gradient-to-b from-secondary to-background', frame > 0 && '-ml-3', frames > 1 && frame === 0 && '-rotate-6', frames > 1 && frame === 2 && 'rotate-6', mode === 'outfit_items' && frame === 1 && 'h-14')} />
                  ))}
                </span>
              </div>
              <p className="mt-5 font-display text-2xl text-foreground">{GARMENT_MODE_LABELS[mode].title}</p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{GARMENT_MODE_LABELS[mode].description}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* grid-cols-1 for the same reason as the grid above. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Saved work: real summaries when there are any, clearly labelled examples otherwise. */}
        <section aria-labelledby="recent-heading" className="surface p-6 sm:p-8 xl:col-span-2">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="eyebrow">Saved summaries</p>
              <h3 id="recent-heading" className="mt-2 font-display text-3xl text-foreground">{saved.length > 0 ? 'Your recent decisions' : 'Nothing saved yet'}</h3>
            </div>
            <Link href="/dashboard/history" className="focus-ring inline-flex items-center gap-1 rounded-full text-sm font-medium text-primary hover:underline">
              {saved.length > 0 ? 'All saved summaries' : 'About saved summaries'} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
          {saved.length > 0 ? (
            <>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">Short summaries you chose to keep in this browser. Full reports and photos are not stored.</p>
              <ul className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2" aria-label="Your saved summaries">
                {saved.slice(0, 4).map((summary) => (
                  <li key={summary.id} className="min-w-0"><SavedSummaryCard summary={summary} compact /></li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                Full reports are shown once and are not kept. You can choose to keep a short summary of a decision in this browser, from the report or in History. Until then, these three examples show what a verdict looks like.
              </p>
              <ul className="mt-6 divide-y divide-border border-y border-border" aria-label="Example reports, not your data">
                {RECENT_ANALYSES_PREVIEW.map((item) => {
                  const tone = BAND_TONE[item.verdict]
                  return (
                    <li key={item.id} className="flex items-center justify-between gap-4 py-4">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className={cn('h-2 w-2 shrink-0 rounded-full', tone.fill)} aria-hidden="true" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">{item.garment}</p>
                          <p className="text-xs text-muted-foreground">{item.occasion}</p>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={cn('text-sm font-medium', tone.text)}>{item.verdict}</p>
                        <p className="example-tag mt-1">Example</p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </section>

        <section aria-labelledby="formula-heading" className="surface p-6 sm:p-8">
          <p className="eyebrow">Calculated, not invented</p>
          <h3 id="formula-heading" className="mt-2 font-display text-3xl text-foreground">How verdicts are calculated</h3>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            The AI rates six dimensions independently. Verdict then applies one fixed formula to those ratings. The AI never sets the verdict, and style consistency is shown for context without being part of the calculation. A Poor occasion fit or formality rating caps the verdict at Consider Alternatives, and both together mean Not Recommended.
          </p>
          <ul className="mt-6 space-y-3">
            {weighted.map((entry) => (
              <li key={entry.key} className="grid grid-cols-[3.5rem_1fr] items-center gap-3">
                <span className="font-display text-2xl text-primary">{entry.weightPercent}%</span>
                <span className="min-w-0">
                  <span className="block text-sm text-foreground/90">{entry.label}</span>
                  <span className="mt-1 block h-1 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                    <span className="animate-meter block h-full rounded-full bg-gradient-to-r from-primary/60 to-primary" style={{ width: `${(entry.weightPercent as number) * 3}%` }} />
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section aria-labelledby="how-heading">
        <p className="eyebrow-gold">How it works</p>
        <h3 id="how-heading" className="mt-2 font-display text-3xl text-foreground">Three steps to a verdict</h3>
        <div className="relative mt-6">
        <span className="absolute left-12 right-12 top-[2.6rem] hidden h-px bg-gradient-to-r from-primary/50 via-primary/20 to-primary/50 md:block" aria-hidden="true" />
        <ol className="relative grid grid-cols-1 gap-4 md:grid-cols-3">
          {JOURNEY.map((step, index) => (
            <li key={step.title} className="surface relative min-w-0 p-6">
              <div className="flex items-center gap-3">
                <span className="relative flex h-10 w-10 items-center justify-center rounded-full border border-primary/40 bg-card text-primary">
                  <step.icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="font-display text-2xl text-primary/80">0{index + 1}</span>
              </div>
              <p className="mt-4 font-medium text-foreground">{step.title}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
            </li>
          ))}
        </ol>
        </div>
      </section>
    </div>
  )
}
