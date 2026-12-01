'use client'

import Link from 'next/link'
import Image from 'next/image'
import { motion } from 'framer-motion'
import {
  Sparkles,
  ShieldCheck,
  Eye,
  Lock,
  UserCircle2,
  ImagePlus,
  ListChecks,
  FileCheck2,
  ArrowRight,
  CalendarCheck,
  Palette,
  Shirt,
  CloudSun,
  Heart,
  MessageSquareOff,
  BadgeCheck,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import ExampleReportPreview from '@/components/fashion/ExampleReportPreview'
import { OCCASION_OPTIONS } from '@/lib/constants/options'
import { fadeUp, fadeIn, staggerContainer, viewportOnce } from '@/lib/motion'

const VALUE_PROPS = [
  { icon: Eye, title: 'Every rating explained', description: 'Each rating comes with a plain reason and how confident the analysis is.' },
  { icon: Lock, title: 'Private by design', description: 'Your photos are used for one analysis and are not kept. Full reports are not stored; a short summary only if you choose.' },
  { icon: ShieldCheck, title: 'Honest about uncertainty', description: 'When a photo is unclear, the report says so instead of guessing.' },
  { icon: BadgeCheck, title: 'Calculated verdict', description: 'One fixed, weighted formula turns six ratings into a recommendation. The AI never sets it.' },
]

const FEATURES = [
  { icon: UserCircle2, title: 'Style profile, if you like', description: 'Optional: your preferred styles and colours, and Style DNA, make one rating more personal.' },
  { icon: ImagePlus, title: 'One garment or a whole outfit', description: 'Add one garment photo, several views of it, or up to three items worn together.' },
  { icon: ListChecks, title: 'Six dimensions', description: 'Occasion, colour, formality, seasonality, style and preference match, each rated on its own.' },
  { icon: FileCheck2, title: 'Decision report', description: 'A calculated verdict with the reasoning, evidence and limits behind every rating.' },
]

const STEPS = [
  { number: '01', title: 'Add your style, if you like', description: 'Optional: preferred styles, favourite colours and Style DNA.' },
  { number: '02', title: 'Add your photos', description: 'Your photo and the garment: one photo, several views, or the items of an outfit.' },
  { number: '03', title: 'Select the occasion', description: `Office, college, weddings, interviews, dates and more: ${OCCASION_OPTIONS.length} occasions to search.` },
  { number: '04', title: 'Get your decision report', description: 'A calculated verdict with full reasoning, not a guess.' },
]

const DIMENSIONS = [
  { icon: CalendarCheck, label: 'Occasion' },
  { icon: Palette, label: 'Color Harmony' },
  { icon: Shirt, label: 'Formality' },
  { icon: CloudSun, label: 'Seasonality' },
  { icon: Sparkles, label: 'Style' },
  { icon: Heart, label: 'Style Preference Match' },
]

const navLink = 'focus-ring rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground'

export default function LandingPage() {
  return (
    <div className="min-h-screen overflow-x-clip bg-background">
      <header className="sticky top-0 z-50 border-b border-border/60 bg-background/80 backdrop-blur-xl">
        <div className="container flex h-16 items-center justify-between gap-4">
          <Link href="/" className="focus-ring flex items-baseline gap-2 rounded-lg" aria-label="Verdict home">
            <span className="font-display text-3xl text-foreground">Verdict</span>
            <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" />
          </Link>
          <nav className="hidden items-center gap-8 md:flex" aria-label="Primary">
            <a href="#features" className={navLink}>Features</a>
            <a href="#how-it-works" className={navLink}>How it works</a>
            <a href="#example-report" className={navLink}>Example Report</a>
          </nav>
          <Button asChild size="sm" className="focus-ring">
            <Link href="/dashboard">Open Dashboard</Link>
          </Button>
        </div>
      </header>

      {/* Hero: an editorial split. The copy sits in the page container; the photograph runs to the right edge of the screen, so a wide screen is filled by the image, not by empty margins. */}
      <section className="relative overflow-hidden border-b border-border/60">
        <div className="bg-ambient absolute inset-0 -z-10" aria-hidden="true" />
        <div className="container relative grid gap-12 py-16 sm:py-20 lg:min-h-[min(calc(100vh-4rem),56rem)] lg:grid-cols-2 lg:items-center lg:py-24">
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} className="relative z-10 flex flex-col justify-center lg:pr-8">
            <p className="eyebrow mb-6">Fashion decision assistant</p>
            <h1 className="font-display text-[clamp(3.25rem,7.2vw,7.25rem)] leading-[0.98] text-foreground">
              Know before <br />
              <em className="text-primary">you buy.</em>
            </h1>
            <p className="mt-7 max-w-lg text-lg leading-relaxed text-foreground/80">
              Upload a photo, upload the garment, pick an occasion. Verdict rates it across six dimensions and
              calculates one clear, explained recommendation, before you spend anything.
            </p>
            <div className="mt-10 flex flex-wrap items-center gap-3">
              <Button asChild size="lg" className="focus-ring group">
                <Link href="/dashboard">
                  Get Started <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="focus-ring">
                <a href="#how-it-works">See how it works</a>
              </Button>
            </div>
            <ul className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-muted-foreground">
              <li className="flex items-center gap-2"><ListChecks className="h-4 w-4 text-primary" aria-hidden="true" /> 6 evaluation dimensions</li>
              <li className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" /> Verdict is calculated, not guessed</li>
              <li className="flex items-center gap-2"><MessageSquareOff className="h-4 w-4 text-primary" aria-hidden="true" /> Not a chatbot</li>
            </ul>
          </motion.div>

          {/* Below `lg` the photograph is a card under the copy; from `lg` it fills the right half to the screen edge. */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.9, delay: 0.1 }}
            className="relative aspect-[4/5] max-h-[34rem] w-full overflow-hidden rounded-3xl border border-border sm:aspect-[16/11] lg:absolute lg:inset-y-0 lg:left-1/2 lg:right-[calc(50%-50vw)] lg:aspect-auto lg:max-h-none lg:w-auto lg:rounded-none lg:border-0 lg:border-l"
          >
            <Image src="https://images.unsplash.com/photo-1574015974293-817f0ebebb74" alt="A confident, minimal editorial fashion portrait" fill className="object-cover object-[50%_25%] grayscale-[15%]" priority sizes="(max-width: 1024px) 100vw, 50vw" />
            <div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/10 to-transparent lg:bg-gradient-to-r lg:from-background lg:via-background/20 lg:to-transparent" aria-hidden="true" />
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.45 }}
              className="absolute bottom-5 left-5 right-5 max-w-xs rounded-2xl border border-border bg-card/90 p-5 shadow-lift backdrop-blur-md sm:bottom-8 sm:left-8 lg:bottom-12 lg:left-auto lg:right-12"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="font-display text-xl text-verdict-high">Highly Recommended</span>
                <span className="rounded-full border border-dashed border-border px-2 py-0.5 text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">Example</span>
              </div>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                <div className="h-full w-[94%] rounded-full bg-verdict-high" />
              </div>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Calculated from six ratings by one fixed formula.</p>
            </motion.div>
          </motion.div>
        </div>
      </section>

      {/* Value props */}
      <section className="border-b border-border bg-card/30">
        <motion.div variants={staggerContainer} initial="hidden" whileInView="visible" viewport={viewportOnce} className="container grid gap-x-10 gap-y-8 py-14 sm:grid-cols-2 lg:grid-cols-4">
          {VALUE_PROPS.map((item) => (
            <motion.div variants={fadeUp} key={item.title} className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary">
                <item.icon className="h-5 w-5 text-primary" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-medium text-foreground">{item.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{item.description}</p>
              </div>
            </motion.div>
          ))}
        </motion.div>
      </section>

      {/* Features */}
      <section id="features" className="container scroll-mt-20 py-20 lg:py-28">
        <motion.div variants={fadeUp} initial="hidden" whileInView="visible" viewport={viewportOnce} className="grid gap-6 lg:grid-cols-2 lg:items-end">
          <div>
            <p className="eyebrow">Features</p>
            <h2 className="mt-3 font-display text-4xl sm:text-5xl lg:text-6xl">A decision engine, not a chatbot</h2>
          </div>
          <p className="max-w-lg text-lg leading-relaxed text-muted-foreground lg:justify-self-end">Every report is built from a structured evaluation, not a freeform conversation.</p>
        </motion.div>
        <motion.div variants={staggerContainer} initial="hidden" whileInView="visible" viewport={viewportOnce} className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f, index) => (
            <motion.div key={f.title} variants={fadeUp} className="card-hover surface flex flex-col p-7">
              <div className="flex items-center justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-secondary">
                  <f.icon className="h-5 w-5 text-primary" aria-hidden="true" />
                </div>
                <span className="font-display text-2xl text-muted-foreground/70" aria-hidden="true">0{index + 1}</span>
              </div>
              <h3 className="mt-8 font-display text-2xl text-foreground">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.description}</p>
            </motion.div>
          ))}
        </motion.div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="scroll-mt-16 border-y border-border bg-card/30 py-20 lg:py-28">
        <div className="container grid gap-14 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="eyebrow">Four steps</p>
            <motion.h2 variants={fadeUp} initial="hidden" whileInView="visible" viewport={viewportOnce} className="mt-3 font-display text-4xl sm:text-5xl lg:text-6xl">How it works</motion.h2>
            <motion.ol variants={staggerContainer} initial="hidden" whileInView="visible" viewport={viewportOnce} className="mt-10 divide-y divide-border border-y border-border">
              {STEPS.map((step) => (
                <motion.li key={step.number} variants={fadeUp} className="flex gap-6 py-6">
                  <span className="w-10 shrink-0 font-display text-3xl leading-none text-primary">{step.number}</span>
                  <div>
                    <h3 className="font-medium text-foreground">{step.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{step.description}</p>
                  </div>
                </motion.li>
              ))}
            </motion.ol>
          </div>
          <motion.div variants={fadeIn} initial="hidden" whileInView="visible" viewport={viewportOnce} className="relative aspect-[4/5] max-h-[40rem] overflow-hidden rounded-3xl border border-border sm:aspect-square lg:aspect-[4/5]">
            <Image src="https://images.unsplash.com/photo-1497997092403-f091fcf5b6c4" alt="Close-up editorial garment detail" fill className="object-cover" sizes="(max-width: 1024px) 100vw, 50vw" />
            <div className="absolute inset-0 bg-gradient-to-t from-background/80 via-transparent to-transparent" aria-hidden="true" />
          </motion.div>
        </div>
      </section>

      {/* Example report preview */}
      <section id="example-report" className="container scroll-mt-20 py-20 lg:py-28">
        <div className="grid gap-14 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center">
          <motion.div variants={fadeUp} initial="hidden" whileInView="visible" viewport={viewportOnce}>
            <p className="eyebrow">Example report</p>
            <h2 className="mt-3 font-display text-4xl sm:text-5xl lg:text-6xl">See exactly how a decision is made</h2>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-muted-foreground">
              Every report shows the rating, the reason, and the confidence behind it, dimension by dimension.
              The overall verdict is calculated from a fixed weighted formula, never invented after the fact.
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

      {/* Dimensions preview */}
      <section className="border-t border-border py-20 lg:py-28">
        <motion.div variants={fadeUp} initial="hidden" whileInView="visible" viewport={viewportOnce} className="container mx-auto mb-12 max-w-3xl text-center">
          <h2 className="font-display text-4xl sm:text-5xl lg:text-6xl">Six dimensions. One calculated verdict.</h2>
          <p className="mt-5 text-lg text-muted-foreground">The AI rates each dimension. The verdict is then calculated from those ratings by a fixed, weighted formula, never invented after the fact.</p>
        </motion.div>
        <motion.ul variants={staggerContainer} initial="hidden" whileInView="visible" viewport={viewportOnce} className="container flex flex-wrap items-center justify-center gap-3">
          {DIMENSIONS.map((d) => (
            <motion.li key={d.label} variants={fadeUp} className="flex items-center gap-2 rounded-full border border-border bg-card px-5 py-2.5">
              <d.icon className="h-4 w-4 text-primary" aria-hidden="true" />
              <span className="text-sm text-foreground">{d.label}</span>
            </motion.li>
          ))}
        </motion.ul>
      </section>

      {/* CTA */}
      <section className="container pb-20 lg:pb-28">
        <motion.div variants={fadeUp} initial="hidden" whileInView="visible" viewport={viewportOnce} className="surface relative overflow-hidden px-6 py-16 text-center sm:px-8 lg:py-20">
          <div className="bg-ambient absolute inset-0" aria-hidden="true" />
          <h2 className="relative font-display text-4xl sm:text-5xl lg:text-6xl">Ready to shop with confidence?</h2>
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
