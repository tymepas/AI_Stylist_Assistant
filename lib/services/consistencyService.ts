import { COLOUR_FAMILIES } from '@/lib/services/openai/observationsSchema'
import { OCCASION_PROFILES, occasionProfile } from '@/lib/constants/occasionProfiles'
import type { ConsistencyFlag, Dimensions, ImageLimitation, Observations, RatingEvidence } from '@/types/schema'

/**
 * Consistency between each rating, its explanation, the observations and the
 * evidence (Phase 4 Milestone 4).
 *
 * These checks FLAG; they never change a rating, rewrite an explanation or
 * fill anything in. The verdict is computed from the six ratings before any of
 * this runs and is never touched by it. A flag is shown next to the rating it
 * concerns, so the reader can weigh the explanation; it is not an error in the
 * analysis as a whole.
 *
 * The checks are deliberately narrow, to avoid flagging sound explanations:
 * - `colour_not_observed`: the explanation names a broad colour family that
 *   no garment observation reported, while colours were observed. Skipped:
 *   sentences about skin, hair or eyes (the person's colouring, not the
 *   garment); sentences that suggest or compare (a "would", "could", "pair",
 *   shoes or accessories that were not photographed); dress codes and idioms
 *   such as "black tie", "red carpet" and "off-white"; the occasion names; and
 *   a colour word right next to an observed one ("navy blue" when navy was
 *   observed). A colour explicitly attributed to the user's stated favourite
 *   colours in a recognised context ("differs from the preferred black and
 *   grey") is not counted as a garment claim, but only that occurrence, and
 *   only when the colour is one of the favourites the request actually carried
 *   (backlog F; see `preferenceAttributed`). Every other occurrence is checked.
 * - `occasion_not_selected`: the occasion explanation names a different
 *   occasion from the catalogue and never the selected one. Dress codes such
 *   as "cocktail" or "black tie" describe formality, not an occasion, and are
 *   not counted; neither are closely related occasions (a beach and a
 *   vacation).
 * - `confident_on_partial_evidence`: an Excellent rating stated with High
 *   confidence while its own evidence says the support is only partial.
 * - `excellent_despite_image_limit` (Stage 3B-4a): an Excellent rating while
 *   EVERY garment photo reports an image limit that can hide what decides that
 *   rating (`LIMITS_THAT_CAN_HIDE`). It reads only the validated observations
 *   and the rating: not the evidence's own support label, not any text. One
 *   limited photo among several does not count (another view or item may show
 *   what decides the rating), and neither do lighting or shadow for anything but
 *   colour, several items, text in a photo or an unusual angle. It is a possible
 *   evidence limitation, not proof that the rating is wrong, and it does not
 *   verify what the photo shows.
 * - `person_photo_cited` (Stage 3B-4a): the validated evidence of a rating other
 *   than colour harmony lists the personal photo as a source, where evidence
 *   from the garment photos is expected. Colour harmony may use the personal
 *   photo (visible colouring). It reads only the declared source, nothing about
 *   the photo itself, and does not establish that the explanation is wrong.
 *
 * Evidence that cites something unseen, or that contradicts its rating, is
 * already refused by validation (ratingEvidenceSchema.ts) and is not repeated here.
 */

const PERSON_WORDS = /\b(skin|undertone|complexion|hair|eyes?|colouring|coloring)\b/i
/** Sentences that suggest, compare or talk about things not in the photos. */
const SUGGESTION_WORDS = /\b(would|could|might|consider|try|instead|pair(s|ed|ing)?|add(s|ed|ing)?|swap\w*|shoes?|boots?|bags?|belts?|accessor\w*|jewel\w*)\b/i

/**
 * Distinctive occasion words, each with the occasions it belongs to or is
 * closely related to. Generic words such as "event" or "day" are left out, and
 * so are dress codes ("cocktail", "black tie"): they describe formality.
 */
const OCCASION_TERMS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['wedding', ['Wedding Guest', 'Wedding Reception']],
  ['interview', ['Corporate Interview', 'Startup Interview']],
  ['beach', ['Beach', 'Vacation']],
  ['conference', ['Conference', 'Networking Event']],
  ['award', ['Award Ceremony']],
  ['house party', ['House Party', 'Birthday Party']],
  ['birthday', ['Birthday Party', 'House Party']],
  ['networking', ['Networking Event', 'Conference']],
  ['vacation', ['Vacation', 'Beach', 'Travel']],
  ['college', ['College']],
]

