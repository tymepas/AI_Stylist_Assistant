import { GARMENT_MODE_LABELS, type GarmentMode } from '@/lib/constants/garmentModes'
import type { PhotoChecks } from '@/lib/constants/photoChecks'
import { labelOf, summarizeEvidence, type DimensionKey } from '@/lib/services/evidenceSummary'
import { measuredBrightnessSentence, measuredLowBrightness, photoNames } from '@/lib/services/photoEvidence'
import { LIMIT_LABELS, capitalise, photoName } from '@/lib/services/visualEvidenceDisplay'
import type { ConsistencyFlag, Dimensions, ImageLimitation, Observations, OverallRecommendation, RatingEvidence } from '@/types/schema'

/**
 * The report's summary text: "Things to consider" and the next step (Stage 3B-2).
 *
 * ADVISORY ONLY. This module writes two pieces of text from values that were
 * already validated: the six ratings, the verdict `computeVerdict` calculated,
 * the observations, the rating evidence and the consistency flags. It never
 * changes a rating, a confidence, the score or the band, and nothing it
 * returns is read by the verdict calculation. It adds no observation of its
 * own: a block that is absent (an older result) says nothing, a block that is
 * present but unavailable is reported as unavailable, and only what a block
 * states is repeated. Every sentence is fixed text; the only model-written
 * words are the rating reasons, quoted as before.
 *
 * WHAT COUNTS AS MATERIAL (a signal that qualifies a positive next step and
 * removes the "no significant concerns" line):
 * - the views of one garment are reported as different items, or as unclear;
 * - the observations block or the whole evidence block is unavailable;
 * - every garment photo is limited: it has an image limit (blur, crop,
 *   lighting, several items and so on; text in the photo is not a limit of the
 *   evidence), or its garment or colour was not clearly observed. One limited
 *   photo among several is not material: a deliberate detail crop is expected
 *   to be cropped, and the limitations section already lists it;
 * - occasion fit or formality is rated with Low model confidence, or formality
 *   could not be evaluated while the verdict is positive;
 * - the consistency flags `occasion_not_selected` or
 *   `confident_on_partial_evidence` were raised.
 *
 * STAGE 3B-4a WARNINGS (advisory; they never change a rating, the score or the band):
 * - `excellent_despite_image_limit` adds its rating to the photo-limits line,
 *   which always appears with it, because the flag needs every garment photo to
 *   be limited: under "Ratings limited by this" when the rating's own evidence
 *   cites the limit, otherwise under "Ratings potentially affected" (the rule
 *   infers a possible effect; it does not establish one). No separate line
 *   repeats it, and it never changes the next step (that photo-limits case
 *   already selects the limited-evidence next step).
 * - `person_photo_cited` adds one line naming the ratings whose evidence cites
 *   the personal photo where garment-photo evidence is expected. Under a
 *   positive band it qualifies the next step only where the band's own,
 *   unqualified sentence would otherwise be written (step 4h below); every
 *   earlier step keeps precedence.
 * Every result without these flags reads exactly as before.
 *
 * R1, MEASURED BRIGHTNESS (advisory; it never changes a rating, the score or the band):
 * - A garment photo whose brightness the APPLICATION measured as low (`photo_checks`, lib/images/photoBrightness.ts)
 *   counts as a limited photo, exactly as a photo with a model-reported limit does. So "every garment photo is
 *   limited" is true when each photo has a reported limit or a low measured brightness. The positive next step is
 *   then qualified: with the limited-evidence sentence when the model reported a limit for every photo, and with
 *   the measured-brightness sentence when the rule is met only through the measurement. The second states what was
 *   measured and does not assert that the evidence is limited: the measurement reads the brightness of the image,
 *   and a well-lit close-up of a dark garment is dark too. One dark photo among several is NOT material to the next step (another view
 *   or item may show what decides the ratings), in line with the rule for reported limits; it is named in its own
 *   line instead, and never as "the photos".
 * - It adds one line naming the affected photos, worded as a measurement, never as a model observation. Where the
 *   photo-limits line already says that lighting affects that photo, the measured line is left out: the
 *   two would say the same thing, and the report's photo-evidence section states both sources.
 * - AN OUTFIT IS DIFFERENT FROM VIEWS. Each outfit item has one photo and no other photo shows it, so a dark item
 *   photo is not made up for by the others. Under a positive band, one or more outfit items with a low measured
 *   brightness give a next step that names them: "...low brightness was measured for Item 2; check that item with a
 *   clearer photo before purchasing." It names only the affected items and never says that all photos are limited.
 *   When every item is limited it stands where "every photo limited" stands (4d). When only some are, it replaces
 *   nothing but the band's own positive sentence (4h): every earlier step keeps precedence, including a reported
 *   limit on every photo, an uncertain or Fair key rating and the personal-photo warning. Reported limits on single
 *   outfit items are unchanged: they still do not qualify the next step.
 * - It names no rating as affected: brightness alone does not show which ratings rest on what could not be seen.
 * - A measurement that is unavailable or not low adds nothing here. A result without photo checks reads as before.
 *
 * THE POSITIVE NEXT STEPS describe what the ratings indicate. They make no claim about how well the photos
 * supported the assessment: that is stated separately (the photo-evidence section and the lines above).
 *
 * NOT MATERIAL, and why: partial evidence on its own (seasonality is partial
 * whenever no season is stated, so it carries no meaning); Low confidence on a
 * dimension other than occasion fit and formality (the note next to the verdict
 * already states it); `colour_not_observed` (shown beside the rating it
 * concerns; every recorded occurrence was a preference colour, not a garment
 * claim, so it is too unreliable to qualify a verdict).
 *
 * PRECEDENCE of the next step, first match wins:
 * 1. nothing weighted could be rated: not enough information;
 * 2. Not Recommended: the band's own sentence, never softened; an explicit
 *    different-garment conflict is added after it;
 * 3. Consider Alternatives: the band's own sentence, never softened, with the
 *    one most relevant reason for caution (see below);
 * 4. a positive band (Highly Recommended, Recommended):
 *    a. the views are reported as different garments;
 *    b. it is unclear whether the views show one garment;
 *    c. the observations or the evidence are unavailable;
 *    d. every photo is limited (by reported limits: limited evidence; only with the R1 measurement: low measured brightness);
 *    e. a key rating is uncertain, missing or flagged;
 *    f. occasion fit or formality is Fair;
 *    g. a rating's evidence cites the personal photo (`person_photo_cited`,
 *       Stage 3B-4a): check that assessment against the garment photo;
 *    h. an outfit with one or more items of low measured brightness (R1): check those items;
 *    i. otherwise the band's own positive sentence.
 *
 * THE REASON FOR CAUTION under Consider Alternatives, first match wins:
 * a. the views are reported as different garments: the band's sentence, then
 *    the conflict, worded as suspected. No rating is named, because it is not
 *    certain which garment the ratings describe;
 * b. occasion fit could not be evaluated, or occasion fit or formality is rated
 *    Poor or Fair: those ratings, worst first, before the band's sentence;
 * c. otherwise the weighted ratings rated Poor, or failing that Fair;
 * d. otherwise the band's sentence alone.
 * A rating is stated as given ("is rated Poor"), with "low model confidence"
 * when the model said so; a rating that is missing is stated as not evaluated,
 * never as poor; a conflict is stated as apparent. Nothing is said about why a
 * rating is what it is: a photo limit is never named as the cause of a rating.
 *
 * ORDER of "Things to consider": not enough information; the views conflict;
 * the ratings that are Fair, Poor or Unable to Evaluate, as before; unavailable
 * blocks; photo limits and the ratings that cite them; several items in one
 * photo; then the smaller notes (Low confidence on a key rating, flagged
 * explanations, evidence missing for some ratings). When none applies, one
 * restrained line says that no significant concerns were identified.
 */

