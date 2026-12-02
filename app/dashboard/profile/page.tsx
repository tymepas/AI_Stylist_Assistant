'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { motion } from 'framer-motion'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import AIStyleProfileSection from '@/components/fashion/AIStyleProfileSection'
import { STYLE_OPTIONS, COLOR_OPTIONS, OCCASION_GROUPS } from '@/lib/constants/options'
import { getProfile, saveProfile, getProfileCompletion } from '@/lib/services/styleProfileService'
import { getProfile as getAIStyleProfile } from '@/lib/services/aiStyleProfileService'
import { cn } from '@/lib/utils'
import { fadeUp, staggerContainer } from '@/lib/motion'
import type { AIStyleProfile } from '@/types/schema'

export default function ProfilePage() {
  const [preferredStyles, setPreferredStyles] = useState<string[]>([])
  const [favoriteColors, setFavoriteColors] = useState<string[]>([])
  const [occasionPreferences, setOccasionPreferences] = useState<string[]>([])
  const [justSaved, setJustSaved] = useState(false)
  const [aiStyleProfile, setAIStyleProfile] = useState<AIStyleProfile | null>(null)

  const handleAIProfileChange = useCallback((profile: AIStyleProfile | null) => {
    setAIStyleProfile(profile)
  }, [])

  useEffect(() => {
    const existing = getProfile()
    if (existing) {
      setPreferredStyles(existing.preferredStyles ?? [])
      setFavoriteColors(existing.favoriteColors ?? [])
      setOccasionPreferences(existing.occasionPreferences ?? [])
    }
    setAIStyleProfile(getAIStyleProfile())
  }, [])

  const completion = getProfileCompletion({ preferredStyles, favoriteColors, occasionPreferences }, aiStyleProfile)

  function toggle(list: string[], setList: (value: string[]) => void, value: string) {
    setList(list.includes(value) ? list.filter((item) => item !== value) : [...list, value])
  }

  function handleSave() {
    // The browser can refuse to store anything (private browsing, blocked storage, a full quota). Say so instead of claiming success.
    if (!saveProfile({ preferredStyles, favoriteColors, occasionPreferences })) {
      toast.error('Your browser did not allow these preferences to be saved on this device.')
      return
    }
    toast.success('Style profile saved')
    setJustSaved(true)
    setTimeout(() => setJustSaved(false), 2000)
  }

  return (
    <motion.div variants={staggerContainer} initial="hidden" animate="visible" className="page-shell max-w-[1400px] space-y-10">
      <motion.div variants={fadeUp}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-4xl text-foreground sm:text-5xl">What you like to wear</h2>
            <p className="mt-3 max-w-xl leading-relaxed text-muted-foreground">Optional. Your preferences and Style DNA make one dimension, style preference match, more personal. An analysis works without them.</p>
          </div>
          <div className="flex w-52 flex-col gap-1.5">
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground"><span>Profile readiness</span><span>{completion.completedSections} of {completion.totalSections} ready</span></div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"><motion.div initial={{ width: 0 }} animate={{ width: `${completion.percent}%` }} transition={{ duration: 0.5, ease: 'easeOut' }} className="h-full rounded-full bg-primary" /></div>
          </div>
        </div>
      </motion.div>

      {/* Two columns on wide screens: Style DNA beside the preferences, each a readable width. */}
      <div className="grid gap-10 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] xl:gap-8">
      {/* Style DNA stays in view beside the longer list of preferences. */}
      <motion.div variants={fadeUp} className="min-w-0 space-y-4 xl:sticky xl:top-24 xl:self-start">
        <AIStyleProfileSection onProfileChange={handleAIProfileChange} />
        <p className="px-1 text-sm leading-relaxed text-muted-foreground">Both parts are optional and saved in this browser only. Style DNA keeps a text profile; the photo used to build it is not kept.</p>
      </motion.div>

      <div className="space-y-6">
      <motion.section variants={fadeUp} aria-labelledby="style-preferences-heading" className="min-w-0 space-y-6 border-t border-border pt-10 xl:border-t-0 xl:pt-0">
        <h3 id="style-preferences-heading" className="font-display text-4xl text-foreground">Style Preferences</h3>
        <div className="surface-quiet p-6">
          <h4 className="font-display text-2xl text-foreground">Preferred Style</h4>
          <p className="mt-1 text-sm text-muted-foreground">Select as many as apply.</p>
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Preferred style">
            {STYLE_OPTIONS.map((style) => {
              const active = preferredStyles.includes(style)
              return <motion.button key={style} type="button" whileTap={{ scale: 0.95 }} onClick={() => toggle(preferredStyles, setPreferredStyles, style)} aria-pressed={active} className={cn('focus-ring rounded-full border px-4 py-2 text-sm font-medium transition-all duration-200', active ? 'border-primary bg-primary/10 text-primary shadow-sm shadow-primary/10' : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground')}>{style}</motion.button>
            })}
          </div>
        </div>

        <div className="surface-quiet p-6">
          <h4 className="font-display text-2xl text-foreground">Favorite Colors</h4>
          <p className="mt-1 text-sm text-muted-foreground">Pick the tones you gravitate toward.</p>
          <div className="mt-4 flex flex-wrap gap-4" role="group" aria-label="Favorite colors">
            {COLOR_OPTIONS.map((color) => {
              const active = favoriteColors.includes(color.name)
              return <button key={color.name} type="button" onClick={() => toggle(favoriteColors, setFavoriteColors, color.name)} aria-pressed={active} aria-label={color.name} className="focus-ring flex flex-col items-center gap-1.5 rounded-xl"><motion.span whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.92 }} animate={{ scale: active ? 1.12 : 1 }} style={{ backgroundColor: color.hex }} className={cn('flex h-10 w-10 items-center justify-center rounded-full border-2 shadow-sm transition-colors', active ? 'border-primary ring-2 ring-primary/30' : 'border-border')}>{active && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 15 }}><Check className="h-4 w-4 text-white drop-shadow" aria-hidden="true" /></motion.span>}</motion.span><span className="text-xs text-muted-foreground">{color.name}</span></button>
            })}
          </div>
        </div>

        <div className="surface-quiet p-6">
          <h4 className="font-display text-2xl text-foreground">Occasion Preferences</h4>
          <p className="mt-1 text-sm text-muted-foreground">What do you usually shop for?</p>
          {/* Grouped as in the occasion picker, so the 32 occasions can be scanned by kind. */}
          <div className="mt-4 space-y-4" role="group" aria-label="Occasion preferences">
            {OCCASION_GROUPS.map((group) => (
              <div key={group.label}>
                <p className="eyebrow">{group.label}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {group.options.map((occasion) => {
                    const active = occasionPreferences.includes(occasion)
                    return <motion.button key={occasion} type="button" whileTap={{ scale: 0.95 }} onClick={() => toggle(occasionPreferences, setOccasionPreferences, occasion)} aria-pressed={active} className={cn('focus-ring rounded-full border px-4 py-2 text-sm font-medium transition-all duration-200', active ? 'border-primary bg-primary/10 text-primary shadow-sm shadow-primary/10' : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground')}>{occasion}</motion.button>
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </motion.section>

      <motion.div variants={fadeUp} className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Saved in this browser only.</p>
        <Button onClick={handleSave} size="lg" className="focus-ring relative overflow-hidden">
          {justSaved ? <motion.span initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-2"><Check className="h-4 w-4" aria-hidden="true" /> Saved</motion.span> : 'Save Style Profile'}
        </Button>
      </motion.div>
      </div>
      </div>
    </motion.div>
  )
}