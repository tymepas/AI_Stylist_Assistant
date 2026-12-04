'use client'

import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowRight, Check, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { clearProfile } from '@/lib/services/styleProfileService'

const PRIVACY = [
  'Your style preferences and Style DNA are saved in this browser, and sent along as context when you run an analysis.',
  'Photos stay on your device until you press Analyze or generate Style DNA.',
  'They are then sent to Verdict and to the AI provider for that one analysis.',
  'Verdict does not keep your photos afterwards, and full reports are not saved.',
  'No analysis summary is saved unless you save one yourself or turn on automatic saving. A summary keeps only the verdict, score, occasion, garment mode, six rating labels, the analysis source (mock example, OpenAI analysis or unknown), when it was saved and a random ID, in this browser.',
]

export default function SettingsPage() {
  function handleClear() {
    // This removes the style preferences only. Style DNA is a separate entry and is left as it is.
    if (!clearProfile()) {
      toast.error('Your browser did not allow the style preferences to be removed from this device.')
      return
    }
    toast.success('Style preferences cleared. Style DNA was not changed.')
  }

  return (
    <div className="page-shell max-w-[1320px] space-y-8">
      <div>
        <h2 className="font-display text-4xl text-foreground sm:text-5xl">Your data</h2>
        <p className="mt-3 max-w-xl leading-relaxed text-muted-foreground">What Verdict keeps, where it keeps it, and how to remove it.</p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <section aria-labelledby="privacy-heading" className="surface-quiet p-6 sm:p-8 lg:row-span-2">
        <h3 id="privacy-heading" className="font-display text-3xl text-foreground">Privacy</h3>
        <ul className="mt-5 space-y-3">
          {PRIVACY.map((item) => (
            <li key={item} className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground/90">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-verdict-high" aria-hidden="true" />
              {item}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="data-heading" className="surface-quiet p-6 sm:p-8">
        <h3 id="data-heading" className="font-display text-3xl text-foreground">Style profile</h3>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
          Your style preferences (preferred styles, favorite colors and occasions) are stored only in this browser. The button below removes them from this device.
        </p>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground" data-testid="style-dna-note">
          Style DNA is managed separately. Clearing your style preferences does not remove it: it stays stored in this browser until you delete it on the{' '}
          <Link href="/dashboard/profile" className="focus-ring rounded-sm font-medium text-primary hover:underline">Style profile page</Link>. No account exists, so nothing is kept on a server.
        </p>
        <Button variant="outline" className="focus-ring mt-5" onClick={handleClear}>
          <Trash2 className="h-4 w-4" aria-hidden="true" /> Clear Style Preferences
        </Button>
      </section>

      <section aria-labelledby="summaries-heading" className="surface-quiet p-6 sm:p-8">
        <h3 id="summaries-heading" className="font-display text-3xl text-foreground">Saved summaries</h3>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
          Optional. Automatic saving is off by default, and no analysis summary is saved unless you choose to. A summary keeps the verdict, score, occasion, garment mode, six rating labels, analysis source (mock example, OpenAI analysis or unknown), save time and a random ID of one decision in this browser. Photos and report text are never kept. Turn automatic saving on or off, and delete summaries, in History.
        </p>
        {/* h-auto and whitespace-normal let the label wrap inside the card at 320 px instead of overflowing it. */}
        <Button asChild variant="outline" className="focus-ring mt-5 h-auto min-h-10 max-w-full whitespace-normal py-2 text-left">
          <Link href="/dashboard/history">Manage saved summaries <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
        </Button>
      </section>

      <section aria-labelledby="about-heading" className="surface-quiet p-6 sm:p-8 lg:col-span-2">
        <h3 id="about-heading" className="font-display text-3xl text-foreground">About Verdict</h3>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          Verdict helps you decide whether a garment suits you, the occasion and your style before you buy it. The AI rates six dimensions; the app calculates the verdict from them with one fixed formula.
        </p>
      </section>
      </div>
    </div>
  )
}