/** The dimension names used in the rating lines since the first release. Kept, so those lines read as they always did. */
const RATING_LINE_LABELS: Record<DimensionKey, string> = {
  occasion: 'Occasion compatibility',
  color: 'Color harmony',
  formality: 'Formality',
  seasonality: 'Seasonality',
  style: 'Style consistency',
  style_preference_match: 'Style preference match',
}

const CORE_DIMENSIONS: readonly DimensionKey[] = ['occasion', 'formality']
const POSITIVE_BANDS: readonly OverallRecommendation[] = ['Highly Recommended', 'Recommended']

const OUTFIT_MODE = `"${GARMENT_MODE_LABELS.outfit_items.title}"`

/** Every next step the application can write for a complete result. Fixed text. */
export const NEXT_STEP_SENTENCES = {
  highly_recommended: 'The ratings indicate a strong fit for this occasion.',
  recommended: 'The ratings indicate a good fit for this occasion; review the considerations before deciding.',
  consider_alternatives: 'Compare this with a few alternatives before purchasing.',
  not_recommended: 'Consider choosing a different garment for this occasion.',
  not_enough_information: 'There was not enough information to make a meaningful purchase recommendation. Clearer photos of the garment will give a real answer.',
  views_different: `These photos appear to show different garments, so this verdict may not describe the one you intend to buy. Upload views of one garment, or use ${OUTFIT_MODE}.`,
  views_different_note: 'The photos appear to show different garments, so this verdict may not describe the one you intend to buy.',
  views_unclear: 'It is unclear whether these photos show the same garment; check the views before relying on this verdict.',
  details_unavailable: 'The photo details behind these ratings are unavailable, so treat this verdict as provisional and check the considerations before deciding.',
  limited_photo_evidence: 'The ratings are positive, but they rest on limited photo evidence; check the garment with clearer photos before purchasing.',
  low_measured_brightness: 'The ratings are positive, but low photo brightness was measured; check the garment with a clearer photo before purchasing.',
  check_ratings: 'Some ratings need a closer look; check the considerations before deciding.',
  with_care: 'Works for this occasion with care; check the considerations first.',
  check_garment_photo: 'Some assessments cite your personal photo where garment-specific evidence is expected; check them against the garment photo before deciding.',
} as const

