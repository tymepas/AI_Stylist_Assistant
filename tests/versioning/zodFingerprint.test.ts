/**
 * The schema-version guard's fingerprint helper under Zod 4 (backlog G).
 *
 * The recorded fingerprints (tests/versioning/schemaVersions.test.ts) prove that
 * the helper reproduces the canonical description of the unchanged schemas. These
 * tests prove the other half: the description is read from the schema, so every
 * meaningful structural change still changes the fingerprint, and anything the
 * helper does not understand is refused rather than ignored.
 */

import { describe, expect, it } from '@jest/globals'
import { z } from 'zod'
import { utf16Max, utf16Min } from '@/lib/services/validation/utf16Length'
import { describeSchema, schemaFingerprint } from '../helpers/zodFingerprint'

const field = (schema: z.ZodType) => z.object({ value: schema }).strict()

describe('fingerprint sensitivity', () => {
  const base = () => z.string().trim().check(utf16Min(2), utf16Max(80))

  it('is the same for the same schema, built twice, whatever the key order', () => {
    expect(schemaFingerprint(field(base()))).toBe(schemaFingerprint(field(base())))
    const a = z.object({ x: z.string(), y: z.number() }).strict()
    const b = z.object({ y: z.number(), x: z.string() }).strict()
    expect(schemaFingerprint(a)).toBe(schemaFingerprint(b))
  })

  it('changes with every structural change', () => {
    const variants: Array<[string, z.ZodType]> = [
      ['base', base()],
      ['another maximum', z.string().trim().check(utf16Min(2), utf16Max(81))],
      ['another minimum', z.string().trim().check(utf16Min(1), utf16Max(80))],
      ['the maximum removed', z.string().trim().check(utf16Min(2))],
      ['the minimum removed', z.string().trim().check(utf16Max(80))],
      ['both bounds removed', z.string().trim()],
      ['a native code-point maximum instead of the UTF-16 one', z.string().trim().check(utf16Min(2)).max(80)],
      ['the bounds in the other order', z.string().trim().check(utf16Max(80), utf16Min(2))],
      ['no trim', z.string().check(utf16Min(2), utf16Max(80))],
      ['lower-case instead of trim', z.string().toLowerCase().check(utf16Min(2), utf16Max(80))],
      ['native code-point bounds', z.string().trim().min(2).max(80)],
      ['a regex', z.string().trim().check(utf16Min(2), utf16Max(80)).regex(/^a/)],
      ['a refinement', z.string().trim().check(utf16Min(2), utf16Max(80)).refine(() => true)],
      ['nullable', base().nullable()],
      ['optional', base().optional()],
      ['a number', z.number()],
      ['an integer', z.number().int()],
      ['an integer from 1', z.number().int().min(1)],
      ['an exclusive bound', z.number().int().gt(1)],
      ['an array', z.array(z.string())],
      ['an array of at most 3', z.array(z.string()).max(3)],
      ['an array of exactly 3', z.array(z.string()).length(3)],
      ['an enum', z.enum(['a', 'b'])],
      ['an enum with another value', z.enum(['a', 'c'])],
      ['an enum in another order', z.enum(['b', 'a'])],
      ['a literal', z.literal('1.0')],
      ['another literal', z.literal('2.0')],
      ['a boolean', z.boolean()],
      ['unknown', z.unknown()],
      ['a union', z.union([z.string(), z.number()])],
      ['a strip object', z.object({ a: z.string() })],
      ['a strict object', z.object({ a: z.string() }).strict()],
      ['a passthrough object', z.object({ a: z.string() }).passthrough()],
      ['a preprocess', z.preprocess((value) => value, z.string())],
      ['a transform', z.string().transform((value) => value)],
      ['a discriminated union', z.discriminatedUnion('s', [z.object({ s: z.literal('x') }), z.object({ s: z.literal('y') })])],
      ['a plain union of the same options', z.union([z.object({ s: z.literal('x') }), z.object({ s: z.literal('y') })])],
    ]
    const fingerprints = variants.map(([, schema]) => schemaFingerprint(field(schema)))
    expect(new Set(fingerprints).size).toBe(variants.length)
  })

  it('writes the UTF-16 bounds in the canonical form and Zod 4\'s own string bounds with their unit', () => {
    expect(describeSchema(base())).toEqual({ type: 'ZodString', checks: [{ kind: 'trim', value: null }, { kind: 'min', value: 2 }, { kind: 'max', value: 80 }] })
    expect(describeSchema(z.string().min(2).max(80))).toEqual({ type: 'ZodString', checks: [{ kind: 'min', value: 2, unit: 'code_point' }, { kind: 'max', value: 80, unit: 'code_point' }] })
    expect(describeSchema(z.array(z.string()).min(1).max(3))).toEqual({ type: 'ZodArray', element: { type: 'ZodString', checks: [] }, min: 1, max: 3, exact: null })
    expect(describeSchema(z.number().int().min(1).max(5))).toEqual({ type: 'ZodNumber', checks: [{ kind: 'int', value: null }, { kind: 'min', value: 1 }, { kind: 'max', value: 5 }] })
  })

  it('never takes an unregistered check for a length bound, even one that behaves like it', () => {
    const lookalike = z.check<string>((payload) => {
      if (payload.value.length > 80) payload.issues.push({ code: 'too_big', origin: 'string', maximum: 80, inclusive: true, input: payload.value })
    })
    expect(describeSchema(z.string().trim().check(utf16Min(2), lookalike))).toEqual({
      type: 'ZodEffects',
      effect: 'refinement',
      inner: { type: 'ZodString', checks: [{ kind: 'trim', value: null }, { kind: 'min', value: 2 }] },
    })
    expect(schemaFingerprint(field(z.string().trim().check(utf16Min(2), lookalike)))).not.toBe(schemaFingerprint(field(base())))
  })

  it('refuses what it does not understand instead of leaving it out', () => {
    expect(() => describeSchema(z.date())).toThrow(/unhandled schema type ZodDate/)
    expect(() => describeSchema(z.string().default('x'))).toThrow(/unhandled schema type ZodDefault/)
    expect(() => describeSchema(z.string().toUpperCase().trim().normalize())).toThrow(/overwrite check/)
    expect(() => describeSchema(z.array(z.string()).check(utf16Max(3) as never))).toThrow(/UTF-16 length check on ZodArray/)
    expect(() => describeSchema({})).toThrow(/unhandled schema type/)
  })
})