/** Words of an occasion name that are also ordinary words ("it works", "any event"): they do not show the explanation is about that occasion. */
const GENERIC_OCCASION_WORDS = new Set(['work', 'event', 'party'])

function wordPattern(term: string): RegExp {
  return new RegExp(`\\b${term}(s|es)?\\b`)
}

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?;])\s+/)
}

/** Phrases that contain a colour word without naming a garment colour: dress codes, idioms and the occasions themselves (hyphens read as spaces). */
const NON_COLOUR_PHRASES = ['black tie', 'white tie', 'red carpet', 'off white', ...OCCASION_PROFILES.map((profile) => profile.label.toLowerCase())]
const FAMILY_SET = new Set<string>(COLOUR_FAMILIES)

/**
 * Backlog F: colours attributed to the user's stated favourite colours.
 *
 * A conservative, bounded heuristic over words, not language understanding. A
 * colour is attributed only in three explicit contexts, and only the colours of
 * a list that ends where the preference ends:
 *
 * 1. Contrast: the cue follows "differs from" (or differ, different, departs,
 *    depart, away from), "unlike", "than", "not", "versus" or "vs", skipping
 *    "the", "your", "a" and "an": "its white differs from the preferred black
 *    and grey". A bare "from" is not contrast ("made from your preferred black").
 * 2. A preference-only statement opening the sentence: "Your preferred colours
 *    are black and grey", "Your preferred black is not what this shows", or a
 *    verbless "Your preferred black."
 * 3. "you prefer black".
 *
 * After the cue, up to MAX_FILLERS connecting words, then colour families joined
 * by "and", "or", commas or slashes. The word after the last colour must be the
 * end of the sentence or punctuation (in the opening form without a copula: the
 * end, a full stop, or "is not"/"are not"). So "your preferred black blazer",
 * "made from your preferred black fabric" and "unlike your preferred black,
 * grey trim runs along the hem" attribute nothing and every colour in them is
 * checked. Only listed colours that are among the favourites the request
 * carried are attributed, and a colour repeated within one list only once.
 * Everything else in the sentence is checked as before.
 *
 * Not recognised, so still checked: other phrasings ("matches your preferred
 * black", "set against your preferred black", "black, your favourite", "you
 * said you like black"), multi-word favourites and Style DNA wording.
 * Deterministic, linear in the number of words, no backtracking.
 */
const PREFERENCE_CUES = new Set(['prefer', 'prefers', 'preferred', 'preference', 'preferences', 'favourite', 'favourites', 'favorite', 'favorites'])
/** Verb cues, attributed when their subject is the user ("you prefer black"). */
const PREFERENCE_VERBS = new Set(['prefer', 'prefers'])
/** Contrast words that may stand directly before the cue (after determiners). */
const CONTRAST_WORDS = new Set(['unlike', 'than', 'not', 'versus', 'vs'])
/** "from" is contrast only after one of these ("differs from"); "made from" is not. */
const CONTRAST_BEFORE_FROM = new Set(['differs', 'differ', 'different', 'departs', 'depart', 'away'])
/** Skipped when looking back from a cue. */
const CUE_DETERMINERS = new Set(['the', 'your', 'a', 'an'])
/** In the opening form, these make it a statement about the preference itself ("your preferred colours are ..."). */
const COPULAS = new Set(['is', 'are', 'include', 'includes', 'including', ':'])
const PREFERENCE_FILLERS = new Set(['colour', 'colours', 'color', 'colors', 'shade', 'shades', 'tone', 'tones', 'palette', 'is', 'are', 'include', 'includes', 'including', 'of', 'for', 'such', 'as', 'like', 'the', 'your', 'a', ',', ':'])
const LIST_JOINERS = new Set(['and', 'or', ',', '/', '&'])
/** Punctuation that may end an attributed list, and the stricter set that ends a verbless opening fragment. */
const LIST_END = /^[.,;:!?]+$/
const FRAGMENT_END = /^[.;!?]+$/
const MAX_FILLERS = 4
const MAX_JOINERS = 2
/** The application's colour options use "Gray"; the colour family is "grey". */
const FAMILY_ALIASES: Readonly<Record<string, string>> = { gray: 'grey' }
/** More favourites than the preferences picker can produce are ignored, so the work stays bounded. */
const MAX_FAVOURITES = 32

