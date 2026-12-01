'use client'

import { Component, type ReactNode } from 'react'
import { CircleSlash } from 'lucide-react'

interface ReportSectionBoundaryProps {
  /** What the section is called, for the replacement note. */
  name: string
  children: ReactNode
}

/**
 * Contains a failure in ONE optional part of the decision report.
 *
 * The response is validated before the report is shown
 * (lib/services/analysisResponseValidation.ts), so this should never be
 * reached. It is a narrow second line of defence for advisory sections only:
 * observations, limitations, occasion context, outfit notes, rating evidence
 * and the Shopping Advisor. The verdict, the score and the six ratings are
 * deliberately NOT wrapped: if they cannot be shown, the page must fail
 * visibly rather than present a report without them.
 *
 * The error is not logged or sent anywhere: it can contain result text.
 */
export default class ReportSectionBoundary extends Component<ReportSectionBoundaryProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    // Intentionally empty: nothing about the failure is logged (see above).
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="note" data-testid="report-section-failed" className="surface-quiet flex items-start gap-3 p-5 text-sm leading-relaxed text-muted-foreground">
        <CircleSlash className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <span className="font-medium text-foreground">{this.props.name} could not be shown for this analysis.</span> The verdict and the six ratings do not depend on it.
        </p>
      </div>
    )
  }
}
