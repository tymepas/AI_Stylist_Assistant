/**
 * The runtime check of the analysis text bound.
 *
 * The spend reservation assumes at most `maxTextInputTokens` text tokens. The
 * budget tests measure the largest request the API accepts; this check
 * refuses, before any call, a request whose assembled text does not fit (for
 * example after a prompt edit that skipped the budget tests). The bound is
 * compared with UTF-8 bytes, which is a conservative stand-in for tokens, not
 * a tokenizer measurement. Images are not text and are never counted. OpenAI
 * is mocked; nothing is sent.
 */

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { readFileSync } from 'node:fs'
import path from 'node:path'

jest.mock('server-only', () => ({}), { virtual: true })

import { GARMENT_MODES, MAX_GARMENT_IMAGES, type GarmentMode } from '@/lib/constants/garmentModes'
import { parseStyleProfile } from '@/lib/services/analysisService'
import { aiStyleProfileResultSchema, validateAIStyleProfile } from '@/lib/services/openai/aiStyleProfileSchema'
import { analyzeWithOpenAI, buildAnalysisContent, buildUserContext, OpenAIAnalysisError } from '@/lib/services/openai/openAIAnalysisService'
import { analysisTextBytes, fitsTextBound, PROMPT_FRAMING_ALLOWANCE_BYTES } from '@/lib/services/openai/promptTextBudget'
import { resolveModelConfig, SUPPORTED_MODEL_IDS, type SupportedModelId } from '@/lib/services/openai/modelConfig'
import type { InputContentPart } from '@/lib/services/openai/responsesClient'
import { MAX_STYLE_PROFILE_BYTES, utf8ByteLength } from '@/lib/services/requestLimits'
import type { AIStyleProfile, StyleProfile } from '@/types/schema'
import { allRated, makePng, openAIResponse } from '../helpers/fixtures'
import { aiProfile, FRAMING_ALLOWANCE, occasionsToCheck, promptTextBytes, styleProfile, worstCaseContent, worstCasePromptBytes } from '../helpers/promptBudget'
import { captureLogs } from '../logging/logTestUtils'

const SYSTEM_PROMPT = readFileSync(path.join(process.cwd(), 'memory', 'SYSTEM_PROMPT.md'), 'utf8')
/** The analysis text bound of both supported models. This file never changes it; a test below pins it. */
const BOUND = 8_000
const OCCASION = 'Office Work'
const MARKER = 'PRIVATE-STYLE-MARKER'
const NO_PREFERENCES: StyleProfile = { preferredStyles: [], favoriteColors: [], occasionPreferences: [] }
const originalEnv = { ...process.env }

/**
 * A style preference that brings the request text to exactly `target` bytes. It is filled with `filler`
 * (one byte per character by default, or a multibyte character) and completed with single bytes.
 */
function preferenceFor(target: number, filler = 'a'): string {
  const contentWith = (preference: string) => buildAnalysisContent(buildUserContext(OCCASION, { ...NO_PREFERENCES, preferredStyles: [preference] }), 'p', 'g')
  const room = target - analysisTextBytes(SYSTEM_PROMPT, contentWith(MARKER))
  const width = utf8ByteLength(filler)
  const preference = MARKER + filler.repeat(Math.floor(room / width)) + 'a'.repeat(room % width)
  expect(analysisTextBytes(SYSTEM_PROMPT, contentWith(preference))).toBe(target)
  return preference
}

type AnalyzeOptions = Partial<Parameters<typeof analyzeWithOpenAI>[0]>

function analyze(preference: string, options: AnalyzeOptions = {}) {
  return analyzeWithOpenAI({
    photo: makePng(),
    garment: makePng(),
    occasion: OCCASION,
    styleProfile: { ...NO_PREFERENCES, preferredStyles: [preference] },
    requestId: 'req-bound',
    ...options,
  })
}

interface SentBody {
  model: string
  instructions: string
  input: Array<{ content: InputContentPart[] }>
}