/** The colour families among the stated favourite colours. Anything that is not exactly a family name (or "gray") is ignored. */
export function favouriteColourFamilies(favoriteColors: readonly unknown[] | undefined): ReadonlySet<string> {
  const families = new Set<string>()
  if (!Array.isArray(favoriteColors)) return families
  for (const value of favoriteColors.slice(0, MAX_FAVOURITES)) {
    if (typeof value !== 'string') continue
    const word = value.trim().toLowerCase()
    const family = FAMILY_ALIASES[word] ?? word
    if (FAMILY_SET.has(family)) families.add(family)
  }
  return families
}

/** Indexes of the colour words in `words` that a preference cue attributes to the stated favourites. */
function preferenceAttributed(words: readonly string[], favourites: ReadonlySet<string>): Set<number> {
  const attributed = new Set<number>()
  if (favourites.size === 0) return attributed
  words.forEach((word, cue) => {
    if (!PREFERENCE_CUES.has(word)) return
    // The context: contrast, a statement opening the sentence, or "you prefer". Anything else may describe the garment.
    let before = cue - 1
    while (before >= 0 && CUE_DETERMINERS.has(words[before])) before -= 1
    const opening = before < 0
    const contrasted = before >= 0 && (CONTRAST_WORDS.has(words[before]) || (words[before] === 'from' && CONTRAST_BEFORE_FROM.has(words[before - 1])))
    const userIsSubject = PREFERENCE_VERBS.has(word) && words[before] === 'you'
    if (!opening && !contrasted && !userIsSubject) return

    let index = cue + 1
    let copula = false
    for (let fillers = 0; index < words.length && fillers < MAX_FILLERS && !FAMILY_SET.has(words[index]) && PREFERENCE_FILLERS.has(words[index]); fillers += 1) {
      if (COPULAS.has(words[index])) copula = true
      index += 1
    }
    const candidates: number[] = []
    const listed = new Set<string>()
    let last = -1
    for (let joiners = 0; index < words.length; index += 1) {
      const current = words[index]
      if (FAMILY_SET.has(current)) {
        if (favourites.has(current) && !listed.has(current)) candidates.push(index)
        listed.add(current)
        last = index
        joiners = 0
      } else if (LIST_JOINERS.has(current) && joiners < MAX_JOINERS) {
        joiners += 1
      } else {
        break
      }
    }
    if (last < 0) return

    // The list must end where the preference ends; a colour followed by a noun ("black blazer") may be the garment's.
    const next = words[last + 1]
    const ended = next === undefined || LIST_END.test(next)
    const closes = opening && !copula && !userIsSubject && !contrasted
      ? next === undefined || FRAGMENT_END.test(next) || ((next === 'is' || next === 'are') && words[last + 2] === 'not')
      : ended
    if (closes) for (const position of candidates) attributed.add(position)
  })
  return attributed
}

function garmentColoursNamed(reason: string, seen: ReadonlySet<string>, favourites: ReadonlySet<string>): string[] {
  const named = new Set<string>()
  for (const sentence of sentences(reason)) {
    if (PERSON_WORDS.test(sentence) || SUGGESTION_WORDS.test(sentence)) continue
    let lower = sentence.toLowerCase().replace(/-/g, ' ')
    for (const phrase of NON_COLOUR_PHRASES) lower = lower.split(phrase).join(' . ')
    const words = lower.match(/[a-z]+|[^a-z\s]+/g) ?? []
    const attributed = preferenceAttributed(words, favourites)
    words.forEach((word, index) => {
      if (!FAMILY_SET.has(word)) return
      // A stated favourite named as such ("the preferred black"), not as the garment's colour.
      if (attributed.has(index)) return
      // Part of a compound with an observed colour ("navy blue", "blue-grey" when grey was observed).
      if (seen.has(words[index - 1] ?? '') || seen.has(words[index + 1] ?? '')) return
      named.add(word)
    })
  }
  return [...named].sort()
}

export interface ConsistencyInput {
  dimensions: Dimensions
  observations?: Observations
  evidence?: RatingEvidence
  occasion?: string
  /**
   * The favourite colours of the validated style preferences sent with the request (`StyleProfile.favoriteColors`).
   * Transient: read only to recognise a colour attributed to them, never stored, returned or logged. Without it
   * nothing is treated as attributed. Style DNA has no stated colour preference to pass (see backlog F).
   */
  favoriteColors?: readonly string[]
}

