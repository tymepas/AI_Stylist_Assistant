'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, ImagePlus, CalendarCheck, FileCheck2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import SavedSummaryCard from '@/components/fashion/SavedSummaryCard'
import { RECENT_ANALYSES_PREVIEW } from '@/lib/constants/mockDashboard'
import { BAND_TONE } from '@/lib/constants/verdictTones'
import { DIMENSION_DISPLAY } from '@/lib/services/evidenceSummary'
import { getProfile as getAIStyleProfile } from '@/lib/services/aiStyleProfileService'
import { getProfile, getProfileCompletion, isProfileComplete } from '@/lib/services/styleProfileService'
import { readSavedSummaries, type SavedSummary } from '@/lib/services/savedSummaryService'
import { cn } from '@/lib/utils'
import type { AIStyleProfile, StyleProfile } from '@/types/schema'

const HOW_IT_WORKS = [
  { icon: ImagePlus, title: 'Add your photo and the garment', text: 'One garment photo, several views of it, or the items of a whole outfit.' },
  { icon: CalendarCheck, title: 'Choose the occasion', text: 'Where you plan to wear it carries the most weight.' },
  { icon: FileCheck2, title: 'Read the verdict', text: 'Six ratings, one calculated recommendation, and what it is based on.' },
]

/**
 * The dashboard answers three questions, in this order: what Verdict does,
 * what to do next, and where the profile and saved summaries are. Example
 * reports are shown only when nothing is saved, and are labelled as examples.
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
        <section className="surface bg-ambient relative overflow-hidden p-6 sm:p-10 xl:col-span-2" aria-labelledby="dashboard-hero-heading">
          <p className="eyebrow animate-rise">Your decision assistant</p>
          <h2 id="dashboard-hero-heading" className="animate-rise delay-1 mt-4 max-w-3xl font-display text-5xl text-foreground sm:text-6xl">
            Know before <em className="text-primary">you buy.</em>
          </h2>
          <p className="animate-rise delay-2 mt-5 max-w-xl text-base leading-relaxed text-foreground/80 sm:text-lg">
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
        </section>

        {/* The profile: optional context. */}
        <section aria-labelledby="profile-heading" className="surface-quiet flex flex-col p-6 sm:p-8">
          <p className="eyebrow">Your profile</p>
          <h3 id="profile-heading" className="mt-2 font-display text-3xl text-foreground">{profileComplete || aiProfile ? 'Personal context' : 'Optional, but useful'}</h3>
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
                <div className="animate-meter h-full w-full rounded-full bg-primary" />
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
              <dd className="truncate text-right text-foreground">{profile?.preferredStyles?.length ? profile.preferredStyles.slice(0, 3).join(', ') : 'None'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Colors you like</dt>
              <dd className="truncate text-right text-foreground">{profile?.favoriteColors?.length ? profile.favoriteColors.slice(0, 3).join(', ') : 'None'}</dd>
            </div>
          </dl>
          <Link href="/dashboard/profile" className="focus-ring mt-auto inline-flex items-center gap-1 self-start rounded-full pt-6 text-sm font-medium text-primary hover:underline">
            Open style profile <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </section>
      </div>

      {/* grid-cols-1 for the same reason as the grid above. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Saved work: real summaries when there are any, clearly labelled examples otherwise. */}
        <section aria-labelledby="recent-heading" className="surface-quiet p-6 sm:p-8 xl:col-span-2">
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
              <ul className="mt-6 grid gap-4 md:grid-cols-2" aria-label="Your saved summaries">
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
                        <p className="mt-0.5 inline-block rounded-full border border-dashed border-border px-2 text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">Example</p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </section>

        <section aria-labelledby="formula-heading" className="surface-quiet p-6 sm:p-8">
          <p className="eyebrow">Calculated, not invented</p>
          <h3 id="formula-heading" className="mt-2 font-display text-3xl text-foreground">How verdicts are calculated</h3>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            The AI rates six dimensions independently. Verdict then applies one fixed formula to those ratings. The AI never sets the verdict, and style consistency is shown for context without being part of the calculation.
          </p>
          <ul className="mt-6 space-y-3">
            {weighted.map((entry) => (
              <li key={entry.key} className="grid grid-cols-[3.5rem_1fr] items-center gap-3">
                <span className="font-display text-2xl text-foreground">{entry.weightPercent}%</span>
                <span className="min-w-0">
                  <span className="block text-sm text-foreground/90">{entry.label}</span>
                  <span className="mt-1 block h-1 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                    <span className="block h-full rounded-full bg-primary/70" style={{ width: `${(entry.weightPercent as number) * 3}%` }} />
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section aria-labelledby="how-heading">
        <p className="eyebrow">How it works</p>
        <h3 id="how-heading" className="mt-2 font-display text-3xl text-foreground">Three steps to a verdict</h3>
        <ol className="mt-6 grid gap-4 md:grid-cols-3">
          {HOW_IT_WORKS.map((step, index) => (
            <li key={step.title} className="surface-quiet p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-secondary text-primary">
                  <step.icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="font-display text-2xl text-muted-foreground">0{index + 1}</span>
              </div>
              <p className="mt-4 font-medium text-foreground">{step.title}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
