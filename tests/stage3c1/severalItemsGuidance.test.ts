/**
 * Stage 3C-1: the several-items line survives an observation block that was refused because a photo of
 * several items was described inconsistently.
 *
 * What these tests pin:
 * - the block is still refused, and nothing from it is restored (fail closed);
 * - the only thing kept is the image numbers carrying the closed `several_items` value, and only when the
 *   refusal has that one explained cause;
 * - only the inconsistent entries that carry the mark are recovered, never another image of the same block;
 * - the summary gains one line, worded as a possibility ("may contain several items"), and nothing else
 *   changes: ratings, confidence, score, verdict, next step, flags and the other lines are the same with and
 *   without the signal. The wording for validated observations ("shows several items") is unchanged.
 *
 * They cannot show that a photo really holds several items: the signal is the model's own statement, as it is
 * when the block is valid. Every fixture is synthetic.
 */

import { describe, expect, it } from '@jest/globals'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { inspectObservations } from '@/lib/services/openai/observationsSchema'
import { buildReportSummary, summarySignals } from '@/lib/services/reportSummary'
import { buildVisualEvidence } from '@/lib/services/visualEvidenceService'
import type { RawOpenAIDimensions } from '@/types/openai'
import type { Observations } from '@/types/schema'

const SINGLE = { mode: 'single', garmentCount: 1 } as const
const SEVERAL_LINE = 'The garment photo shows several items, so the ratings may describe only one of them. To rate items together, use "Items of one outfit" with one photo per item.'
const RECOVERED_LINE = 'The garment photo may contain several items, so the ratings may not describe every item shown. To rate items together, use "Items of one outfit" with one photo per item.'
const UNAVAILABLE_LINE = 'The photo observations and the evidence behind the ratings are not available for this result. The ratings stand as given, but they could not be checked against what was seen in the photos.'
const UNAVAILABLE: Observations = { availability: 'unavailable', images: [] }

/** One photo of a shirt and trousers, described the way that is refused: named, but with no single category. */
function entry(over: Record<string, unknown> = {}) {
  return {
    image: 1,
    garment: 'Shirt and trousers',
    category: 'unclear',
    identification: 'observed',
    colours: { dominant: ['blue', 'beige'], secondary: [] },
    colour_status: 'observed',
    pattern: 'solid',
    details: ['Button-down collar', 'Long sleeves', 'Straight-leg trousers'],
    limits: ['several_items'],
    ...over,
  }
}

const rated = (rating: string) => ({ rating, confidence: 'High', reason: 'A fixed synthetic explanation.' })
const DIMENSIONS = {
  occasion: rated('Good'),
  color: rated('Good'),
  formality: rated('Good'),
  seasonality: rated('Good'),
  style: rated('Good'),
  style_preference_match: rated('Good'),
} as unknown as RawOpenAIDimensions

