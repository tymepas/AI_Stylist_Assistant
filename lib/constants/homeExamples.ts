import { computeVerdict } from '@/lib/services/analysisService'
import type { Dimensions, Rating } from '@/types/schema'

/**
 * Illustrative examples for the homepage. They are not anyone's result, and
 * every place that shows them labels them "Example".
 *
 * Their verdict and score are not typed in by hand: they are calculated with
 * the application's own `computeVerdict`, from the example ratings, so an
 * example can never show a score or band the formula would not produce.
 * Confidence and explanations are fixed example text.
 */

function dimension(rating: Rating, reason: string, confidence: 'High' | 'Medium' | 'Low' = 'High') {
  return { rating, reason, confidence }
}

/** The step-by-step demonstration: a navy blazer considered for a wedding. */
export const DEMO_EXAMPLE = {
  garment: 'Navy tailored blazer',
  occasion: 'Wedding Guest',
  dimensions: {
    occasion: dimension('Good', 'A tailored blazer suits most daytime weddings.'),
    formality: dimension('Excellent', 'Structured and polished, at the formal end of the range.'),
    style_preference_match: dimension('Good', 'Matches the classic style you said you like.'),
    color: dimension('Fair', 'Navy is safe; a richer colour would feel more celebratory.', 'Medium'),
    seasonality: dimension('Good', 'A mid-weight layer works for most of the year.'),
    style: dimension('Good', 'Clean and consistent across the whole piece.'),
  } satisfies Dimensions,
  /** A Shopping Advisor style direction: advice to explore, not a product or a price. */
  alternative: { title: 'Jewel-toned silk blazer', direction: 'Emerald or burgundy · softly structured', addresses: 'Improved Color Harmony' },
}

/** The static example report further down the homepage. */
export const REPORT_EXAMPLE = {
  occasion: 'Corporate Interview',
  dimensions: {
    occasion: dimension('Excellent', 'Conservative tailoring fits what an interview usually expects.'),
    formality: dimension('Excellent', 'Business formal, as the occasion asks.'),
    style_preference_match: dimension('Good', 'Close to the minimalist style you prefer.'),
    color: dimension('Good', 'Charcoal and white read calm and professional.', 'Medium'),
    seasonality: dimension('Good', 'Wool blend for most of the year.'),
    style: dimension('Excellent', 'Consistent, clean lines throughout.'),
  } satisfies Dimensions,
}

export const DEMO_VERDICT = computeVerdict(DEMO_EXAMPLE.dimensions)
export const REPORT_VERDICT = computeVerdict(REPORT_EXAMPLE.dimensions)
