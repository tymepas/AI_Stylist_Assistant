import { Camera } from 'lucide-react'
import type { GarmentMode } from '@/lib/constants/garmentModes'
import type { PhotoChecks } from '@/lib/constants/photoChecks'
import { PHOTO_EVIDENCE_CAVEAT, describePhotoEvidence } from '@/lib/services/photoEvidence'
import { cn } from '@/lib/utils'
import type { Observations } from '@/types/schema'

interface PhotoEvidenceProps {
  observations?: Observations
  photoChecks?: PhotoChecks
  garmentMode?: GarmentMode
}

/**
 * "Photo evidence" (R1): what is known about the garment photos, stated apart from the verdict.
 *
 * The verdict above it says how suitable the garment is on the ratings given. This note says how far the photos could
 * be checked, and by whom: brightness is measured by the application, every other limit is reported by the model.
 * It is advisory. It never changes a rating, the score or the band, and "no specific photo limitation" is not a
 * statement that the photos are good.
 *
 * Shown only for a result that carries photo checks. A result from before R1 has none and reads exactly as it did.
 */
export default function PhotoEvidence({ observations, photoChecks, garmentMode }: PhotoEvidenceProps) {
  const evidence = describePhotoEvidence({ garmentMode, observations, photoChecks })
  if (!evidence) return null
  const limited = evidence.basis !== 'none' || evidence.unmeasured.length > 0
  return (
    <div
      role="note"
      data-testid="photo-evidence"
      data-basis={evidence.basis}
      className={cn(
        'mt-6 flex max-w-2xl items-start gap-3 rounded-xl border p-4 text-sm leading-relaxed text-foreground/90',
        limited ? 'border-verdict-caution/30 bg-verdict-caution/[0.07]' : 'border-border bg-background/40'
      )}
    >
      <Camera className={cn('mt-0.5 h-4 w-4 shrink-0', limited ? 'text-verdict-caution' : 'text-muted-foreground')} aria-hidden="true" />
      <div className="min-w-0 space-y-1.5">
        <p className="font-medium text-foreground">Photo evidence</p>
        {evidence.lines.map((line) => (
          <p key={line} className="break-words">{line}</p>
        ))}
        <p className="text-xs leading-relaxed text-muted-foreground">{PHOTO_EVIDENCE_CAVEAT}</p>
      </div>
    </div>
  )
}