export function checkConsistency({ dimensions, observations, evidence, occasion, favoriteColors }: ConsistencyInput): ConsistencyFlag[] {
  const flags: ConsistencyFlag[] = []
  const keys = Object.keys(dimensions) as Array<keyof Dimensions>

  // Colours named in an explanation but never observed on a garment.
  if (observations?.availability === 'available') {
    const seen = new Set<string>(observations.images.flatMap((entry) => (entry.colour_status === 'not_visible' ? [] : [...entry.colours.dominant, ...entry.colours.secondary])))
    if (seen.size > 0) {
      const favourites = favouriteColourFamilies(favoriteColors)
      for (const key of keys) {
        const unseen = garmentColoursNamed(dimensions[key].reason, seen, favourites).filter((family) => !seen.has(family))
        if (unseen.length > 0) flags.push({ dimension: key, code: 'colour_not_observed', detail: unseen.join(', ') })
      }
    }
  }

  // An occasion explanation about a different occasion.
  if (occasion && occasionProfile(occasion)) {
    const reason = dimensions.occasion.reason.toLowerCase()
    const selected = occasion.toLowerCase()
    const others = OCCASION_TERMS.filter(([term, labels]) => !labels.includes(occasion) && !selected.includes(term) && wordPattern(term).test(reason))
    const mentionsSelected = selected.split(/\s+/).some((word) => word.length >= 4 && !GENERIC_OCCASION_WORDS.has(word) && wordPattern(word).test(reason))
    if (others.length > 0 && !mentionsSelected) flags.push({ dimension: 'occasion', code: 'occasion_not_selected', detail: others.map(([term]) => term).join(', ') })
  }

  // High confidence on evidence that says it is partial.
  for (const key of keys) {
    const support = evidence?.dimensions[key]?.support
    if (dimensions[key].rating === 'Excellent' && dimensions[key].confidence === 'High' && support === 'partial') {
      flags.push({ dimension: key, code: 'confident_on_partial_evidence' })
    }
  }

  // Excellent while every garment photo reports a limit that can hide what decides that rating.
  if (observations?.availability === 'available' && observations.images.length > 0) {
    for (const key of keys) {
      if (dimensions[key].rating !== 'Excellent') continue
      const relevant = LIMITS_THAT_CAN_HIDE[key]
      const perImage = observations.images.map((entry) => entry.limits.filter((limit) => relevant.includes(limit)))
      if (perImage.every((limits) => limits.length > 0)) {
        flags.push({ dimension: key, code: 'excellent_despite_image_limit', detail: [...new Set(perImage.flat())].sort().join(', ') })
      }
    }
  }

  // A rating other than colour harmony whose validated evidence names the personal photo as a source.
  for (const key of keys) {
    if (key === 'color') continue
    if (evidence?.dimensions[key]?.sources.includes('person_photo')) flags.push({ dimension: key, code: 'person_photo_cited' })
  }
  return flags
}

/**
 * Which reported image limits can hide what decides each rating (Stage 3B-4a, fixed). Blur, low resolution, a crop,
 * too little of the garment or an occlusion can hide construction, detail and shape. Lighting and shadow change how
 * colours look, not the garment's construction, so they count for colour harmony only. An unusual angle, several items
 * and text in a photo are not counted: they say nothing on their own about whether the deciding features are visible.
 */
export const LIMITS_THAT_CAN_HIDE: Readonly<Record<keyof Dimensions, readonly ImageLimitation[]>> = {
  occasion: ['blur', 'low_resolution', 'cropped', 'partial_view', 'occlusion'],
  formality: ['blur', 'low_resolution', 'cropped', 'partial_view', 'occlusion'],
  style: ['blur', 'low_resolution', 'cropped', 'partial_view', 'occlusion'],
  style_preference_match: ['blur', 'low_resolution', 'cropped', 'partial_view', 'occlusion'],
  seasonality: ['blur', 'low_resolution', 'cropped', 'partial_view', 'occlusion'],
  color: ['lighting', 'shadow'],
}

/** Occasion labels, exported so a test can confirm every distinctive term belongs to a real occasion. */
export const CONSISTENCY_OCCASION_TERMS = OCCASION_TERMS
export const CATALOGUE_LABELS = OCCASION_PROFILES.map((profile) => profile.label)