/** `low_brightness_items` (R1, outfit only) has no fixed sentence: it names the affected items (`outfitBrightnessStep`). */
export type NextStepKind = keyof typeof NEXT_STEP_SENTENCES | 'low_brightness_items'

/** The next step for an outfit whose named items have a low measured brightness. Fixed wording; only the item numbers vary. */
export function outfitBrightnessStep(items: readonly number[]): string {
  const several = items.length > 1
  return `The ratings are positive, but low brightness was measured for ${capitalise(photoNames('outfit_items', items))}; check ${several ? 'those items with clearer photos' : 'that item with a clearer photo'} before purchasing.`
}

/** The one line shown when nothing needs considering. Restrained: it speaks only of the assessment that was available. */
export const NO_SIGNIFICANT_CONCERNS = 'No significant concerns were identified in the available assessment.'

const BAND_SENTENCE: Record<OverallRecommendation, NextStepKind> = {
  'Highly Recommended': 'highly_recommended',
  Recommended: 'recommended',
  'Consider Alternatives': 'consider_alternatives',
  'Not Recommended': 'not_recommended',
}

export interface ReportSummaryInput {
  dimensions: Dimensions
  /** The band `computeVerdict` calculated. Read to choose wording; never recalculated here. */
  overall_recommendation: OverallRecommendation
  garmentMode?: GarmentMode
  /** Validated observations. Absent in older results: then nothing is said about them. */
  observations?: Observations
  /** Validated rating evidence. Absent in older results: then nothing is said about it. */
  evidence?: RatingEvidence
  /** The consistency flags already raised for this result. */
  flags?: readonly ConsistencyFlag[]
  /**
   * Stage 3C-1: garment images the model marked `several_items` in an observation block that was refused
   * only because such a photo was described inconsistently. Read only while the observations are
   * unavailable, and only for a several-items line worded as a possibility; the block itself is never read here.
   */
  severalItemsDeclaredIn?: readonly number[]
  /**
   * R1: what the application measured about the garment photos. Application-derived, not a model observation.
   * Read for the limited-photo rule and one line of text; never for a rating, the score or the band.
   */
  photoChecks?: PhotoChecks
}

