import type { CompleteAnalysisResult } from '@/types/schema'
import { computeVerdict } from '@/lib/services/analysisService'

/**
 * One complete analysis per verdict band, for layout tests and screenshots.
 *
 * Each body is internally consistent: the band and score are calculated by the
 * application's own computeVerdict from the six ratings (never typed in), and
 * the reasons, things to consider and next step describe those ratings. A test
 * that needs a band uses one of these instead of overriding the band or score
 * of a fixture, which would show, for example, "Not Recommended" above six
 * Excellent ratings: a report the application can never produce.
 *
 * The Highly Recommended band describes the navy blazer that the base fixture
 * observed. The other bands describe a different garment, so the base
 * fixture's observations and evidence would no longer match; they are
 * reported as unavailable, a state the server itself sends.
 */

type Band = CompleteAnalysisResult['overall_recommendation']
type Rated = 'Excellent' | 'Good' | 'Fair' | 'Poor'
type Dimension = { rating: Rated; reason: string; confidence: 'High' | 'Medium' | 'Low' }
type BandDimensions = Record<'occasion' | 'color' | 'formality' | 'seasonality' | 'style' | 'style_preference_match', Dimension>

const LABELS: Record<keyof BandDimensions, string> = {
  occasion: 'Occasion compatibility',
  color: 'Color harmony',
  formality: 'Formality',
  seasonality: 'Seasonality',
  style: 'Style consistency',
  style_preference_match: 'Style preference match',
}

const BANDS: Record<Band, { observedGarment: boolean; nextStep: string; dimensions: BandDimensions }> = {
  // 4.9: the base fixture's own ratings for the navy blazer it observed.
  'Highly Recommended': {
    observedGarment: true,
    nextStep: 'You can move forward with this purchase with confidence.',
    dimensions: {
      occasion: { rating: 'Excellent', confidence: 'High', reason: 'The structured blazer fits what a corporate interview usually expects.' },
      color: { rating: 'Excellent', confidence: 'Medium', reason: 'Navy with a white trim reads as calm and professional, though the lighting leaves the exact tone uncertain.' },
      formality: { rating: 'Excellent', confidence: 'High', reason: 'Clean tailoring and a notched lapel sit at the business formal end of the range.' },
      seasonality: { rating: 'Good', confidence: 'Medium', reason: 'The lined, structured cut works indoors for most of the year.' },
      style: { rating: 'Good', confidence: 'High', reason: 'The clean cut is consistent across the whole piece.' },
      style_preference_match: { rating: 'Excellent', confidence: 'High', reason: 'It matches the classic, minimalist styles and the navy you said you like.' },
    },
  },
  // 4.1
  Recommended: {
    observedGarment: false,
    nextStep: 'A sound choice for the interview; check the fit of the shoulders in person before you buy.',
    dimensions: {
      occasion: { rating: 'Good', confidence: 'High', reason: 'A charcoal blazer suits an interview, though the soft shoulders read slightly less sharp.' },
      color: { rating: 'Good', confidence: 'Medium', reason: 'Charcoal is calm and professional and works with most shirts.' },
      formality: { rating: 'Good', confidence: 'High', reason: 'The unstructured cut sits at the lower end of business formal.' },
      seasonality: { rating: 'Excellent', confidence: 'High', reason: 'A mid-weight wool blend suits an indoor interview in any season.' },
      style: { rating: 'Good', confidence: 'High', reason: 'The relaxed tailoring is consistent across the piece.' },
      style_preference_match: { rating: 'Good', confidence: 'High', reason: 'It is close to the classic style you said you prefer, a little more relaxed.' },
    },
  },
  // 3.1
  'Consider Alternatives': {
    observedGarment: false,
    nextStep: 'Compare this with a few alternatives before purchasing.',
    dimensions: {
      occasion: { rating: 'Fair', confidence: 'High', reason: 'A corduroy blazer is acceptable at an interview, but its texture reads as relaxed.' },
      color: { rating: 'Poor', confidence: 'Medium', reason: 'The bright mustard shade draws attention in a conservative setting.' },
      formality: { rating: 'Good', confidence: 'High', reason: 'It is still a tailored jacket with a notched lapel.' },
      seasonality: { rating: 'Fair', confidence: 'Medium', reason: 'Heavy corduroy is warm for a summer interview.' },
      style: { rating: 'Fair', confidence: 'High', reason: 'The relaxed texture and the tailored cut pull in different directions.' },
      style_preference_match: { rating: 'Fair', confidence: 'High', reason: 'It is more relaxed than the classic style you said you prefer.' },
    },
  },
  // 2.3
  'Not Recommended': {
    observedGarment: false,
    nextStep: 'Consider choosing a different garment for this occasion.',
    dimensions: {
      occasion: { rating: 'Poor', confidence: 'High', reason: 'A distressed denim jacket falls well short of what a corporate interview expects.' },
      color: { rating: 'Poor', confidence: 'Medium', reason: 'The faded wash looks worn rather than polished.' },
      formality: { rating: 'Poor', confidence: 'High', reason: 'This reads as casual streetwear, well below business formal.' },
      seasonality: { rating: 'Fair', confidence: 'Medium', reason: 'The weight is reasonable for the season, which is the only part that fits.' },
      style: { rating: 'Poor', confidence: 'High', reason: 'The distressed finish clashes with a tidy, conservative look.' },
      style_preference_match: { rating: 'Fair', confidence: 'High', reason: 'It fits the relaxed side of your preferences, not the classic side.' },
    },
  },
}

/** The base body with its ratings, verdict, notes and next step replaced by one band's consistent set. */
export function bandScenarioBody(base: CompleteAnalysisResult, band: Band): CompleteAnalysisResult {
  const spec = BANDS[band]
  const dimensions = spec.dimensions as unknown as CompleteAnalysisResult['dimensions']
  const verdict = computeVerdict(dimensions)
  if (verdict.overall_recommendation !== band) throw new Error(`the ${band} ratings calculate to ${verdict.overall_recommendation} ${verdict.verdict_score}`)
  const weak = (Object.keys(spec.dimensions) as (keyof BandDimensions)[]).filter((key) => ['Fair', 'Poor'].includes(spec.dimensions[key].rating))
  const body: CompleteAnalysisResult = {
    ...base,
    dimensions,
    things_to_consider: weak.length ? weak.map((key) => `${LABELS[key]}: ${spec.dimensions[key].reason}`) : ['No major conflicts were identified across the evaluated dimensions.'],
    next_step: spec.nextStep,
    ...verdict,
  }
  if (!spec.observedGarment) {
    if ('observations' in base) Object.assign(body, { observations: { availability: 'unavailable', images: [] } })
    if ('evidence' in base) Object.assign(body, { evidence: { availability: 'unavailable', dimensions: {} } })
    if ('consistency' in base) Object.assign(body, { consistency: { flags: [] } })
  }
  return body
}

export const VERDICT_BANDS = Object.keys(BANDS) as Band[]