describe('inspectObservations: the one signal kept from a refused block', () => {
  it('refuses the inconsistent several-items entry and reports only its image number', () => {
    const inspection = inspectObservations({ images: [entry()] }, SINGLE)
    expect(inspection.value).toBeNull()
    expect(inspection.problems).toEqual(['identification_inconsistent'])
    expect(inspection.severalItemsDeclaredIn).toEqual([1])
    expect(Object.keys(inspection).sort()).toEqual(['problems', 'severalItemsDeclaredIn', 'value'])
  })

  it('a valid several-items block is unchanged and carries no extra signal', () => {
    const inspection = inspectObservations({ images: [entry({ garment: 'Blazer', category: 'outerwear' })] }, SINGLE)
    expect(inspection.problems).toEqual([])
    expect(inspection.value?.images[0].limits).toEqual(['several_items'])
    expect(inspection.severalItemsDeclaredIn).toBeUndefined()
  })

  it('never infers several items from the unclear category or the inconsistency alone', () => {
    const inspection = inspectObservations({ images: [entry({ limits: [] })] }, SINGLE)
    expect(inspection.problems).toEqual(['identification_inconsistent'])
    expect(inspection.severalItemsDeclaredIn).toBeUndefined()
    expect(inspectObservations({ images: [entry({ limits: ['cropped'] })] }, SINGLE).severalItemsDeclaredIn).toBeUndefined()
  })

  it('gives nothing when the entry says the garment is not visible: that contradicts seeing several items', () => {
    const inspection = inspectObservations({ images: [entry({ identification: 'not_visible' })] }, SINGLE)
    expect(inspection.problems).toEqual(['identification_inconsistent'])
    expect(inspection.severalItemsDeclaredIn).toBeUndefined()
  })

  it('gives nothing when the block has any other problem', () => {
    const colour = inspectObservations({ images: [entry({ colours: { dominant: ['blue', 'blue'], secondary: [] } })] }, SINGLE)
    expect(colour.problems).toEqual(['identification_inconsistent', 'colour_inconsistent'])
    expect(colour.severalItemsDeclaredIn).toBeUndefined()

    const duplicate = inspectObservations({ images: [entry({ details: ['Long sleeves', 'long sleeves'] })] }, SINGLE)
    expect(duplicate.problems).toContain('duplicate_detail')
    expect(duplicate.severalItemsDeclaredIn).toBeUndefined()

    const mapping = inspectObservations({ images: [entry({ image: 2 })] }, SINGLE)
    expect(mapping.problems).toContain('image_mapping')
    expect(mapping.severalItemsDeclaredIn).toBeUndefined()

    const views = inspectObservations({ images: [entry()], views: { same_garment: 'yes' } }, SINGLE)
    expect(views.problems).toContain('views_unexpected')
    expect(views.severalItemsDeclaredIn).toBeUndefined()
  })

  it('gives nothing when the shape is wrong, including an unknown limit value', () => {
    for (const raw of [{ images: [entry({ limits: ['several_items', 'many_things'] })] }, { images: [entry({ limits: 'several_items' })] }, { images: [{ ...entry(), extra: true }] }, { images: [] }, null, 'several_items']) {
      const inspection = inspectObservations(raw, SINGLE)
      expect(inspection.value).toBeNull()
      expect(inspection.problems).toEqual(['schema'])
      expect(inspection.severalItemsDeclaredIn).toBeUndefined()
    }
  })

  describe('with several photos, only the eligible inconsistent entries are recovered', () => {
    const two = { mode: 'outfit_items', garmentCount: 2 } as const
    const three = { mode: 'outfit_items', garmentCount: 3 } as const
    const valid = (over: Record<string, unknown> = {}) => entry({ garment: 'Blazer', category: 'outerwear', limits: [], ...over })
    /** A consistent entry for a photo in which no garment could be identified. */
    const notVisible = (over: Record<string, unknown> = {}) => entry({ garment: null, category: 'unclear', identification: 'not_visible', colours: { dominant: [], secondary: [] }, colour_status: 'not_visible', details: [], ...over })

    it('an eligible entry beside a plain valid image', () => {
      const inspection = inspectObservations({ images: [valid(), entry({ image: 2 })] }, two)
      expect(inspection.problems).toEqual(['identification_inconsistent'])
      expect(inspection.severalItemsDeclaredIn).toEqual([2])
    })

    it('an eligible entry beside an otherwise valid image that also carries several_items: only the eligible one', () => {
      const inspection = inspectObservations({ images: [entry(), valid({ image: 2, limits: ['several_items'] })] }, two)
      expect(inspection.problems).toEqual(['identification_inconsistent'])
      expect(inspection.severalItemsDeclaredIn).toEqual([1])
    })

    it('an eligible entry beside a consistent not_visible image that carries several_items: only the eligible one', () => {
      const inspection = inspectObservations({ images: [entry(), notVisible({ image: 2 })] }, two)
      expect(inspection.problems).toEqual(['identification_inconsistent'])
      expect(inspection.severalItemsDeclaredIn).toEqual([1])
    })

    it('several eligible inconsistent entries are all recovered, in order', () => {
      const inspection = inspectObservations({ images: [entry({ image: 3 }), valid({ image: 2, limits: ['several_items'] }), entry({ image: 1 })] }, three)
      expect(inspection.problems).toEqual(['identification_inconsistent'])
      expect(inspection.severalItemsDeclaredIn).toEqual([1, 3])
    })

    it('an inconsistency without the mark gives nothing, even beside an eligible entry', () => {
      const alone = inspectObservations({ images: [entry({ limits: [] }), valid({ image: 2, limits: ['several_items'] })] }, two)
      expect(alone.problems).toEqual(['identification_inconsistent'])
      expect(alone.severalItemsDeclaredIn).toBeUndefined()
      const mixed = inspectObservations({ images: [entry({ limits: [] }), entry({ image: 2 })] }, two)
      expect(mixed.severalItemsDeclaredIn).toBeUndefined()
    })

    it('another validation problem anywhere in the block gives nothing', () => {
      const inspection = inspectObservations({ images: [entry(), valid({ image: 2, details: ['Flap pockets', 'flap pockets'] })] }, two)
      expect(inspection.problems).toEqual(['identification_inconsistent', 'duplicate_detail'])
      expect(inspection.severalItemsDeclaredIn).toBeUndefined()
    })

    it('a malformed image mapping gives nothing', () => {
      for (const images of [[entry(), entry()], [entry({ image: 2 }), entry({ image: 3 })], [entry()]]) {
        const inspection = inspectObservations({ images }, two)
        expect(inspection.problems).toContain('image_mapping')
        expect(inspection.severalItemsDeclaredIn).toBeUndefined()
      }
    })

    it('available observations are returned exactly as before, with no signal', () => {
      const raw = { images: [valid({ limits: ['several_items'] }), notVisible({ image: 2 })] }
      const inspection = inspectObservations(raw, two)
      expect(inspection.problems).toEqual([])
      expect(inspection).not.toHaveProperty('severalItemsDeclaredIn')
      expect(inspection.value).toEqual({ availability: 'available', images: raw.images })
    })
  })
})