/** What the validated result data says, reduced to the signals the summary reads. Exported for tests. */
export interface SummarySignals {
  /** No weighted dimension could be rated. */
  allUnrated: boolean
  /** `different`: the views are reported as different items. `unclear`: reported as unclear. Views of one garment only. */
  viewsConflict: 'different' | 'unclear' | null
  /** The block is present and says it is unavailable. An absent block is `false`: nothing is known about it. */
  observationsUnavailable: boolean
  evidenceUnavailable: boolean
  /** Dimensions whose evidence did not pass validation while other dimensions' did. */
  evidenceMissingFor: DimensionKey[]
  /** Every garment photo is limited: by a limit the model reported, or by a low measured brightness (see the module comment). */
  everyPhotoLimited: boolean
  /** Every garment photo has a limit the MODEL reported: the rule as it was before R1. Chooses the wording of the next step. */
  everyPhotoReportedLimited: boolean
  /** R1: garment photos whose measured brightness is low and that the photo-limits line does not already cover. */
  measuredLowBrightness: number[]
  /** R1, outfit mode only: every item whose measured brightness is low. Empty in the other modes. Names the items in the next step. */
  outfitItemsMeasuredLow: number[]
  /** What limits the photos, in fixed words, when every photo is limited. */
  photoLimits: string[]
  /** Rated dimensions whose own evidence cites one of those image limits. Several items in one photo is reported apart. */
  ratingsCitingLimits: DimensionKey[]
  /** Excellent ratings flagged `excellent_despite_image_limit` whose evidence does not cite the limit (Stage 3B-4a). */
  ratingsPotentiallyAffected: DimensionKey[]
  /** Photos reported to show several items, from validated observations. */
  severalItemsIn: number[]
  /**
   * Photos the model marked `several_items` in an observation block that was refused (Stage 3C-1). Kept apart from
   * `severalItemsIn`: this is a statement recovered from a refused block, so its line is worded as a possibility.
   */
  severalItemsDeclaredIn: number[]
  /** Occasion fit or formality, rated with Low model confidence. */
  lowConfidenceCore: DimensionKey[]
  /** Formality could not be evaluated. (Occasion fit that could not be evaluated caps the verdict below a positive band.) */
  formalityUnrated: boolean
  /** Occasion fit or formality rated Fair. */
  coreFair: DimensionKey[]
  /** Flags that qualify the summary: every code except `colour_not_observed` and the two Stage 3B-4a warnings. */
  explanationFlags: ConsistencyFlag[]
  /** Excellent ratings made while every garment photo reports a limit that can hide what decides them (Stage 3B-4a). */
  excellentDespiteLimit: DimensionKey[]
  /** Ratings other than colour harmony whose evidence cites the personal photo (Stage 3B-4a). */
  personPhotoCited: DimensionKey[]
}

/** The Stage 3B-4a warnings: shown, but never an input to the next step (see the module comment). */
const ADVISORY_ONLY_FLAGS: ReadonlySet<ConsistencyFlag['code']> = new Set(['excellent_despite_image_limit', 'person_photo_cited'])

function joinLabels(keys: readonly DimensionKey[]): string {
  const labels = keys.map((key) => labelOf(key).toLowerCase())
  if (labels.length <= 1) return labels.join('')
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
}

/** Limits that say the evidence is thinner. Text in a photo does not; several items are reported in their own line. */
function evidenceLimits(limits: readonly ImageLimitation[]): ImageLimitation[] {
  return limits.filter((limit) => limit !== 'image_text' && limit !== 'several_items')
}

/** Image numbers 1 to 3, each once, in order. Anything else in the list is dropped, so a malformed value adds no line. */
function declaredImages(values: readonly number[] | undefined): number[] {
  if (!Array.isArray(values)) return []
  return [...new Set(values.filter((value) => Number.isInteger(value) && value >= 1 && value <= 3))].sort((a, b) => a - b)
}

