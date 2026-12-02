import { ArrowUpRight, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getRetailSearchLinks } from '@/lib/services/retailSearchService'
import { cn } from '@/lib/utils'
import type { Dimensions, ShoppingRecommendation } from '@/types/schema'

interface ShoppingRecommendationCardProps {
  recommendation: ShoppingRecommendation
  occasion: string
  /** `wide` for a single suggestion, laid out across the section; `stacked` for a card in a grid. */
  layout?: 'wide' | 'stacked'
  className?: string
}

const OUTCOME_LABELS: Record<keyof Dimensions, string> = {
  occasion: 'Better Occasion Fit',
  color: 'Improved Color Harmony',
  formality: 'More Appropriate Formality',
  seasonality: 'Better Seasonal Alignment',
  style: 'Better Style Consistency',
  style_preference_match: 'Closer Style Preference Match',
}

/** The four qualitative match levels. A label, never a number: the advisor does not score. */
const MATCH_LABELS: Record<ShoppingRecommendation['match_level'], { label: string; className: string }> = {
  'Excellent Match': { label: 'Excellent match', className: 'border-primary/40 bg-primary/10 text-primary' },
  'Strong Match': { label: 'Strong match', className: 'border-primary/25 text-primary/90' },
  'Good Match': { label: 'Good match', className: 'border-border text-foreground/80' },
  'Possible Match': { label: 'Possible match', className: 'border-border/70 text-muted-foreground' },
}

const GARMENT_TYPE_LABELS: Record<ShoppingRecommendation['garment_type'], string> = {
  top: 'Top',
  bottom: 'Bottom',
  outerwear: 'Outerwear',
  dress: 'Dress',
  footwear: 'Footwear',
  accessory: 'Accessory',
  suiting: 'Suiting',
  traditional_wear: 'Traditional wear',
}

export default function ShoppingRecommendationCard({ recommendation, occasion, layout = 'stacked', className }: ShoppingRecommendationCardProps) {
  const retailerLinks = getRetailSearchLinks(recommendation, occasion)
  const match = MATCH_LABELS[recommendation.match_level]
  const wide = layout === 'wide'

  const identity = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="eyebrow">{GARMENT_TYPE_LABELS[recommendation.garment_type]}</p>
        <span className={cn('shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium', match.className)} aria-label={`Match level: ${match.label}`}>
          {match.label}
        </span>
      </div>
      <h4 className={cn('mt-3 font-display text-foreground', wide ? 'text-3xl' : 'text-2xl')}>{recommendation.title}</h4>
      <p className="mt-1.5 text-sm text-muted-foreground">{recommendation.color_direction} · {recommendation.style_direction}</p>

      <div className="mt-5">
        <p className="eyebrow">Why it is suggested</p>
        <p className="mt-1.5 max-w-prose text-[0.9375rem] leading-relaxed text-foreground/85">{recommendation.rationale}</p>
      </div>
    </>
  )

  const outcome = (
    <div className={wide ? '' : 'mt-5'}>
      <p className="eyebrow">Expected Outcome</p>
      <ul className="mt-2 space-y-1.5">
        {recommendation.addresses.map((dimension) => (
          <li key={dimension} className="flex items-center gap-2 text-sm text-foreground/90">
            <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            {OUTCOME_LABELS[dimension]}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">A direction to explore, not a guaranteed result.</p>
    </div>
  )

  const links = (
    <div className={cn('flex flex-wrap gap-2', wide ? 'pt-6' : 'mt-auto pt-6')} aria-label={`Retail search options for ${recommendation.title}`}>
      {retailerLinks.map((retailer) => (
        <Button key={retailer.id} asChild size="sm" variant="outline" className="focus-ring h-9 px-4">
          <a href={retailer.href} target="_blank" rel="noopener noreferrer" aria-label={`${retailer.label} for ${recommendation.title}`}>
            {retailer.label}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </Button>
      ))}
    </div>
  )

  if (wide) {
    // One suggestion: a single card across the section, its reasoning beside its outcome and links.
    return (
      <article className={cn('surface card-hover grid gap-8 p-6 sm:p-8 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]', className)}>
        <div className="min-w-0">{identity}</div>
        <div className="flex min-w-0 flex-col justify-between md:border-l md:border-border md:pl-8">
          {outcome}
          {links}
        </div>
      </article>
    )
  }

  return (
    <article className={cn('surface card-hover flex h-full min-w-0 flex-col p-6', className)}>
      {identity}
      {outcome}
      {links}
    </article>
  )
}
