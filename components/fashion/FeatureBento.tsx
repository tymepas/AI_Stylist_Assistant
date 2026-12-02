'use client'

import { motion } from 'framer-motion'
import { CalendarHeart, Fingerprint, ImagePlus, Layers, ListChecks, ScrollText, ShoppingBag, Sparkles } from 'lucide-react'
import { OCCASION_OPTIONS } from '@/lib/constants/options'
import { RATING_STEPS, RATING_TONE } from '@/lib/constants/verdictTones'
import { DIMENSION_DISPLAY } from '@/lib/services/evidenceSummary'
import { REPORT_EXAMPLE } from '@/lib/constants/homeExamples'
import { cn } from '@/lib/utils'
import { fadeUp, staggerContainer, viewportOnce } from '@/lib/motion'

/**
 * What Verdict does, as a bento of eight features with their own small
 * previews instead of eight identical icon cards. Every claim matches what the
 * application does today; previews that show values are labelled examples.
 */
export default function FeatureBento() {
  return (
    <motion.ul variants={staggerContainer} initial="hidden" whileInView="visible" viewport={viewportOnce} className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4" aria-label="Features">
      {/* Style DNA: optional personal context. */}
      <Tile className="md:col-span-2 lg:col-span-2" tone="mauve" icon={Fingerprint} eyebrow="Optional" title="Style DNA">
        <p>Built once from a clear photo of you: long-term colour and style signals that make one rating, style preference match, more personal. The photo itself is not kept, and every analysis works without it.</p>
        <div className="mt-4 flex flex-wrap gap-2" aria-hidden="true">
          {['Classic', 'Minimalist', 'Warm undertone', 'High contrast'].map((chip) => (
            <span key={chip} className="rounded-full border border-mauve/50 bg-mauve/15 px-3 py-1 text-xs text-foreground/90">{chip}</span>
          ))}
          <span className="example-tag">Example</span>
        </div>
      </Tile>

      <Tile icon={ImagePlus} eyebrow="Mode 1" title="One garment">
        <p>A single photo of the piece you are thinking of buying.</p>
        <div className="mt-4 flex gap-2" aria-hidden="true"><Frame /></div>
      </Tile>

      <Tile icon={Layers} eyebrow="Mode 2" title="Views of one garment">
        <p>Two or three photos of the same piece, front, back or side, read as one garment.</p>
        <div className="mt-4 flex items-end" aria-hidden="true">
          <Frame className="-rotate-6" /><Frame className="-ml-5 z-10" /><Frame className="-ml-5 rotate-6" />
        </div>
      </Tile>

      <Tile icon={Sparkles} eyebrow="Mode 3" title="Pieces of an outfit">
        <p>Up to three items worn together: the verdict is for the whole outfit, with a note on each piece.</p>
        <div className="mt-4 flex flex-wrap gap-2" aria-hidden="true">
          {['Jacket', 'Shirt', 'Trousers'].map((item) => <span key={item} className="rounded-lg border border-border bg-background/50 px-2.5 py-1 text-xs text-foreground/85">{item}</span>)}
        </div>
      </Tile>

      <Tile className="md:col-span-2" tone="gold" icon={CalendarHeart} eyebrow="Occasion intelligence" title={`${OCCASION_OPTIONS.length} occasions, each with a profile`}>
        <p>Every occasion carries what it usually expects: formality, setting and what tends to suit. Search it in everyday words, such as &ldquo;shaadi&rdquo;, &ldquo;office&rdquo; or &ldquo;college&rdquo;.</p>
        <div className="mt-4 flex flex-wrap gap-2" aria-hidden="true">
          {['Wedding Guest', 'Office Work', 'College', 'Dinner Date', 'Corporate Interview'].map((chip, index) => (
            <span key={chip} className={cn('rounded-full border px-3 py-1 text-xs', index === 0 ? 'border-primary/60 bg-primary/15 text-foreground' : 'border-border text-foreground/80')}>{chip}</span>
          ))}
        </div>
      </Tile>

      <Tile icon={ListChecks} eyebrow="Six dimensions" title="Rated one by one">
        <ul className="mt-1 space-y-1.5" aria-label="Example ratings">
          {DIMENSION_DISPLAY.slice(0, 4).map((entry) => {
            const rating = REPORT_EXAMPLE.dimensions[entry.key].rating
            return (
              <li key={entry.key} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-foreground/85">{entry.label}</span>
                <span className="flex gap-0.5" aria-hidden="true">
                  {[1, 2, 3, 4].map((segment) => <span key={segment} className={cn('h-1.5 w-3 rounded-full', segment <= RATING_STEPS[rating] ? RATING_TONE[rating].fill : 'bg-secondary')} />)}
                </span>
              </li>
            )
          })}
        </ul>
        <span className="example-tag mt-3">Example</span>
      </Tile>

      <Tile className="md:col-span-2" tone="terracotta" icon={ScrollText} eyebrow="Explainable report" title="Every rating shows its reasons">
        <p>A plain reason for each rating, the confidence the model reported, what was seen in your photos, and what limited the assessment. When the evidence is thin, the report says so next to the verdict.</p>
      </Tile>

      <Tile className="md:col-span-2" icon={ShoppingBag} eyebrow="Shopping Advisor" title="Directions to explore, apart from the verdict">
        <p>With Style DNA added, up to three alternative directions, each with why it is suggested. Retailer buttons open a search on that retailer&apos;s site: no prices, stock or product claims, and the advice never changes the verdict.</p>
      </Tile>
    </motion.ul>
  )
}

const TONES = {
  default: '',
  gold: 'border-primary/30 [background-image:radial-gradient(80%_70%_at_100%_0%,hsl(var(--gold)/0.16),transparent_65%)]',
  mauve: 'border-mauve/40 [background-image:radial-gradient(80%_80%_at_0%_0%,hsl(var(--mauve)/0.22),transparent_65%)]',
  terracotta: 'border-terracotta/35 [background-image:radial-gradient(80%_80%_at_100%_100%,hsl(var(--terracotta)/0.16),transparent_65%)]',
} as const

function Tile({ icon: Icon, eyebrow, title, children, className, tone = 'default' }: { icon: typeof Sparkles; eyebrow: string; title: string; children: React.ReactNode; className?: string; tone?: keyof typeof TONES }) {
  return (
    <motion.li variants={fadeUp} className={cn('card-hover surface flex min-w-0 flex-col p-6', TONES[tone], className)}>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary"><Icon className="h-5 w-5" aria-hidden="true" /></span>
        <span className="eyebrow">{eyebrow}</span>
      </div>
      <h3 className="mt-5 font-display text-2xl leading-tight text-foreground">{title}</h3>
      <div className="mt-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </motion.li>
  )
}

function Frame({ className }: { className?: string }) {
  return (
    <span className={cn('relative block h-16 w-12 rounded-lg border border-primary/35 bg-gradient-to-b from-secondary to-background shadow-soft', className)}>
      <span className="absolute inset-x-2 top-3 h-6 rounded-t-full border border-b-0 border-primary/40" />
    </span>
  )
}