describe('buildVisualEvidence: refused stays refused', () => {
  const build = (rawObservations: unknown, rawEvidence?: unknown) => buildVisualEvidence({ rawObservations, rawEvidence, dimensions: DIMENSIONS, garmentMode: 'single', garmentCount: 1, hasStyleDna: false, styleProfile: { preferredStyles: ['Classic'], favoriteColors: ['Navy'], occasionPreferences: [] } })

  it('returns unavailable observations with no content, and the image numbers apart', () => {
    const visual = build({ images: [entry()] })
    expect(visual.observations).toEqual(UNAVAILABLE)
    expect(visual.severalItemsDeclaredIn).toEqual([1])
    // Nothing the model wrote in the refused block is carried anywhere.
    expect(JSON.stringify(visual)).not.toContain('Shirt and trousers')
    expect(JSON.stringify(visual)).not.toContain('Button-down collar')
  })

  it('evidence that cites the refused observations is still refused', () => {
    const cite = { support: 'sufficient', sources: ['garment_images', 'occasion'], cites: ['g1.d1', 'g1.several_items'], missing: '' }
    const visual = build({ images: [entry()] }, Object.fromEntries(Object.keys(DIMENSIONS).map((key) => [key, cite])))
    expect(visual.evidence.availability).toBe('unavailable')
    expect(visual.evidence.dimensions).toEqual({})
    expect(visual.severalItemsDeclaredIn).toEqual([1])
  })

  it('carries no signal for a valid block, an absent block or another refusal', () => {
    expect(build({ images: [entry({ garment: 'Blazer', category: 'outerwear' })] })).not.toHaveProperty('severalItemsDeclaredIn')
    expect(build(undefined)).not.toHaveProperty('severalItemsDeclaredIn')
    expect(build({ images: [entry({ limits: [] })] })).not.toHaveProperty('severalItemsDeclaredIn')
  })
})

