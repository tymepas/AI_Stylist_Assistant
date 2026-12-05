/**
 * Regression: the garment type of an outfit item.
 *
 * In the Phase 4 live smoke test of 2026-11-30 (case C, three outfit items) the
 * model returned valid ratings, observations and evidence, but wrote a garment
 * NAME in `outfit_components[].garment_type` ("Blazer", "Dress trousers",
 * "Penny loafers"). The application accepts one of eight categories there, so
 * the whole block was refused and the item notes and contributions were lost.
 *
 * The cause was the instruction, not the validation: the outfit rule showed
 * `"garment_type":""` and no longer said which values are allowed (the sentence
 * that said so was dropped when the prompt was compressed). The rule now names
 * the category list the system prompt defines.
 *
 * These tests pin the instruction, and pin the validation exactly as it was:
 * a garment name is still refused, and nothing is repaired on the model's
 * behalf. No model is called; the refused block below is a hand copy of what
 * that run returned, and the recording itself is left as it is.
 */

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { readFileSync } from 'node:fs'
import path from 'node:path'

jest.mock('server-only', () => ({}), { virtual: true })

import { GARMENT_MODES } from '@/lib/constants/garmentModes'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { computeVerdict } from '@/lib/services/analysisService'
import { OBSERVED_CATEGORIES, inspectObservations } from '@/lib/services/openai/observationsSchema'
import { MODE_RULES, buildUserContext, computeAnalysisPromptVersion } from '@/lib/services/openai/openAIAnalysisService'
import { outfitComponentsPayloadSchema, validateOutfitComponents } from '@/lib/services/openai/outfitComponentsSchema'
import { shoppingGarmentCategorySchema } from '@/lib/services/openai/shoppingRecommendationSchema'
import { buildOutfitComponents } from '@/lib/services/outfitComponentsService'
import type { Dimensions } from '@/types/schema'
import { makeDimensions } from '../helpers/fixtures'
import { occasionsToCheck, promptTextBytes, worstCasePromptBytes } from '../helpers/promptBudget'
import { captureLogs, type LogCapture } from '../logging/logTestUtils'

/** Line endings as committed, so the byte counts are the same on every checkout. */
const SYSTEM_PROMPT = readFileSync(path.join(process.cwd(), 'memory', 'SYSTEM_PROMPT.md'), 'utf8').replace(/\r\n?/g, '\n')
const CATEGORIES = shoppingGarmentCategorySchema.options
const NO_PREFERENCES = { preferredStyles: [], favoriteColors: [], occasionPreferences: [] }