export function summarySignals({ dimensions, garmentMode, observations, evidence, flags = [], severalItemsDeclaredIn, photoChecks }: ReportSummaryInput): SummarySignals {
  const rated = summarizeEvidence(dimensions)
  const available = observations?.availability === 'available' && Array.isArray(observations.images) ? observations : undefined
  const images = available?.images ?? []

  const views = garmentMode === 'same_garment_views' ? available?.views : undefined
  const viewsConflict = !views ? null : views.same_garment === 'no' || views.differences?.includes('different_item') ? 'different' : views.same_garment === 'unclear' ? 'unclear' : null

  const limited = images.filter((entry) => entry.limits.some((limit) => limit !== 'image_text') || entry.identification !== 'observed' || entry.colour_status !== 'observed')
  // R1: a low measured brightness limits a photo as a reported limit does. Without photo checks this is the rule as it was.
  const measuredLow = measuredLowBrightness(photoChecks)
  const photoNumbers = [...new Set([...images.map((entry) => entry.image), ...(photoChecks?.garment_images ?? []).map((entry) => entry.image)])]
  const everyPhotoLimited = photoNumbers.length > 0 && photoNumbers.every((image) => limited.some((entry) => entry.image === image) || measuredLow.includes(image))
  const photoLimits: string[] = []
  if (everyPhotoLimited) {
    for (const entry of images) {
      // One garment photo needs no name; views and outfit items are named, as in the limitations section.
      const where = images.length > 1 ? ` (${photoName(garmentMode, entry.image)})` : ''
      for (const limit of evidenceLimits(entry.limits)) photoLimits.push(`${LIMIT_LABELS[limit].toLowerCase()}${where}`)
      if (entry.identification === 'uncertain') photoLimits.push(`garment not clearly identified${where}`)
      if (entry.identification === 'not_visible') photoLimits.push(`garment not identified${where}`)
      if (entry.colour_status === 'uncertain' && !entry.limits.includes('lighting')) photoLimits.push(`colour uncertain${where}`)
      if (entry.colour_status === 'not_visible') photoLimits.push(`colour not visible${where}`)
    }
  }

  const keys = Object.keys(dimensions) as DimensionKey[]
  const usableEvidence = evidence && evidence.availability !== 'unavailable' ? evidence : undefined
  const citesLimit = (key: DimensionKey) =>
    (usableEvidence?.dimensions[key]?.cites ?? []).some((cite) => {
      const match = /^g([1-3])\.([a-z_]+)$/.exec(cite)
      const limits = match ? evidenceLimits(images.find((entry) => entry.image === Number(match[1]))?.limits ?? []) : []
      return Boolean(match && limits.includes(match[2] as ImageLimitation))
    })

  // A measured photo is left out of its own line only where the photo-limits line already speaks of its lighting.
  const lightingReported = (image: number) => images.some((entry) => entry.image === image && entry.limits.includes('lighting'))
  const measuredNotCovered = measuredLow.filter((image) => !(everyPhotoLimited && lightingReported(image)))

  const flaggedKeys = (code: ConsistencyFlag['code']) => keys.filter((key) => flags.some((flag) => flag.code === code && flag.dimension === key))
  const excellentDespiteLimit = flaggedKeys('excellent_despite_image_limit')

  return {
    allUnrated: rated.level === 'insufficient',
    viewsConflict,
    observationsUnavailable: observations !== undefined && observations.availability !== 'available',
    evidenceUnavailable: evidence !== undefined && evidence.availability === 'unavailable',
    evidenceMissingFor: evidence?.availability === 'partial' ? keys.filter((key) => !evidence.dimensions[key]) : [],
    everyPhotoLimited,
    everyPhotoReportedLimited: images.length > 0 && limited.length === images.length,
    measuredLowBrightness: measuredNotCovered,
    outfitItemsMeasuredLow: garmentMode === 'outfit_items' ? measuredLow : [],
    photoLimits: [...new Set(photoLimits)],
    ratingsCitingLimits: everyPhotoLimited ? keys.filter((key) => dimensions[key].rating !== 'Unable to Evaluate' && citesLimit(key)) : [],
    ratingsPotentiallyAffected: everyPhotoLimited ? excellentDespiteLimit.filter((key) => !citesLimit(key)) : [],
    severalItemsIn: images.filter((entry) => entry.limits.includes('several_items')).map((entry) => entry.image),
    // Only while the observations are present and unavailable (Stage 3C-1); an absent block says nothing, as before.
    severalItemsDeclaredIn: observations !== undefined && observations.availability !== 'available' ? declaredImages(severalItemsDeclaredIn) : [],
    lowConfidenceCore: rated.lowConfidence.filter((key) => CORE_DIMENSIONS.includes(key)),
    formalityUnrated: dimensions.formality.rating === 'Unable to Evaluate',
    coreFair: CORE_DIMENSIONS.filter((key) => dimensions[key].rating === 'Fair'),
    explanationFlags: flags.filter((flag) => flag.code !== 'colour_not_observed' && !ADVISORY_ONLY_FLAGS.has(flag.code)),
    excellentDespiteLimit,
    personPhotoCited: flaggedKeys('person_photo_cited'),
  }
}