describe('the summary: one existing line more, nothing else', () => {
  const result = (severalItemsDeclaredIn?: readonly number[], observations: Observations | undefined = UNAVAILABLE) =>
    buildCompleteAnalysisResult(DIMENSIONS, undefined, { observations, evidence: { availability: 'unavailable', dimensions: {} }, severalItemsDeclaredIn })

  it('adds one line, worded as a possibility, after the unavailable line', () => {
    expect(result([1]).things_to_consider).toEqual([UNAVAILABLE_LINE, RECOVERED_LINE])
    expect(result([1]).things_to_consider).not.toContain(SEVERAL_LINE)
    expect(result().things_to_consider).toEqual([UNAVAILABLE_LINE])
  })

  it('changes no rating, confidence, score, verdict, next step or flag, and adds nothing to the result', () => {
    const { things_to_consider: withLine, ...withSignal } = result([1])
    const { things_to_consider: without, ...withoutSignal } = result()
    expect(withSignal).toEqual(withoutSignal)
    expect(withLine.filter((line) => line !== RECOVERED_LINE)).toEqual(without)
    expect(result([1]).observations).toEqual(UNAVAILABLE)
    expect(JSON.stringify(result([1]))).not.toContain('severalItemsDeclaredIn')
  })

  it('is ignored when the observations are available or absent', () => {
    const available: Observations = { availability: 'available', images: [{ image: 1, garment: 'Blazer', category: 'outerwear', identification: 'observed', colours: { dominant: ['navy'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: [], limits: [] }] } as Observations
    for (const observations of [available, undefined]) {
      const signals = summarySignals({ dimensions: DIMENSIONS, overall_recommendation: 'Recommended', observations, severalItemsDeclaredIn: [1] })
      expect(signals.severalItemsIn).toEqual([])
      expect(signals.severalItemsDeclaredIn).toEqual([])
    }
  })

  it('validated observations keep the unqualified wording, and the two are never mixed', () => {
    const validated: Observations = { availability: 'available', images: [{ image: 1, garment: 'Blazer', category: 'outerwear', identification: 'observed', colours: { dominant: ['navy'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: [], limits: ['several_items'] }] } as Observations
    const lines = buildReportSummary({ dimensions: DIMENSIONS, overall_recommendation: 'Recommended', observations: validated, severalItemsDeclaredIn: [1] }).things_to_consider
    expect(lines).toContain(SEVERAL_LINE)
    expect(lines).not.toContain(RECOVERED_LINE)
    const signals = summarySignals({ dimensions: DIMENSIONS, overall_recommendation: 'Recommended', observations: UNAVAILABLE, severalItemsDeclaredIn: [1] })
    expect(signals.severalItemsIn).toEqual([])
    expect(signals.severalItemsDeclaredIn).toEqual([1])
  })

  it('a missing or malformed signal adds no line', () => {
    const signals = (value: unknown) => summarySignals({ dimensions: DIMENSIONS, overall_recommendation: 'Recommended', observations: UNAVAILABLE, severalItemsDeclaredIn: value as number[] }).severalItemsDeclaredIn
    expect(signals(undefined)).toEqual([])
    expect(signals(null)).toEqual([])
    expect(signals('1')).toEqual([])
    expect(signals({ 0: 1 })).toEqual([])
    expect(signals([0, 4, 1.5, -1, Number.NaN, '2', null])).toEqual([])
    expect(signals([2, 1, 1, 7])).toEqual([1, 2])
  })

  it('uses the existing wording of each mode and never switches the mode', () => {
    const outfit = buildReportSummary({ dimensions: DIMENSIONS, overall_recommendation: 'Recommended', garmentMode: 'outfit_items', observations: UNAVAILABLE, severalItemsDeclaredIn: [2] })
    expect(outfit.things_to_consider.filter((line) => line.includes('several items'))).toHaveLength(1)
    expect(outfit.things_to_consider.find((line) => line.includes('several items'))).toMatch(/^Item 2 .*may contain several items, so the ratings may not describe every item shown\. Use one photo per item\.$/)
    const views = buildReportSummary({ dimensions: DIMENSIONS, overall_recommendation: 'Recommended', garmentMode: 'same_garment_views', observations: UNAVAILABLE, severalItemsDeclaredIn: [1] })
    expect(views.things_to_consider.find((line) => line.includes('several items'))).toMatch(/may contain several items, so the ratings may not describe every item shown\. To rate items together, use "Items of one outfit" with one photo per item\.$/)
    const built = buildCompleteAnalysisResult(DIMENSIONS, undefined, { garmentMode: 'outfit_items', observations: UNAVAILABLE, severalItemsDeclaredIn: [2] })
    expect(built.garment_mode).toBe('outfit_items')
  })
})
