'use client'

import Link from 'next/link'
import Image from 'next/image'
import { motion } from 'framer-motion'
import { ArrowRight, BadgeCheck, Eye, ListChecks, Lock, MessageSquareOff, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import ExampleReportPreview from '@/components/fashion/ExampleReportPreview'
import FeatureBento from '@/components/fashion/FeatureBento'
import HowVerdictWorksDemo from '@/components/fashion/HowVerdictWorksDemo'
import { DEMO_EXAMPLE, DEMO_VERDICT } from '@/lib/constants/homeExamples'
import { BAND_TONE } from '@/lib/constants/verdictTones'
import { fadeUp, viewportOnce } from '@/lib/motion'
import { cn } from '@/lib/utils'

/*
 * Imagery. Both files come from one AI-generated editorial image, "Warm Gold
 * Tailoring Portrait" (ChatGPT image generation), supplied by the project owner
 * on 2026-12-03 and served locally from public/images. Provenance, processing and
 * the remaining rights limitations are recorded in specs/design/IMAGE_PROVENANCE.md.
 * They are shown in their own colours: no filter and no darkening overlay.
 */
const HERO_IMAGE = '/images/verdict-hero.webp'
const HERO_DETAIL = '/images/verdict-hero-detail.webp'

const VALUE_PROPS = [
  { icon: Eye, title: 'Every rating explained', description: 'A plain reason for each rating and the confidence the model reported.' },
  { icon: Lock, title: 'Private by design', description: 'Your photos are used for one analysis and are not kept. Full reports are not stored; a short summary only if you choose.' },
  { icon: ShieldCheck, title: 'Honest about uncertainty', description: 'When a photo is unclear, the report says so instead of guessing.' },
  { icon: BadgeCheck, title: 'Calculated verdict', description: 'One fixed, weighted formula turns six ratings into a recommendation. The AI never sets it.' },
]

const navLink = 'focus-ring rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground'

export default function LandingPage() {
  const demoTone = BAND_TONE[DEMO_VERDICT.overall_recommendation]
  return (
    <div className="min-h-screen overflow-x-clip bg-background">
      <header className="sticky top-0 z-50 border-b border-border/60 bg-background/80 backdrop-blur-xl">
        <div className="container flex h-16 items-center justify-between gap-4">
          <Link href="/" className="focus-ring flex items-baseline gap-2 rounded-lg" aria-label="Verdict home">
            <span className="font-display text-3xl text-foreground">Verdict</span>
            <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" />
          </Link>
          <nav className="hidden items-center gap-8 md:flex" aria-label="Primary">
            <a href="#how-it-works" className={navLink}>How it works</a>
            <a href="#features" className={navLink}>Features</a>
            <a href="#example-report" className={navLink}>Example Report</a>
          </nav>
          <Button asChild size="sm" className="focus-ring">
            <Link href="/dashboard">Open Dashboard</Link>
          </Button>
        </div>
      </header>

      {/* Hero: copy beside a bounded editorial composition. The photographs never fill the screen. */}
      <section className="relative overflow-hidden">
        <div className="bg-ambient absolute inset-0 -z-10" aria-hidden="true" />
        <div className="container grid items-center gap-14 py-14 sm:py-20 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:py-24">
          <div className="min-w-0">
            <div className="animate-rise flex items-center gap-3">
              <span className="gold-rule" aria-hidden="true" />
              <p className="eyebrow-gold">Fashion decision assistant</p>
            </div>
            <h1 className="animate-rise delay-1 mt-6 font-display text-[clamp(3rem,6.4vw,6.25rem)] leading-[0.98] text-foreground">
              Know before <br />
              <em className="text-champagne pr-2">you buy.</em>
            </h1>
            <p className="animate-rise delay-2 mt-7 max-w-xl text-lg leading-relaxed text-foreground/85">
              Upload a photo, upload the garment, pick an occasion. Verdict rates it across six dimensions and calculates one clear,
              explained recommendation, before you spend anything.
            </p>
            <div className="animate-rise delay-3 mt-9 flex flex-wrap items-center gap-3">
              <Button asChild size="lg" className="focus-ring group">
                <Link href="/dashboard">
                  Get Started <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="focus-ring">
                <a href="#how-it-works">See how it works</a>
              </Button>
            </div>
            <ul className="animate-rise delay-4 mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-muted-foreground">
              <li className="flex items-center gap-2"><ListChecks className="h-4 w-4 text-primary" aria-hidden="true" /> 6 evaluation dimensions</li>
              <li className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" /> Verdict is calculated, not guessed</li>
              <li className="flex items-center gap-2"><MessageSquareOff className="h-4 w-4 text-primary" aria-hidden="true" /> Not a chatbot</li>
            </ul>
          </div>

          {/* Editorial composition: an arched portrait frame, a garment-detail inset, a labelled example verdict and a palette strip.
              The frame keeps its size before the image loads (aspect ratio), so nothing shifts; the example sits at the upper left, clear of the face. */}
          <figure className="min-w-0">
            <div
              className="animate-fade-in delay-2 relative mx-auto w-full max-w-[22rem] sm:max-w-[26rem] lg:max-w-[30rem]"
              data-testid="hero-composition"
            >
              <div className="absolute -inset-6 -z-10 rounded-[3rem] bg-[radial-gradient(60%_60%_at_60%_40%,hsl(var(--gold)/0.18),transparent_70%)]" aria-hidden="true" />
              <div className="relative ml-auto aspect-[4/5] w-[82%] overflow-hidden rounded-b-3xl rounded-t-[999px] border border-primary/35 shadow-lift">
                <Image
                  src={HERO_IMAGE}
                  alt="AI-generated editorial portrait: a model in a camel tailored suit, an ivory silk shirt and gold jewellery"
                  fill
                  priority
                  sizes="(max-width: 1024px) 70vw, 400px"
                  className="object-cover"
                  data-testid="hero-image"
                />
              </div>
              <div className="animate-rise delay-4 absolute bottom-6 left-0 aspect-square w-[42%] overflow-hidden rounded-2xl border border-primary/30 shadow-lift">
                <Image src={HERO_DETAIL} alt="Close-up of the blazer's gold button, cuff buttons and a gold bracelet" fill loading="eager" sizes="(max-width: 1024px) 40vw, 200px" className="object-cover" />
              </div>
              <div className="hero-example animate-rise delay-5 absolute -top-2 left-0 w-[50%] max-w-[13rem] rounded-2xl border border-primary/30 bg-card/90 p-3 shadow-lift backdrop-blur-md sm:w-[46%] sm:p-4" data-testid="hero-example">
                <span className="example-tag">Example</span>
                <p className="mt-2 text-xs text-muted-foreground">{DEMO_EXAMPLE.garment} · {DEMO_EXAMPLE.occasion}</p>
                <p className={cn('hero-example-verdict mt-1 font-display leading-tight', demoTone.text)} data-testid="hero-example-verdict">{DEMO_VERDICT.overall_recommendation}</p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                  <div className={cn('animate-meter delay-5 h-full rounded-full', demoTone.fill)} style={{ width: `${(DEMO_VERDICT.verdict_score / 5) * 100}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">{DEMO_VERDICT.verdict_score.toFixed(1)} of 5, calculated</p>
              </div>
              <div className="absolute -bottom-3 right-3 flex gap-1.5 rounded-full border border-border bg-card/90 p-1.5 shadow-soft backdrop-blur" aria-hidden="true">
                {['bg-gold', 'bg-terracotta', 'bg-mauve', 'bg-foreground'].map((swatch) => <span key={swatch} className={cn('h-4 w-4 rounded-full', swatch)} />)}
              </div>
            </div>
            <figcaption className="mx-auto mt-7 max-w-[22rem] text-center text-xs leading-relaxed text-muted-foreground sm:max-w-[26rem] lg:max-w-[30rem]" data-testid="hero-caption">
              Editorial image, for illustration only. The example verdict is for a separate sample garment, a {DEMO_EXAMPLE.garment.toLowerCase()}.
            </figcaption>
          </figure>
        </div>
      </section>

      {/* Value props */}
      <section className="border-y border-border bg-card/40">
        {/* Part of the first screen on a desktop, so it uses CSS entrances and is painted before JavaScript runs. */}
        <ul className="container grid gap-x-10 gap-y-8 py-12 sm:grid-cols-2 lg:grid-cols-4">
          {VALUE_PROPS.map((item, index) => (
            <li key={item.title} className={cn('animate-rise flex items-start gap-4', ['delay-2', 'delay-3', 'delay-4', 'delay-5'][index])}>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10">
                <item.icon className="h-5 w-5 text-primary" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-medium text-foreground">{item.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{item.description}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* An analysis, step by step, with example data */}
      <section id="how-it-works" className="container scroll-mt-20 py-20 lg:py-28">
        <motion.div variants={fadeUp} initial="hidden" whileInView="visible" viewport={viewportOnce} className="mb-12 grid gap-6 lg:grid-cols-2 lg:items-end">
          <div>
            <p className="eyebrow-gold">How it works</p>
            <h2 className="mt-3 font-display text-4xl sm:text-5xl lg:text-6xl">See Verdict at work</h2>
          </div>
          <p className="max-w-lg text-lg leading-relaxed text-muted-foreground lg:justify-self-end">From your photos to a calculated verdict in five steps. This walk-through uses example data; no photo is analysed here.</p>
        </motion.div>
        <HowVerdictWorksDemo />
      </section>

      {/* Features */}
      <section id="features" className="scroll-mt-16 border-y border-border bg-card/30 py-20 lg:py-28">
        <div className="container">
          <motion.div variants={fadeUp} initial="hidden" whileInView="visible" viewport={viewportOnce} className="mb-12 grid gap-6 lg:grid-cols-2 lg:items-end">
            <div>
              <p className="eyebrow-gold">Features</p>
              <h2 className="mt-3 font-display text-4xl sm:text-5xl lg:text-6xl">A decision engine, not a chatbot</h2>
            </div>
            <p className="max-w-lg text-lg leading-relaxed text-muted-foreground lg:justify-self-end">Every report is built from a structured evaluation, not a freeform conversation.</p>
          </motion.div>
          <FeatureBento />
        </div>
      </section>

      {/* Example report */}
      <section id="example-report" className="container scroll-mt-20 py-20 lg:py-28">
        <div className="grid gap-14 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center">
          <motion.div variants={fadeUp} initial="hidden" whileInView="visible" viewport={viewportOnce}>
            <p className="eyebrow-gold">Example report</p>
            <h2 className="mt-3 font-display text-4xl sm:text-5xl lg:text-6xl">Six dimensions. One calculated verdict.</h2>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-muted-foreground">
              The AI rates each dimension. The verdict is then calculated from those ratings by a fixed, weighted formula, never invented after the fact.
            </p>
            <ul className="mt-8 space-y-3 text-sm text-foreground/85">
              <li className="flex items-center gap-2.5"><BadgeCheck className="h-4 w-4 text-primary" aria-hidden="true" /> Six dimensions, rated independently</li>
              <li className="flex items-center gap-2.5"><BadgeCheck className="h-4 w-4 text-primary" aria-hidden="true" /> Style conflicts named directly, never hidden</li>
              <li className="flex items-center gap-2.5"><BadgeCheck className="h-4 w-4 text-primary" aria-hidden="true" /> Full transparency on what was and was not considered</li>
            </ul>
          </motion.div>
          <ExampleReportPreview />
        </div>
      </section>

      {/* CTA */}
      <section className="container pb-20 lg:pb-28">
        <motion.div variants={fadeUp} initial="hidden" whileInView="visible" viewport={viewportOnce} className="surface-feature px-6 py-16 text-center sm:px-8 lg:py-20">
          <div className="bg-ambient absolute inset-0" aria-hidden="true" />
          <p className="eyebrow-gold relative">Know before you buy</p>
          <h2 className="relative mt-4 font-display text-4xl sm:text-5xl lg:text-6xl">Ready to shop with confidence?</h2>
          <p className="relative mx-auto mt-5 max-w-md text-lg text-muted-foreground">Run your first analysis in minutes. A style profile is optional.</p>
          <Button asChild size="lg" className="focus-ring relative mt-9">
            <Link href="/dashboard">Open Dashboard <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
          </Button>
        </motion.div>
      </section>

      <footer className="border-t border-border py-10">
        <div className="container flex flex-col items-center justify-between gap-4 sm:flex-row">
          <span className="flex items-baseline gap-2"><span className="font-display text-2xl text-foreground">Verdict</span><span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" /></span>
          <p className="text-center text-xs text-muted-foreground sm:text-right">Decision support for what you wear. The verdict is calculated, never guessed.</p>
        </div>
      </footer>
    </div>
  )
}