/** Which next step applies, by the precedence in the module comment. Exported for tests. */
export function nextStepKind(band: OverallRecommendation, signals: SummarySignals): NextStepKind {
  if (signals.allUnrated) return 'not_enough_information'
  if (!POSITIVE_BANDS.includes(band)) return BAND_SENTENCE[band]
  if (signals.viewsConflict === 'different') return 'views_different'
  if (signals.viewsConflict === 'unclear') return 'views_unclear'
  if (signals.observationsUnavailable || signals.evidenceUnavailable) return 'details_unavailable'
  if (signals.everyPhotoLimited) return signals.everyPhotoReportedLimited ? 'limited_photo_evidence' : signals.outfitItemsMeasuredLow.length > 0 ? 'low_brightness_items' : 'low_measured_brightness'
  if (signals.lowConfidenceCore.length > 0 || signals.formalityUnrated || signals.explanationFlags.length > 0) return 'check_ratings'
  if (signals.coreFair.length > 0) return 'with_care'
  if (signals.personPhotoCited.length > 0) return 'check_garment_photo'
  // R1: some, not all, outfit items are dark. Only the band's own sentence gives way to it.
  if (signals.outfitItemsMeasuredLow.length > 0) return 'low_brightness_items'
  return BAND_SENTENCE[band]
}

const OTHER_WEIGHTED: readonly DimensionKey[] = ['style_preference_match', 'color', 'seasonality']

/** "formality is rated Poor", "occasion fit and formality are rated Fair with low model confidence". */
function ratedPhrases(dimensions: Dimensions, keys: readonly DimensionKey[], rating: 'Poor' | 'Fair'): string[] {
  const rated = keys.filter((key) => dimensions[key].rating === rating)
  const groups: Array<[DimensionKey[], string]> = [
    [rated.filter((key) => dimensions[key].confidence !== 'Low'), ''],
    [rated.filter((key) => dimensions[key].confidence === 'Low'), ' with low model confidence'],
  ]
  return groups.filter(([group]) => group.length > 0).map(([group, confidence]) => `${joinLabels(group)} ${group.length === 1 ? 'is' : 'are'} rated ${rating}${confidence}`)
}

/**
 * Why a Consider Alternatives verdict calls for caution, as one sentence about the ratings, or null when none can
 * safely be stated. It names ratings exactly as they were given and gives no cause for them. Exported for tests.
 */
export function cautionReason(dimensions: Dimensions): string | null {
  const key = [
    ...(dimensions.occasion.rating === 'Unable to Evaluate' ? ['occasion fit could not be evaluated'] : []),
    ...ratedPhrases(dimensions, CORE_DIMENSIONS, 'Poor'),
    ...ratedPhrases(dimensions, CORE_DIMENSIONS, 'Fair'),
  ]
  const poor = ratedPhrases(dimensions, OTHER_WEIGHTED, 'Poor')
  const phrases = key.length > 0 ? key : poor.length > 0 ? poor : ratedPhrases(dimensions, OTHER_WEIGHTED, 'Fair')
  return phrases.length > 0 ? `${capitalise(phrases.join(' and '))}.` : null
}