/** The observations of the three garment images, as that run returned them. They were valid. */
const OBSERVATIONS_RAW = {
  images: [
    { image: 1, garment: 'Blazer', category: 'outerwear', identification: 'observed', colours: { dominant: ['navy'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: ['Notched lapels', 'Two-button front', 'Flap pockets'], limits: [] },
    { image: 2, garment: 'Dress trousers', category: 'bottom', identification: 'observed', colours: { dominant: ['grey'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: ['Straight legs', 'Belt loops', 'Front creases'], limits: [] },
    { image: 3, garment: 'Penny loafers', category: 'footwear', identification: 'observed', colours: { dominant: ['brown'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: ['Slotted straps', 'Low heels', 'Apron stitching'], limits: [] },
  ],
}

/** The outfit block of that run, exactly as returned: a garment name where a category is required. */
const RETURNED_BLOCK = [
  { item: 1, garment_type: 'Blazer', assessment: 'Works well', note: 'The navy blazer adds structure for a presentation, though its classic tailoring is dressier than the casual Style DNA.', supports: ['occasion', 'formality', 'style', 'color'], tension: ['style_preference_match'], unclear: [], cites: ['g1.type', 'g1.colour', 'g1.d1'] },
  { item: 2, garment_type: 'Dress trousers', assessment: 'Works well', note: 'The grey creased trousers complement the blazer and support a polished presentation look.', supports: ['occasion', 'formality', 'style', 'color'], tension: ['style_preference_match'], unclear: [], cites: ['g2.type', 'g2.colour', 'g2.d3'] },
  { item: 3, garment_type: 'Penny loafers', assessment: 'Works well', note: 'The brown loafers finish the tailored outfit while adding a slightly relaxed touch.', supports: ['occasion', 'formality', 'style', 'color', 'style_preference_match'], tension: [], unclear: [], cites: ['g3.type', 'g3.colour', 'g3.d1'] },
] as const

/** The same block with the garment type of each item replaced. Used to state what IS accepted; never applied by the application. */
const withTypes = (types: readonly unknown[]) => RETURNED_BLOCK.map((entry, index) => ({ ...entry, garment_type: types[index] }))
const VALID_TYPES = ['outerwear', 'bottom', 'footwear'] as const

/** The six ratings of that run. */
const DIMENSIONS = makeDimensions({ occasion: 'Good', formality: 'Good', style_preference_match: 'Fair', color: 'Good', seasonality: 'Good', style: 'Good' })

const observations = () => {
  const inspection = inspectObservations(OBSERVATIONS_RAW, { mode: 'outfit_items', garmentCount: 3 })
  if (inspection.value === null) throw new Error(`The observation fixture is not valid: ${inspection.problems.join(', ')}`)
  return inspection.value
}

let logs: LogCapture

beforeEach(() => {
  logs = captureLogs()
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('the outfit instruction says which garment types are allowed', () => {
  it('names the category list in the outfit rule, where it used to show an empty value', () => {
    expect(MODE_RULES.outfit_items).toContain('"garment_type":"<category>"')
    expect(MODE_RULES.outfit_items).not.toContain('"garment_type":""')
  })

  it('defines that category list once, in the system prompt, with exactly the values the application accepts', () => {
    // The observations of every mode use the same list plus `unclear`; an outfit item accepts the list without it.
    expect(OBSERVED_CATEGORIES).toEqual([...CATEGORIES, 'unclear'])
    expect(SYSTEM_PROMPT).toContain(`category: ${[...CATEGORIES, 'unclear'].join('|')}.`)
    expect(CATEGORIES).toEqual(['top', 'bottom', 'outerwear', 'dress', 'footwear', 'accessory', 'suiting', 'traditional_wear'])
  })

  it('sends the rule with an outfit request and with no other request', () => {
    const outfit = buildUserContext('Client Presentation', NO_PREFERENCES, undefined, { mode: 'outfit_items', count: 3 })
    expect(outfit).toContain('"garment_type":"<category>"')
    for (const [mode, count] of [['single', 1], ['same_garment_views', 3]] as const) {
      const other = buildUserContext('Client Presentation', NO_PREFERENCES, undefined, { mode, count })
      expect(other).not.toContain('outfit_components')
      expect(other).not.toContain('<category>')
    }
  })
})

describe('validation of the garment type is unchanged', () => {
  it('still refuses the block the live run returned, at its three garment types and nowhere else', () => {
    const parsed = outfitComponentsPayloadSchema.safeParse(RETURNED_BLOCK)
    expect(parsed.success).toBe(false)
    // Same three paths as under Zod 3. The issue code is Zod's own name, `invalid_enum_value` in Zod 3 and
    // `invalid_value` in Zod 4 (backlog G); the application never logs or shows it (only the paths).
    expect(parsed.error?.issues.map((issue) => `${issue.path.join('.')}:${issue.code}`)).toEqual([
      '0.garment_type:invalid_value',
      '1.garment_type:invalid_value',
      '2.garment_type:invalid_value',
    ])
    expect(() => validateOutfitComponents(RETURNED_BLOCK, 3)).toThrow()
  })

  it('makes the outfit section unavailable for that block and repairs nothing', () => {
    expect(buildOutfitComponents(RETURNED_BLOCK, 'outfit_items', 3, 'req-1', observations())).toEqual({ availability: 'unavailable', items: [] })
    // The application did not rewrite what it was given.
    expect(RETURNED_BLOCK.map((entry) => entry.garment_type)).toEqual(['Blazer', 'Dress trousers', 'Penny loafers'])
    // The drop is logged with schema paths only, never with the model's words.
    const event = logs.events().find((entry) => entry.event === 'outfit_components_unavailable')
    expect(event).toBeDefined()
    for (const word of ['Blazer', 'Dress trousers', 'Penny loafers', 'navy blazer']) expect(logs.text()).not.toContain(word)
  })

  it('accepts outerwear, bottom and footwear for the same three items', () => {
    expect(validateOutfitComponents(withTypes(VALID_TYPES), 3).map((entry) => `${entry.item}:${entry.garment_type}`)).toEqual(['1:outerwear', '2:bottom', '3:footwear'])
  })

  it('accepts each of the eight categories', () => {
    for (const category of CATEGORIES) expect(() => validateOutfitComponents(withTypes([category, 'bottom', 'footwear']), 3)).not.toThrow()
  })

  it.each([
    ['unclear, which only an observation may use', 'unclear'],
    ['a garment that is not a category', 'hat'],
    ['an empty string', ''],
    ['a category with a capital letter', 'Outerwear'],
    ['a category in capitals', 'FOOTWEAR'],
    ['a category with a space around it', ' top '],
    ['null', null],
    ['a number', 3],
    ['a list', ['top']],
  ])('refuses %s', (_label, value) => {
    expect(() => validateOutfitComponents(withTypes([value, 'bottom', 'footwear']), 3)).toThrow()
    expect(buildOutfitComponents(withTypes([value, 'bottom', 'footwear']), 'outfit_items', 3, undefined, observations())).toEqual({ availability: 'unavailable', items: [] })
  })

  it('refuses an item with no garment type at all', () => {
    const withoutType = RETURNED_BLOCK.map(({ garment_type: _dropped, ...rest }, index) => (index === 0 ? rest : { ...rest, garment_type: VALID_TYPES[index] }))
    expect(() => validateOutfitComponents(withoutType, 3)).toThrow()
  })

  it('refuses the whole block when one of three garment types is not a category', () => {
    const oneWrong = withTypes(['outerwear', 'Dress trousers', 'footwear'])
    expect(outfitComponentsPayloadSchema.safeParse(oneWrong).error?.issues.map((issue) => issue.path.join('.'))).toEqual(['1.garment_type'])
    expect(buildOutfitComponents(oneWrong, 'outfit_items', 3, undefined, observations())).toEqual({ availability: 'unavailable', items: [] })
  })
})

describe('three valid outfit items', () => {
  it('give three notes and three contributions, checked against their own observations', () => {
    const result = buildOutfitComponents(withTypes(VALID_TYPES), 'outfit_items', 3, undefined, observations())
    expect(result.availability).toBe('available')
    expect(result.contributions).toBe('available')
    expect(result.items.map((entry) => `${entry.item}:${entry.garment_type}`)).toEqual(['1:outerwear', '2:bottom', '3:footwear'])
    expect(result.items.map((entry) => entry.note)).toEqual(RETURNED_BLOCK.map((entry) => entry.note))
    expect(result.items.map((entry) => entry.contribution)).toEqual([
      { supports: ['occasion', 'formality', 'style', 'color'], tension: ['style_preference_match'], unclear: [], cites: ['g1.type', 'g1.colour', 'g1.d1'] },
      { supports: ['occasion', 'formality', 'style', 'color'], tension: ['style_preference_match'], unclear: [], cites: ['g2.type', 'g2.colour', 'g2.d3'] },
      { supports: ['occasion', 'formality', 'style', 'color', 'style_preference_match'], tension: [], unclear: [], cites: ['g3.type', 'g3.colour', 'g3.d1'] },
    ])
  })

  it('drop only the contribution of an item whose contribution is malformed, and keep its note', () => {
    const block = withTypes(VALID_TYPES).map((entry) => (entry.item === 2 ? { ...entry, cites: ['the creases'] } : entry))
    const result = buildOutfitComponents(block, 'outfit_items', 3, 'req-2', observations())
    expect(result.availability).toBe('available')
    expect(result.contributions).toBe('partial')
    expect(result.items).toHaveLength(3)
    expect(result.items[1]).toEqual({ item: 2, garment_type: 'bottom', assessment: 'Works well', note: RETURNED_BLOCK[1].note })
    expect(result.items[0].contribution).toBeDefined()
    expect(result.items[2].contribution).toBeDefined()
    expect(logs.events().find((entry) => entry.event === 'outfit_contributions_unavailable')).toMatchObject({ validation: 'partial', problem_codes: ['malformed_contribution'] })
  })

  it('drop the contribution of an item whose garment type contradicts its observation, and keep its note', () => {
    // A valid category, but not the one the observation of that image identified: the existing identity check, unchanged.
    const result = buildOutfitComponents(withTypes(['outerwear', 'bottom', 'top']), 'outfit_items', 3, undefined, observations())
    expect(result.contributions).toBe('partial')
    expect(result.items[2]).toEqual({ item: 3, garment_type: 'top', assessment: 'Works well', note: RETURNED_BLOCK[2].note })
  })
})

describe('the verdict is untouched', () => {
  it('is the same with a valid outfit block, with a refused one and with none', () => {
    const expected = computeVerdict(DIMENSIONS as unknown as Dimensions)
    expect(expected).toEqual({ overall_recommendation: 'Recommended', verdict_score: 3.8 })

    const valid = buildOutfitComponents(withTypes(VALID_TYPES), 'outfit_items', 3, undefined, observations())
    const refused = buildOutfitComponents(RETURNED_BLOCK, 'outfit_items', 3, undefined, observations())
    const results = [
      buildCompleteAnalysisResult(DIMENSIONS),
      buildCompleteAnalysisResult(DIMENSIONS, undefined, { garmentMode: 'outfit_items', outfitComponents: valid, observations: observations() }),
      buildCompleteAnalysisResult(DIMENSIONS, undefined, { garmentMode: 'outfit_items', outfitComponents: refused, observations: observations() }),
    ]
    for (const result of results) {
      expect({ overall_recommendation: result.overall_recommendation, verdict_score: result.verdict_score }).toEqual(expected)
      expect(result.dimensions).toEqual(DIMENSIONS)
    }
    expect(results[1].outfit_components?.contributions).toBe('available')
    expect(results[2].outfit_components).toEqual({ availability: 'unavailable', items: [] })
  })
})

describe('only the outfit prompt changed', () => {
  it('keeps the prompt versions of a single garment and of several views, and gives the outfit prompt a new one', () => {
    expect(computeAnalysisPromptVersion(SYSTEM_PROMPT, 'single')).toBe('5a46417ea17e')
    expect(computeAnalysisPromptVersion(SYSTEM_PROMPT, 'same_garment_views')).toBe('6a8b1dc5424f')
    expect(computeAnalysisPromptVersion(SYSTEM_PROMPT, 'outfit_items')).toBe('0e83c8874060')
    // The version the failed live run was sent with. A recording that carries it was made with the old instruction.
    expect(computeAnalysisPromptVersion(SYSTEM_PROMPT, 'outfit_items')).not.toBe('a16c1bb5794a')
  })

  it('leaves the views rule and the single-garment line exactly as they were', () => {
    expect(MODE_RULES.same_garment_views).toBe('Observe each view on its own; combine them as evidence about one item and claim no feature no view shows. Add observations.views {"same_garment":"yes|no|unclear","differences":[],"conflicts":""}: differences max 3 of detail_hidden (one view only, not a conflict)|colour_lighting|different_item. Unless yes, explain conflicts (max 100 chars) and lower affected confidence.')
    expect(buildUserContext('Office Work', NO_PREFERENCES).split('\n')[0]).toBe('Image mode: single. Garment image 1 shows one garment.')
  })

  it('ignores an outfit block in the other two modes, as before', () => {
    for (const mode of ['single', 'same_garment_views'] as const) {
      expect(buildOutfitComponents(withTypes(VALID_TYPES), mode, 3, undefined, observations())).toEqual({ availability: 'not_applicable', items: [] })
      expect(buildOutfitComponents(RETURNED_BLOCK, mode, 3, undefined, observations())).toEqual({ availability: 'not_applicable', items: [] })
    }
  })
})

describe('the prompt still fits the text bound', () => {
  const BOUND = 8_000

  it('stays within 8,000 bytes in every mode and for every occasion, including the longest one a benchmark may carry', () => {
    for (const mode of GARMENT_MODES) {
      for (const occasion of occasionsToCheck()) expect({ mode, fits: promptTextBytes(mode, occasion, SYSTEM_PROMPT) <= BOUND }).toEqual({ mode, fits: true })
    }
  })

  it('records the worst case of each mode: only the outfit mode grew, by the ten bytes of the placeholder', () => {
    const worst = Object.fromEntries(GARMENT_MODES.map((mode) => [mode, Math.max(...occasionsToCheck().map((occasion) => promptTextBytes(mode, occasion, SYSTEM_PROMPT)))]))
    // Before the correction: single 7,532, same_garment_views 7,961, outfit_items 7,989.
    expect(worst).toEqual({ single: 7_532, same_garment_views: 7_961, outfit_items: 7_999 })
    expect(worstCasePromptBytes(SYSTEM_PROMPT)).toMatchObject({ bytes: 7_999, mode: 'outfit_items' })
    // One byte is left. Anything added to the outfit prompt needs room made for it first.
    expect(BOUND - worst.outfit_items).toBe(1)
  })
})
