/**
 * Zod 4 migration (backlog G): the contracts that the upgrade from Zod 3.25.67
 * to 4.6.7 could have changed, pinned with synthetic inputs. (4.6.6 is the first
 * patched release; 4.6.7 has the same code and a verifiable provenance chain.)
 *
 * - String lengths are measured in UTF-16 code units, as under Zod 3, through
 *   lib/services/validation/utf16Length.ts (Zod 4 itself counts code points).
 * - Enum-keyed records that allow a subset of keys stay partial.
 * - Strict objects, optional and nullable fields, discriminated unions,
 *   defaults, refinements and the preprocess alias behave as before.
 * - Numbers: what JSON can carry is judged as before; Zod 4's own tightening
 *   (Infinity, unsafe integers) is recorded where it applies.
 * - Diagnostics: the safe logger still reports paths only, and a collection
 *   above its bound is now refused before its elements are parsed (the fix of
 *   GHSA-mrhx-c7xc-m3w5).
 */

import { describe, expect, it, jest } from '@jest/globals'
import { readFileSync } from 'node:fs'
import path from 'node:path'

jest.mock('server-only', () => ({}), { virtual: true })

import { z } from 'zod'
import { utf16Bound, utf16Max, utf16Min } from '@/lib/services/validation/utf16Length'
import { shoppingAdvisorPayloadSchema } from '@/lib/services/openai/shoppingRecommendationSchema'
import { inspectObservations, observationsPayloadSchema } from '@/lib/services/openai/observationsSchema'
import { inspectContributions, outfitComponentsPayloadSchema, parseOutfitComponents } from '@/lib/services/openai/outfitComponentsSchema'
import { dimensionEvidenceSchema } from '@/lib/services/openai/ratingEvidenceSchema'
import { rawOpenAIAnalysisSchema } from '@/lib/services/openai/openAIAnalysisSchema'
import { aiStyleProfileResultSchema, validateAIStyleProfile } from '@/lib/services/openai/aiStyleProfileSchema'
import { summarizeValidationIssues } from '@/lib/observability/safeLogger'
import { manifestSchema } from '@/benchmark/harness'
import { recordingSchema } from '@/evaluation/recording'
import { datasetPaths, loadCases } from '@/evaluation/load'
import { describeSchema } from '../helpers/zodFingerprint'
import { VALID_RECOMMENDATION, allRated } from '../helpers/fixtures'

const ROOT = process.cwd()
const EMOJI = '😀' // one code point, two UTF-16 units
const units = (n: number) => 'a'.repeat(n)
/** `n` UTF-16 units made of emoji (n even): n/2 code points. */
const emojiUnits = (n: number) => EMOJI.repeat(n / 2)

describe('the installed Zod', () => {
  it('is the pinned, patched 4.6.7 and nothing else', () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
    const lock = JSON.parse(readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'))
    expect(pkg.dependencies.zod).toBe('4.6.7')
    expect(lock.packages['node_modules/zod'].version).toBe('4.6.7')
    expect(Object.keys(lock.packages).filter((key) => /(^|\/)node_modules\/zod$/.test(key))).toEqual(['node_modules/zod'])
    expect(JSON.parse(readFileSync(require.resolve('zod/package.json'), 'utf8')).version).toBe('4.6.7')
  })

  it('no longer carries the audit exception for GHSA-mrhx-c7xc-m3w5', () => {
    const exceptions = JSON.parse(readFileSync(path.join(ROOT, 'security', 'audit-exceptions.json'), 'utf8'))
    expect(JSON.stringify(exceptions.exceptions)).not.toContain('GHSA-mrhx-c7xc-m3w5')
    expect(exceptions.exceptions.filter((entry: { package: string }) => entry.package === 'zod')).toEqual([])
  })
})