function mockCompleteResponse() {
  return jest.spyOn(global, 'fetch').mockImplementation(async () => openAIResponse({ status: 'complete', dimensions: allRated('Good') }))
}

function sentBody(fetchMock: ReturnType<typeof mockCompleteResponse>, call = 0): SentBody {
  return JSON.parse(String(fetchMock.mock.calls[call][1]?.body)) as SentBody
}

beforeEach(() => {
  process.env = { ...originalEnv, OPENAI_API_KEY: 'sk-test-fake-key-bound-0000', OPENAI_MODEL: 'gpt-6.1-terra' }
})

afterEach(() => {
  process.env = { ...originalEnv }
  jest.restoreAllMocks()
})

describe('the measurement', () => {
  it('counts the instructions, every text part and the framing allowance, in UTF-8 bytes', () => {
    const content: InputContentPart[] = [{ type: 'input_text', text: 'ab€' }, { type: 'input_text', text: 'Person image:' }]
    expect(analysisTextBytes('xyz', content)).toBe(3 + 5 + 13 + PROMPT_FRAMING_ALLOWANCE_BYTES)
    expect(PROMPT_FRAMING_ALLOWANCE_BYTES).toBe(200)
    expect(FRAMING_ALLOWANCE).toBe(PROMPT_FRAMING_ALLOWANCE_BYTES)
  })

  it('counts multibyte text by its bytes, never by its characters', () => {
    // One, two, three and four UTF-8 bytes; the last is two UTF-16 units.
    const text = 'aé€😀'
    expect(text.length).toBe(5)
    expect(analysisTextBytes('', [{ type: 'input_text', text }])).toBe(1 + 2 + 3 + 4 + PROMPT_FRAMING_ALLOWANCE_BYTES)
    expect(analysisTextBytes('é€😀', [])).toBe(2 + 3 + 4 + PROMPT_FRAMING_ALLOWANCE_BYTES)
  })

  it('never counts an image or its base64 data: images have their own reservation bound', () => {
    const small = buildAnalysisContent('context', 'data:image/png;base64,AA==', ['data:image/png;base64,AA=='])
    const large = buildAnalysisContent('context', `data:image/png;base64,${'A'.repeat(500_000)}`, [`data:image/png;base64,${'B'.repeat(500_000)}`])
    expect(analysisTextBytes(SYSTEM_PROMPT, large)).toBe(analysisTextBytes(SYSTEM_PROMPT, small))
    expect(analysisTextBytes(SYSTEM_PROMPT, small)).toBe(utf8ByteLength(SYSTEM_PROMPT) + utf8ByteLength('context') + utf8ByteLength('Person image:Garment image 1:') + 200)
  })

  it('is the measurement of the budget helper, so the tested worst case is what the runtime check sees', () => {
    const worst = worstCasePromptBytes()
    expect(analysisTextBytes(SYSTEM_PROMPT, worstCaseContent(worst.mode, worst.occasion))).toBe(worst.bytes)
  })

  it('fits at exactly the bound and not one byte above it', () => {
    const content: InputContentPart[] = [{ type: 'input_text', text: 'a'.repeat(BOUND - 200 - 1) }]
    expect(analysisTextBytes('b', content)).toBe(BOUND)
    expect(fitsTextBound('b', content, BOUND)).toBe(true)
    expect(fitsTextBound('bb', content, BOUND)).toBe(false)
  })

  it('uses the released analysis bound of both supported models, which this check does not change', () => {
    for (const model of SUPPORTED_MODEL_IDS) expect(resolveModelConfig(model)!.operations.analysis.maxTextInputTokens).toBe(BOUND)
  })
})

