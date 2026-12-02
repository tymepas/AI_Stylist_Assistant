'use client'

import type { ReactNode } from 'react'
import * as AlertDialog from '@radix-ui/react-alert-dialog'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface ConfirmDialogProps {
  /** The control that opens the dialog. */
  trigger: ReactNode
  title: string
  description: string
  confirmLabel: string
  onConfirm: () => void
}

/**
 * Confirmation before something that cannot be undone, such as deleting saved
 * summaries. Radix AlertDialog traps focus, starts on Cancel, and closes on
 * Escape, which cancels.
 */
export default function ConfirmDialog({ trigger, title, description, confirmLabel, onConfirm }: ConfirmDialogProps) {
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger asChild>{trigger}</AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="animate-fade-in fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
        {/*
          Centred with inset-0 + m-auto + h-fit, not with translate(-50%, -50%): animate-rise animates
          `transform` and keeps its last frame (fill-mode both), which replaced the centring transform and
          left the dialog's top-left corner at the middle of the screen, half off a phone's edge.
          max-h and overflow-y-auto keep both buttons reachable on a short screen.
        */}
        <AlertDialog.Content className="animate-rise fixed inset-0 z-50 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md overflow-y-auto rounded-2xl border border-border bg-popover p-6 shadow-lift focus:outline-none">
          <AlertDialog.Title className="font-display text-2xl text-foreground">{title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</AlertDialog.Description>
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialog.Cancel className={cn(buttonVariants({ variant: 'outline' }), 'focus-ring')}>Cancel</AlertDialog.Cancel>
            <AlertDialog.Action className={cn(buttonVariants({ variant: 'destructive' }), 'focus-ring')} onClick={onConfirm}>
              {confirmLabel}
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