function buildNextStep(dimensions: Dimensions, band: OverallRecommendation, signals: SummarySignals): string {
  const kind = nextStepKind(band, signals)
  if (kind === 'low_brightness_items') return outfitBrightnessStep(signals.outfitItemsMeasuredLow)
  const sentence = NEXT_STEP_SENTENCES[kind]
  // A negative verdict keeps its own sentence. An explicit different-garment conflict is said next to it, as
  // suspected; under it no rating is named as the reason, because the ratings may describe another garment.
  if (kind !== 'consider_alternatives' && kind !== 'not_recommended') return sentence
  if (signals.viewsConflict === 'different') return `${sentence} ${NEXT_STEP_SENTENCES.views_different_note}`
  if (kind === 'not_recommended') return sentence
  // Consider Alternatives: the one most relevant reason for caution, then what to do about it.
  const reason = cautionReason(dimensions)
  return reason ? `${reason} ${sentence}` : sentence
}

function flagLine(flag: ConsistencyFlag): string {
  const label = capitalise(labelOf(flag.dimension).toLowerCase())
  if (flag.code === 'occasion_not_selected') return `${label}: the explanation may refer to a different occasion from the one you chose, so check it before relying on that rating.`
  return `${label}: rated with high model confidence although its evidence is only partial. Model confidence is the model's own statement, not an independent check.`
}