describe('string lengths in UTF-16 code units, as under Zod 3', () => {
  const bounded = z.string().trim().check(utf16Min(2), utf16Max(4))

  it('accepts and refuses exactly at the UTF-16 bounds, whatever the alphabet', () => {
    expect(bounded.safeParse('ab').success).toBe(true)
    expect(bounded.safeParse('abcd').success).toBe(true)
    expect(bounded.safeParse('a').success).toBe(false)
    expect(bounded.safeParse('abcde').success).toBe(false)
    expect(bounded.safeParse('éé').success).toBe(true) // BMP: one unit each
    expect(bounded.safeParse(EMOJI).success).toBe(true) // 2 units, 1 code point: Zod 4's own min(2) would refuse it
    expect(bounded.safeParse(EMOJI.repeat(2)).success).toBe(true) // 4 units
    expect(bounded.safeParse(EMOJI.repeat(3)).success).toBe(false) // 6 units, 3 code points: Zod 4's own max(4) would accept it
    expect(bounded.safeParse('éé').success).toBe(true) // combining marks count as units, as before
  })

  it('runs after trim, as before, and reports the standard issue at the string\'s own path', () => {
    expect(bounded.safeParse('  ab  ')).toEqual({ success: true, data: 'ab' })
    const result = z.object({ title: bounded }).strict().safeParse({ title: ' a ' })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => [issue.code, issue.path.join('.')])).toEqual([['too_small', 'title']])
    const big = z.object({ title: bounded }).strict().safeParse({ title: 'abcdef' })
    expect(big.error?.issues.map((issue) => [issue.code, issue.path.join('.')])).toEqual([['too_big', 'title']])
  })

  it('keeps the order of trim, the bounds and a regex, and reports each failing check', () => {
    const withRegex = z.string().trim().check(utf16Min(2), utf16Max(4)).regex(/^a/)
    expect(withRegex.safeParse('  abc  ')).toEqual({ success: true, data: 'abc' })
    expect(withRegex.safeParse(' bcdefg ').error?.issues.map((issue) => issue.code)).toEqual(['too_big', 'invalid_format'])
    expect(withRegex.safeParse(' b ').error?.issues.map((issue) => issue.code)).toEqual(['too_small', 'invalid_format'])
  })

  it('never puts the rejected text in an issue, its message or the logged summary', () => {
    const result = z.object({ note: z.string().check(utf16Max(4)) }).strict().safeParse({ note: 'SECRET-MODEL-TEXT' })
    expect(result.success).toBe(false)
    expect(result.error?.issues.every((issue) => !('input' in issue))).toBe(true)
    expect(JSON.stringify(result.error?.issues)).not.toContain('SECRET')
    expect(result.error?.message).not.toContain('SECRET')
    expect(JSON.stringify(summarizeValidationIssues(result.error))).not.toContain('SECRET')
  })

  it('leaves every collection bound a native Zod check, where the advisory fix applies', () => {
    const description = describeSchema(observationsPayloadSchema) as { shape: { images: { type: string; max: number; element: { shape: { details: { type: string; max: number; element: unknown } } } } } }
    expect(description.shape.images).toMatchObject({ type: 'ZodArray', max: 3 })
    expect(description.shape.images.element.shape.details).toMatchObject({ type: 'ZodArray', max: 3 })
    expect(description.shape.images.element.shape.details.element).toEqual({ type: 'ZodString', checks: [{ kind: 'trim', value: null }, { kind: 'min', value: 3 }, { kind: 'max', value: 48 }] })
  })

  it('is what Zod 4 would not do on its own: its native bounds count code points', () => {
    expect(z.string().max(4).safeParse(EMOJI.repeat(3)).success).toBe(true)
    expect(z.string().min(2).safeParse(EMOJI).success).toBe(false)
  })

  it('applies to the AI output schemas at their recorded bounds', () => {
    const title = (text: string) => shoppingAdvisorPayloadSchema.safeParse({ recommendations: [{ ...VALID_RECOMMENDATION, title: text }] }).success
    expect([title(units(80)), title(emojiUnits(80)), title(units(81)), title(EMOJI.repeat(41)), title(EMOJI)]).toEqual([true, true, false, false, true])
    const note = (text: string) => outfitComponentsPayloadSchema.safeParse([1, 2].map((item) => ({ item, garment_type: 'top', assessment: 'Works', note: text }))).success
    expect([note(units(240)), note(emojiUnits(240)), note(EMOJI.repeat(121)), note(EMOJI.repeat(4)), note(EMOJI.repeat(3) + 'a')]).toEqual([true, true, false, true, false])
    const garment = (text: string | null) => observationsPayloadSchema.safeParse({ images: [{ image: 1, garment: text, category: 'top', identification: 'observed', colours: { dominant: ['navy'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: [], limits: [] }] }).success
    expect([garment(null), garment(EMOJI), garment(emojiUnits(32)), garment(EMOJI.repeat(17))]).toEqual([true, true, true, false])
    const missing = (text: string) => dimensionEvidenceSchema.safeParse({ sources: ['occasion'], cites: [], support: 'partial', missing: text }).success
    expect([missing(emojiUnits(80)), missing(EMOJI.repeat(41))]).toEqual([true, false])
    const reason = (text: string) => rawOpenAIAnalysisSchema.safeParse({ status: 'complete', dimensions: { ...allRated('Good'), color: { rating: 'Good', reason: text, confidence: 'High' } } }).success
    expect([reason(EMOJI), reason('   ')]).toEqual([true, false])
  })

  it('leaves no native Zod string bound in any schema of the application or the evaluation tooling', () => {
    const files = [
      'benchmark/harness.ts', 'evaluation/recording.ts', 'evaluation/reference.ts', 'lib/services/analysisResponseValidation.ts', 'lib/services/savedSummaryService.ts',
      'lib/services/openai/aiStyleProfileSchema.ts', 'lib/services/openai/observationsSchema.ts', 'lib/services/openai/openAIAnalysisSchema.ts',
      'lib/services/openai/outfitComponentsSchema.ts', 'lib/services/openai/ratingEvidenceSchema.ts', 'lib/services/openai/shoppingRecommendationSchema.ts',
    ]
    for (const file of files) {
      const source = readFileSync(path.join(ROOT, file), 'utf8')
      // A string chain: `z.string()` or `z\n  .string()`, then any calls without nested parentheses, then a length bound.
      expect(source).not.toMatch(/z\s*\.string\(\)(?:\s*\.(?:trim|regex|nullable|optional)\([^()]*\))*\s*\.(?:min|max|length)\(/)
    }
    for (const schema of [rawOpenAIAnalysisSchema, shoppingAdvisorPayloadSchema, outfitComponentsPayloadSchema, observationsPayloadSchema, dimensionEvidenceSchema, aiStyleProfileResultSchema]) {
      expect(JSON.stringify(describeSchema(schema))).not.toContain('code_point')
    }
  })

  it('registers each check with its bound and nothing else', () => {
    expect(utf16Bound(utf16Max(80))).toEqual({ kind: 'max', value: 80 })
    expect(utf16Bound(utf16Min(2))).toEqual({ kind: 'min', value: 2 })
    expect(utf16Bound(z.check<string>(() => undefined))).toBeUndefined()
    expect(utf16Bound(null)).toBeUndefined()
  })
})

describe('object, record, union and default semantics', () => {
  const baseCase = () => JSON.parse(readFileSync(datasetPaths(ROOT, 'scenarios-v4').casesPath, 'utf8')).cases[0] as Record<string, any>
  const manifest = (change: (c: Record<string, any>) => void) => {
    const c = baseCase()
    change(c)
    return manifestSchema.safeParse({ version: 1, cases: [c] })
  }

  it('keeps enum-keyed dimension ratings partial: any subset of the six, never a key outside them', () => {
    expect(manifest((c) => { c.expected.dimension_ratings = {} }).success).toBe(true)
    expect(manifest((c) => { c.expected.dimension_ratings = { occasion: ['Good'] } }).success).toBe(true)
    expect(manifest((c) => { c.expected.dimension_ratings = Object.fromEntries(['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'].map((key) => [key, ['Good']])) }).success).toBe(true)
    expect(manifest((c) => { c.expected.dimension_ratings = { shine: ['Good'] } }).success).toBe(false)
    expect(manifest((c) => { c.expected.dimension_ratings = { occasion: [] } }).success).toBe(false)
    const partial = manifest((c) => { c.expected.dimension_ratings = { color: ['Fair'] } })
    expect(partial.success && partial.data.cases[0].expected.dimension_ratings).toEqual({ color: ['Fair'] })
  })

  it('fills the manifest defaults exactly as before, adding no other field', () => {
    const parsed = manifest((c) => { delete c.style_profile; c.expected = {}; c.labels = { garment_category: 'top' } })
    expect(parsed.success).toBe(true)
    const [entry] = parsed.success ? parsed.data.cases : []
    expect(entry.style_profile).toEqual({ preferredStyles: [], favoriteColors: [], occasionPreferences: [] })
    expect(entry.expected).toEqual({ acceptable_bands: [], should_abstain: false, key_facts: [], forbidden_claims: [] })
    expect(entry.labels).toEqual({ garment_category: 'top', verified: false })
  })

  it('still refuses unknown keys in every strict object, and still runs the refinements', () => {
    expect(manifest((c) => { c.extra = 1 }).success).toBe(false)
    expect(manifest((c) => { c.photo = '/abs/photo.jpg' }).success).toBe(false)
    expect(manifest((c) => { c.photo = 'a/../photo.jpg' }).success).toBe(false)
    expect(manifest((c) => { c.photo = 'photo.gif' }).success).toBe(false)
    expect(rawOpenAIAnalysisSchema.safeParse({ status: 'complete', dimensions: allRated('Good'), verdict: 'Recommended' }).success).toBe(false)
    expect(shoppingAdvisorPayloadSchema.safeParse({ recommendations: [{ ...VALID_RECOMMENDATION, price: 1 }] }).success).toBe(false)
    const dna = loadCases(datasetPaths(ROOT, 'scenarios-v4').casesPath).find((entry) => entry.style_dna)!.style_dna!.profile
    expect(() => validateAIStyleProfile({ ...dna, extra: 1 })).toThrow()
    expect(validateAIStyleProfile(JSON.parse(JSON.stringify(dna)))).toEqual(dna)
  })

  it('keeps the discriminated unions: each branch on its own terms', () => {
    expect(rawOpenAIAnalysisSchema.safeParse({ status: 'unable_to_analyze', reason: 'No person visible.', confidence: 'Low', next_step: 'Retake.' }).success).toBe(true)
    expect(rawOpenAIAnalysisSchema.safeParse({ status: 'unable_to_analyze', reason: 'x', confidence: 'Medium', next_step: 'y' }).success).toBe(false)
    expect(rawOpenAIAnalysisSchema.safeParse({ status: 'partial', dimensions: allRated('Good') }).success).toBe(false)
    // An optional block that is present as undefined is the same as absent, as before.
    expect(rawOpenAIAnalysisSchema.safeParse({ status: 'complete', dimensions: allRated('Good'), observations: undefined }).success).toBe(true)
  })

  it('keeps the colour alias of outfit contributions (a preprocess step)', () => {
    const parsed = parseOutfitComponents([1, 2].map((item) => ({ item, garment_type: 'top', assessment: 'Works', note: 'A clean piece for the day.', supports: ['colour'], cites: [`g${item}.colour`] })), 2)
    expect(parsed.map((entry) => entry.supports)).toEqual([['color'], ['color']])
    const observations = inspectObservations({ images: [1, 2].map((image) => ({ image, garment: null, category: 'top', identification: 'observed', colours: { dominant: ['navy'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: [], limits: [] })) }, { mode: 'outfit_items', garmentCount: 2 }).value
    expect(inspectContributions(parsed, observations).contributions.size).toBe(2)
  })
})

describe('numbers', () => {
  const recording = (change: (r: Record<string, any>) => void) => {
    const r = JSON.parse(readFileSync(datasetPaths(ROOT, 'scenarios-v4').recordingPath, 'utf8')) as Record<string, any>
    r.entries = r.entries.slice(0, 1)
    change(r)
    return recordingSchema.safeParse(r).success
  }

  it('judges every value JSON can carry as before', () => {
    expect(recording((r) => { r.entries[0].run = 5 })).toBe(true)
    expect(recording((r) => { r.entries[0].run = 6 })).toBe(false)
    expect(recording((r) => { r.entries[0].run = 1.5 })).toBe(false)
    expect(recording((r) => { r.entries[0].latency_ms = -1 })).toBe(false)
    expect(recording((r) => { r.entries[0].latency_ms = 0.5 })).toBe(true)
    expect(recording((r) => { r.max_output_tokens = Number.MAX_SAFE_INTEGER })).toBe(true)
  })

  it('applies Zod 4\'s intentional tightening of recording metadata: no Infinity, no integer beyond 2^53', () => {
    // Infinity is not a JSON number at all: it can only reach these fields from code, never from a file.
    expect(JSON.parse(JSON.stringify({ value: Infinity })).value).toBeNull()
    expect(recording((r) => { r.entries[0].latency_ms = Infinity })).toBe(false)
    // An integer beyond 2^53 IS valid JSON, but JavaScript cannot represent it exactly. Zod 3 accepted it as an
    // integer; Zod 4 refuses it, in the token counts and max_output_tokens of a recording.
    const unsafe = JSON.parse('{"tokens": 9007199254740993}').tokens as number
    expect(Number.isSafeInteger(unsafe)).toBe(false)
    expect(recording((r) => { r.max_output_tokens = unsafe })).toBe(false)
    for (const field of ['input_tokens', 'output_tokens', 'total_tokens', 'cached_tokens', 'reasoning_tokens']) {
      expect(recording((r) => { r.entries[0].usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2, cached_tokens: 0, reasoning_tokens: 0, [field]: unsafe } })).toBe(false)
      expect(recording((r) => { r.entries[0].usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2, cached_tokens: 0, reasoning_tokens: 0, [field]: Number.MAX_SAFE_INTEGER } })).toBe(true)
    }
    // A finite latency of any size is still accepted, as before: only Infinity changed for that field.
    expect(recording((r) => { r.entries[0].latency_ms = 1e300 })).toBe(true)
  })
})

describe('diagnostics', () => {
  it('logs schema paths only, never the values or messages, with Zod 4 errors', () => {
    const secret = 'Model text that must never reach a log'
    const result = shoppingAdvisorPayloadSchema.safeParse({ recommendations: [{ ...VALID_RECOMMENDATION, title: secret.repeat(5), match_level: secret }] })
    expect(result.success).toBe(false)
    const summary = summarizeValidationIssues(result.error)
    expect(summary).toEqual({ issue_count: 2, issue_paths: ['recommendations.0.title', 'recommendations.0.match_level'] })
    expect(JSON.stringify(summary)).not.toContain('Model text')
  })

  it('refuses a collection above its bound before parsing its elements (the fix of GHSA-mrhx-c7xc-m3w5)', () => {
    const tooMany = Array.from({ length: 4 }, (_, index) => ({ item: index + 1, garment_type: 'Blazer', assessment: 'Works', note: 'A clean piece for the day.' }))
    const result = outfitComponentsPayloadSchema.safeParse(tooMany)
    expect(result.success).toBe(false)
    // Under Zod 3 the four elements were parsed too, and their own issues reported next to this one.
    expect(summarizeValidationIssues(result.error)).toEqual({ issue_count: 1, issue_paths: ['(root)'] })
    const views = observationsPayloadSchema.safeParse({ images: Array.from({ length: 4 }, () => ({ image: 9 })) })
    expect(summarizeValidationIssues(views.error)).toEqual({ issue_count: 1, issue_paths: ['images'] })
  })
})