describe('the largest request the API accepts, measured as the runtime check measures it', () => {
  const measured = (mode: GarmentMode, occasion: string) => analysisTextBytes(SYSTEM_PROMPT, worstCaseContent(mode, occasion))

  it('reproduces the released worst case: 7,999 bytes, in outfit mode', () => {
    const worst = Object.fromEntries(GARMENT_MODES.map((mode) => [mode, Math.max(...occasionsToCheck().map((occasion) => measured(mode, occasion)))]))
    expect(worst).toEqual({ single: 7_532, same_garment_views: 7_961, outfit_items: 7_999 })
    expect(worstCasePromptBytes()).toMatchObject({ bytes: 7_999, mode: 'outfit_items' })
  })

  it('fits the bound of both models in every mode and for every occasion', () => {
    for (const model of SUPPORTED_MODEL_IDS) {
      const bound = resolveModelConfig(model)!.operations.analysis.maxTextInputTokens
      for (const mode of GARMENT_MODES) {
        for (const occasion of occasionsToCheck()) {
          expect({ model, mode, occasion, fits: fitsTextBound(SYSTEM_PROMPT, worstCaseContent(mode, occasion), bound) }).toMatchObject({ fits: true })
          expect(measured(mode, occasion)).toBe(promptTextBytes(mode, occasion))
        }
      }
    }
  })

  it('the style preferences, the Style DNA context and both together each fit', () => {
    const { mode, occasion } = worstCasePromptBytes()
    const bytes = (preferences: StyleProfile, dna?: AIStyleProfile) =>
      analysisTextBytes(SYSTEM_PROMPT, buildAnalysisContent(buildUserContext(occasion, preferences, dna, { mode, count: MAX_GARMENT_IMAGES }), 'p', ['g', 'g', 'g'], mode))
    const neither = bytes(NO_PREFERENCES)
    const preferencesOnly = bytes(styleProfile)
    const dnaOnly = bytes(NO_PREFERENCES, aiProfile)
    const both = bytes(styleProfile, aiProfile)
    expect(both).toBe(7_999)
    expect(neither).toBeLessThan(dnaOnly)
    expect(dnaOnly).toBeLessThan(preferencesOnly)
    expect(preferencesOnly).toBeLessThan(both)
    for (const value of [neither, preferencesOnly, dnaOnly, both]) expect(value).toBeLessThanOrEqual(BOUND)
  })

  it('the style-profile input is the largest the route accepts, and no other shape at the limit adds more text', () => {
    const serialized = JSON.stringify(styleProfile)
    expect(utf8ByteLength(serialized)).toBe(MAX_STYLE_PROFILE_BYTES)
    expect(parseStyleProfile(serialized).valid).toBe(true)
    // One more byte of the same field is refused by the route's own parser.
    expect(parseStyleProfile(JSON.stringify({ ...styleProfile, preferredStyles: [`${styleProfile.preferredStyles[0]}a`] })).valid).toBe(false)

    const contextBytes = (profile: StyleProfile) => utf8ByteLength(buildUserContext(OCCASION, profile))
    const largest = contextBytes(styleProfile)
    // Other ways to spend the same 2,048 bytes: each is grown to the last size the parser accepts.
    const shapes: Array<(n: number) => StyleProfile> = [
      (n) => ({ preferredStyles: ['a'.repeat(n)], favoriteColors: ['a'.repeat(n)], occasionPreferences: ['a'.repeat(n)] }),
      (n) => ({ ...NO_PREFERENCES, preferredStyles: Array.from({ length: n }, () => 'a') }),
      (n) => ({ ...NO_PREFERENCES, favoriteColors: ['é'.repeat(n)] }),
      (n) => ({ ...NO_PREFERENCES, occasionPreferences: ['😀'.repeat(n)] }),
      (n) => ({ ...NO_PREFERENCES, preferredStyles: [Array.from({ length: n }, () => 'a').join(' ')] }),
      (n) => ({ preferredStyles: ['€'.repeat(n)], favoriteColors: ['a'], occasionPreferences: ['a'] }),
    ]
    for (const shape of shapes) {
      let size = 1
      while (parseStyleProfile(JSON.stringify(shape(size + 1))).valid) size += 1
      expect(utf8ByteLength(JSON.stringify(shape(size)))).toBeLessThanOrEqual(MAX_STYLE_PROFILE_BYTES)
      expect(contextBytes(shape(size))).toBeLessThanOrEqual(largest)
    }
  })

  it('the Style DNA input holds the longest value the schema accepts for every field that reaches the prompt', () => {
    expect(() => validateAIStyleProfile(aiProfile)).not.toThrow()
    const { coloring, proportions, aesthetic_signals: aesthetic, style_keywords: keywords } = aiStyleProfileResultSchema.options[0].shape
    const longest = (values: readonly string[]) => Math.max(...values.map((value) => value.length))
    expect(aiProfile.coloring.skin_tone_depth.length).toBe(longest(coloring.shape.skin_tone_depth.unwrap().options))
    expect(aiProfile.coloring.skin_tone_undertone.length).toBe(longest(coloring.shape.skin_tone_undertone.unwrap().options))
    expect(aiProfile.aesthetic_signals.current_outfit_formality.length).toBe(longest(aesthetic.shape.current_outfit_formality.unwrap().options))
    expect(aiProfile.proportions.frame_width.length).toBe(longest(proportions.shape.frame_width.unwrap().options))
    expect(aiProfile.proportions.torso_length.length).toBe(longest(proportions.shape.torso_length.unwrap().options))
    expect(aiProfile.proportions.shoulder_breadth.length).toBe(longest(proportions.shape.shoulder_breadth.unwrap().options))
    for (const { keyword } of aiProfile.style_keywords) expect(keyword.length).toBe(longest(keywords.element.shape.keyword.options))
    expect(String(aiProfile.coloring.high_contrast).length).toBe(Math.max('true'.length, 'false'.length))

    // The free text and the list are at their limits: one more character or one more keyword is refused.
    expect(() => validateAIStyleProfile({ ...aiProfile, coloring: { ...aiProfile.coloring, hair_color: `${aiProfile.coloring.hair_color}€` } })).toThrow()
    expect(() => validateAIStyleProfile({ ...aiProfile, style_keywords: [...aiProfile.style_keywords, aiProfile.style_keywords[0]] })).toThrow()
    // A character of four UTF-8 bytes takes two of the 40 units, so it holds fewer bytes than the filler used.
    expect(utf8ByteLength('😀'.repeat(20))).toBeLessThan(utf8ByteLength(aiProfile.coloring.hair_color))
  })
})