function buildThingsToConsider(input: ReportSummaryInput, signals: SummarySignals): string[] {
  const { dimensions, garmentMode } = input
  const lines: string[] = []

  if (signals.allUnrated) lines.push('None of the ratings that make up the verdict could be evaluated, so there is not enough information for a meaningful purchase recommendation.')

  if (signals.viewsConflict === 'different') {
    lines.push(`The photos appear to show different garments, so the ratings may not describe the garment you intend to buy. Upload views of one garment, or use ${OUTFIT_MODE} to rate several pieces together.`)
  } else if (signals.viewsConflict === 'unclear') {
    lines.push('It is unclear whether the photos show the same garment, so the ratings may not describe one garment. Clearer views of the same garment would settle this.')
  }

  // The ratings that need attention, worded and ordered as they always were.
  for (const key of Object.keys(dimensions) as DimensionKey[]) {
    if (['Fair', 'Poor', 'Unable to Evaluate'].includes(dimensions[key].rating)) lines.push(`${RATING_LINE_LABELS[key]}: ${dimensions[key].reason}`)
  }

  if (signals.observationsUnavailable && signals.evidenceUnavailable) {
    lines.push('The photo observations and the evidence behind the ratings are not available for this result. The ratings stand as given, but they could not be checked against what was seen in the photos.')
  } else if (signals.observationsUnavailable) {
    lines.push('The photo observations are not available for this result. The ratings stand as given, but they could not be checked against what was seen in the photos.')
  } else if (signals.evidenceUnavailable) {
    lines.push('The evidence behind the ratings is not available for this result, so the ratings are shown without their supporting detail.')
  }

  if (signals.everyPhotoLimited && signals.photoLimits.length > 0) {
    const single = (input.observations?.images.length ?? 0) <= 1
    const affected = signals.ratingsCitingLimits.length > 0 ? ` Ratings limited by this: ${joinLabels(signals.ratingsCitingLimits)}.` : ''
    const potential = signals.ratingsPotentiallyAffected.length > 0 ? ` Ratings potentially affected: ${joinLabels(signals.ratingsPotentiallyAffected)}.` : ''
    lines.push(`${single ? 'The garment photo limits' : 'The photos limit'} this assessment: ${signals.photoLimits.join('; ')}.${affected}${potential} ${single ? 'A clearer, more complete photo' : 'Clearer, more complete photos'} would give a firmer answer.`)
  }

  // R1: what the application measured, named as a measurement and by photo.
  if (signals.measuredLowBrightness.length > 0) lines.push(measuredBrightnessSentence(garmentMode, signals.measuredLowBrightness))

  for (const image of signals.severalItemsIn) {
    const advice = garmentMode === 'outfit_items' ? 'Use one photo per item.' : `To rate items together, use ${OUTFIT_MODE} with one photo per item.`
    lines.push(`${capitalise(photoName(garmentMode, image))} shows several items, so the ratings may describe only one of them. ${advice}`)
  }

  // Stage 3C-1: the same advice from a refused block, said as a possibility. The observations could not be used, so
  // this rests only on the model's own mark; it is never worded as something the photo was seen to show.
  for (const image of signals.severalItemsDeclaredIn) {
    const advice = garmentMode === 'outfit_items' ? 'Use one photo per item.' : `To rate items together, use ${OUTFIT_MODE} with one photo per item.`
    lines.push(`${capitalise(photoName(garmentMode, image))} may contain several items, so the ratings may not describe every item shown. ${advice}`)
  }

  if (signals.lowConfidenceCore.length > 0) {
    lines.push(`${capitalise(joinLabels(signals.lowConfidenceCore))}: rated with low model confidence, so treat ${signals.lowConfidenceCore.length === 1 ? 'that rating' : 'those ratings'} as tentative.`)
  }
  for (const flag of signals.explanationFlags) lines.push(flagLine(flag))
  if (signals.personPhotoCited.length > 0) {
    const several = signals.personPhotoCited.length > 1
    lines.push(`${capitalise(joinLabels(signals.personPhotoCited))}: ${several ? 'these assessments cite' : 'this assessment cites'} your personal photo where evidence from the garment photo is expected, so check ${several ? 'them' : 'it'} against the garment photo before relying on ${several ? 'those ratings' : 'that rating'}.`)
  }
  if (signals.evidenceMissingFor.length > 0) {
    lines.push(`The evidence behind ${joinLabels(signals.evidenceMissingFor)} is not available, so ${signals.evidenceMissingFor.length === 1 ? 'that rating is' : 'those ratings are'} shown without supporting detail.`)
  }

  const unique = [...new Set(lines)]
  return unique.length > 0 ? unique : [NO_SIGNIFICANT_CONCERNS]
}

/**
 * Mock mode only. A mock result carries its own fixed demo text, but the garment photos are real and are measured.
 * This adds the measured-brightness line and, for a positive band with every garment photo dark, the
 * measured-brightness next step, with the same wording as a real result. Nothing else of the mock result changes.
 */
export function qualifyMockSummary<T extends { things_to_consider: string[]; next_step: string; overall_recommendation: OverallRecommendation }>(mock: T, garmentMode: GarmentMode | undefined, photoChecks: PhotoChecks | undefined): T {
  const low = measuredLowBrightness(photoChecks)
  if (low.length === 0) return mock
  const everyPhotoLow = photoChecks !== undefined && low.length === photoChecks.garment_images.length
  const positive = POSITIVE_BANDS.includes(mock.overall_recommendation)
  // An outfit names its dark items, one or all; the other modes are qualified only when every photo is dark.
  const next_step = !positive ? mock.next_step : garmentMode === 'outfit_items' ? outfitBrightnessStep(low) : everyPhotoLow ? NEXT_STEP_SENTENCES.low_measured_brightness : mock.next_step
  return { ...mock, things_to_consider: [...new Set([...mock.things_to_consider, measuredBrightnessSentence(garmentMode, low)])], next_step }
}

/** The two summary texts of a complete result. Deterministic: the same input always gives the same text. */
export function buildReportSummary(input: ReportSummaryInput): { things_to_consider: string[]; next_step: string } {
  const signals = summarySignals(input)
  return {
    things_to_consider: buildThingsToConsider(input, signals),
    next_step: buildNextStep(input.dimensions, input.overall_recommendation, signals),
  }
}