describe('the runtime check before the call', () => {
  it.each(SUPPORTED_MODEL_IDS)('sends a request whose text is exactly the bound (%s)', async (model) => {
    process.env.OPENAI_MODEL = model
    const fetchMock = mockCompleteResponse()
    await expect(analyze(preferenceFor(BOUND))).resolves.toMatchObject({ status: 'complete' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // The text sent is the text measured: nothing was dropped or shortened.
    const sent = sentBody(fetchMock)
    expect(sent.instructions).toBe(SYSTEM_PROMPT)
    expect(analysisTextBytes(sent.instructions, sent.input[0].content)).toBe(BOUND)
  })

  it.each(SUPPORTED_MODEL_IDS)('refuses a request one byte over the bound with a configuration error and makes no call (%s)', async (model) => {
    process.env.OPENAI_MODEL = model
    const logs = captureLogs()
    const fetchMock = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'))
    const failure = await analyze(preferenceFor(BOUND + 1)).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(OpenAIAnalysisError)
    expect(failure).toMatchObject({ code: 'configuration_error', status: undefined })
    expect(fetchMock).not.toHaveBeenCalled()

    // One safe event names the issue; no prompt text and no user input is logged.
    const configEvents = logs.events().filter((event) => event.event === 'openai_config_invalid')
    expect(configEvents).toEqual([expect.objectContaining({ request_id: 'req-bound', operation: 'analysis', error_code: 'configuration_error', config_issue: 'prompt_text_over_bound' })])
    expect(logs.events().some((event) => event.event === 'openai_request_started')).toBe(false)
    expect(logs.text()).not.toContain(MARKER)
    expect(logs.text()).not.toContain('Verdict AI')
    expect(logs.text()).not.toContain('Style preferences')
    expect(logs.text()).not.toContain('sk-test-fake-key-bound-0000')
  })

  it('refuses far larger text the same way, without truncating it and without a second attempt', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'))
    captureLogs()
    await expect(analyze(MARKER + 'a'.repeat(50_000))).rejects.toMatchObject({ code: 'configuration_error' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([['three-byte', '€'], ['four-byte', '😀'], ['two-byte', 'é']])('measures %s characters in bytes: exactly the bound is sent, one byte more is refused', async (_name, filler) => {
    const fetchMock = mockCompleteResponse()
    captureLogs()
    await expect(analyze(preferenceFor(BOUND, filler))).resolves.toMatchObject({ status: 'complete' })
    const sent = sentBody(fetchMock)
    expect(analysisTextBytes(sent.instructions, sent.input[0].content)).toBe(BOUND)
    // Counted in characters the same text is well under the bound; only its bytes reach it.
    const characters = sent.instructions.length + sent.input[0].content.reduce((total, part) => total + (part.type === 'input_text' ? part.text.length : 0), 0)
    expect(characters + PROMPT_FRAMING_ALLOWANCE_BYTES).toBeLessThan(BOUND)

    await expect(analyze(preferenceFor(BOUND + 1, filler))).rejects.toMatchObject({ code: 'configuration_error' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each(GARMENT_MODES)('sends the largest accepted request for every occasion, unchanged (%s)', async (mode) => {
    const fetchMock = mockCompleteResponse()
    const extraGarments = mode === 'single' ? [] : Array.from({ length: MAX_GARMENT_IMAGES - 1 }, () => makePng())
    const occasions = occasionsToCheck()
    for (const occasion of occasions) {
      // What the model answers is not under test here; only that the request was sent, and with which text.
      await analyzeWithOpenAI({ photo: makePng(), garment: makePng(), extraGarments, garmentMode: mode, occasion, styleProfile, aiStyleProfile: aiProfile as AIStyleProfile, requestId: 'req-largest' }).catch(() => undefined)
    }
    expect(fetchMock).toHaveBeenCalledTimes(occasions.length)
    occasions.forEach((occasion, index) => {
      const sent = sentBody(fetchMock, index)
      const bytes = analysisTextBytes(sent.instructions, sent.input[0].content)
      expect(bytes).toBe(promptTextBytes(mode, occasion))
      expect(bytes).toBeLessThanOrEqual(BOUND)
      // The images are sent, and none of their data was counted as text.
      expect(sent.input[0].content.filter((part) => part.type === 'input_image')).toHaveLength(mode === 'single' ? 2 : 1 + MAX_GARMENT_IMAGES)
    })
  })

  it('applies the bound of the model a benchmark run selects, not of the configured one', async () => {
    // Both supported models have the same bound, so this shows which configuration is used, not two different limits.
    process.env.OPENAI_MODEL = 'gpt-4.1'
    const override: SupportedModelId = 'gpt-6.1-terra'
    const fetchMock = mockCompleteResponse()
    captureLogs()
    await expect(analyze(preferenceFor(BOUND), { runOverrides: { model: override }, analysisMode: 'benchmark' })).resolves.toMatchObject({ status: 'complete' })
    expect(sentBody(fetchMock).model).toBe(override)
    expect(analysisTextBytes(sentBody(fetchMock).instructions, sentBody(fetchMock).input[0].content)).toBe(resolveModelConfig(override)!.operations.analysis.maxTextInputTokens)

    await expect(analyze(preferenceFor(BOUND + 1), { runOverrides: { model: override }, analysisMode: 'benchmark' })).rejects.toMatchObject({ code: 'configuration_error' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
