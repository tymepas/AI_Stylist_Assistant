/**
 * Canonical structural description of a Zod schema, for version-guard tests.
 *
 * Covers field names, enum values, literals, string, number and array bounds,
 * nullability, optionality, strictness and union structure. Custom refinement
 * functions cannot be described; only their presence is recorded. An unknown
 * schema type or check throws, so a new kind of field can never be silently
 * left out of a fingerprint.
 *
 * Zod 4 (backlog G). The description is read from Zod 4's own schema
 * definitions (`_zod.def`) and written in the canonical form this helper has
 * always produced (Zod 3 type and check names), so an unchanged contract keeps
 * its recorded fingerprint and a changed one changes it. Nothing here is a
 * stored snapshot: every value comes from the schema being described.
 *
 * String lengths. The canonical `{ kind: 'min' | 'max', value }` of a string has
 * always meant UTF-16 code units (Zod 3). The application's UTF-16 checks
 * (lib/services/validation/utf16Length.ts) are written in that form. Zod 4's own
 * string `.min/.max/.length` count code points, a different contract, so they are
 * written with `unit: 'code_point'` and can never pass for the old bounds.
 *
 * Test-only: it reads Zod internals, which production code must not depend on.
 */

import { fingerprint } from '@/lib/services/openai/promptVersion'
import { utf16Bound } from '@/lib/services/validation/utf16Length'

interface ZodDef extends Record<string, unknown> {
  type: string
  checks?: ZodCheck[]
}
interface ZodCheck {
  _zod: { def: Record<string, unknown> & { check: string } }
}
interface ZodLike {
  _zod?: { def?: ZodDef }
}

/** The Zod 3 style name of a Zod 4 type, for descriptions and error messages: `date` → `ZodDate`. */
function zodName(type: string): string {
  return `Zod${type.charAt(0).toUpperCase()}${type.slice(1)}`
}

function defOf(schema: unknown): ZodDef {
  const def = (schema as ZodLike)?._zod?.def
  if (!def || typeof def.type !== 'string') throw new Error(`describeSchema: unhandled schema type ${String(def?.type)}. Add it before fingerprinting.`)
  return def
}

const unhandled = (what: string) => new Error(`describeSchema: unhandled ${what}. Add it before fingerprinting.`)

/**
 * What an overwrite check does, found by applying it to a probe string: Zod 4 implements
 * `.trim()`, `.toLowerCase()` and `.toUpperCase()` as opaque overwrite functions.
 */
function overwriteKind(check: ZodCheck): string {
  const tx = check._zod.def.tx as ((value: string) => string) | undefined
  if (typeof tx !== 'function') throw unhandled('overwrite check without a function')
  const result = tx('  aB  ')
  if (result === 'aB') return 'trim'
  if (result === '  ab  ') return 'toLowerCase'
  if (result === '  AB  ') return 'toUpperCase'
  throw unhandled('overwrite check (not trim, toLowerCase or toUpperCase)')
}

/** One string or number check in the canonical form `{ kind, value }`. */
function describeCheck(type: string, check: ZodCheck): { kind: string; value: unknown; unit?: string } {
  const bound = utf16Bound(check)
  if (bound) return { kind: bound.kind, value: bound.value }
  const def = check._zod.def
  switch (def.check) {
    case 'overwrite':
      return { kind: overwriteKind(check), value: null }
    case 'min_length':
      return { kind: 'min', value: def.minimum, unit: 'code_point' }
    case 'max_length':
      return { kind: 'max', value: def.maximum, unit: 'code_point' }
    case 'length_equals':
      return { kind: 'length', value: def.length, unit: 'code_point' }
    case 'string_format':
      // A regex is recorded by its presence, as before; other formats (datetime, email, ...) by name.
      return { kind: def.format === 'regex' ? 'regex' : String(def.format), value: null }
    case 'number_format':
      if (def.format === 'safeint') return { kind: 'int', value: null }
      throw unhandled(`number format ${String(def.format)}`)
    case 'greater_than':
      // Inclusive bounds are written as before; an exclusive one is marked, so the two cannot be confused.
      return def.inclusive ? { kind: 'min', value: def.value } : { kind: 'min', value: { exclusive: def.value } }
    case 'less_than':
      return def.inclusive ? { kind: 'max', value: def.value } : { kind: 'max', value: { exclusive: def.value } }
    default:
      throw unhandled(`${zodName(type)} check ${def.check}`)
  }
}

/** Checks of an array, in the canonical form: the three length bounds. */
function arrayBounds(checks: ZodCheck[]): { min: unknown; max: unknown; exact: unknown } {
  const bounds = { min: null as unknown, max: null as unknown, exact: null as unknown }
  for (const check of checks) {
    const def = check._zod.def
    if (def.check === 'min_length') bounds.min = def.minimum
    else if (def.check === 'max_length') bounds.max = def.maximum
    else if (def.check === 'length_equals') bounds.exact = def.length
    else throw unhandled(`ZodArray check ${def.check}`)
  }
  return bounds
}

function describeStructure(schema: unknown, def: ZodDef, checks: ZodCheck[]): unknown {
  const type = def.type
  switch (type) {
    case 'object': {
      const shape = def.shape as Record<string, unknown>
      const catchall = def.catchall === undefined ? undefined : defOf(def.catchall).type
      const unknownKeys = catchall === undefined ? 'strip' : catchall === 'never' ? 'strict' : catchall === 'unknown' ? 'passthrough' : null
      if (unknownKeys === null) throw unhandled(`object catchall ${String(catchall)}`)
      if (checks.length > 0) throw unhandled('ZodObject check')
      return { type: 'ZodObject', unknownKeys, shape: Object.fromEntries(Object.keys(shape).sort().map((key) => [key, describeSchema(shape[key])])) }
    }
    case 'enum': {
      const entries = def.entries as Record<string, unknown>
      const values = Object.values(entries)
      if (values.some((value) => typeof value !== 'string')) throw unhandled('ZodEnum with non-string values')
      return { type: 'ZodEnum', values }
    }
    case 'literal': {
      const values = def.values as unknown[]
      if (values.length !== 1) throw unhandled('ZodLiteral with several values')
      return { type: 'ZodLiteral', value: values[0] }
    }
    case 'string':
    case 'number':
      return { type: zodName(type), checks: checks.map((check) => describeCheck(type, check)) }
    case 'boolean':
    case 'unknown':
      if (checks.length > 0) throw unhandled(`${zodName(type)} check`)
      return { type: zodName(type) }
    case 'array':
      return { type: 'ZodArray', element: describeSchema(def.element), ...arrayBounds(checks) }
    case 'nullable':
    case 'optional':
      if (checks.length > 0) throw unhandled(`${zodName(type)} check`)
      return { type: zodName(type), inner: describeSchema(def.innerType) }
    case 'union': {
      if (checks.length > 0) throw unhandled('ZodUnion check')
      const options = (def.options as unknown[]).map(describeSchema)
      if (typeof def.discriminator === 'string') return { type: 'ZodDiscriminatedUnion', discriminator: def.discriminator, options }
      return { type: 'ZodUnion', options }
    }
    case 'pipe': {
      // Zod 4 writes `z.preprocess(fn, schema)` as transform → schema, and `schema.transform(fn)` as schema → transform.
      const inType = defOf(def.in).type
      const outType = defOf(def.out).type
      if (inType === 'transform') return { type: 'ZodEffects', effect: 'preprocess', inner: describeSchema(def.out) }
      if (outType === 'transform') return { type: 'ZodEffects', effect: 'transform', inner: describeSchema(def.in) }
      throw unhandled(`pipe from ${zodName(inType)} to ${zodName(outType)}`)
    }
    default:
      throw new Error(`describeSchema: unhandled schema type ${zodName(type)}. Add it before fingerprinting.`)
  }
}

export function describeSchema(schema: unknown): unknown {
  const def = defOf(schema)
  const checks = def.checks ?? []
  // A refinement (`.refine`, `.superRefine`) is a custom check in Zod 4 and a wrapper in the canonical form:
  // each one wraps the description of the schema without it, the first refinement innermost. The application's
  // UTF-16 length checks are custom checks too, but they are bounds: they stay in place, in the canonical form.
  const isUtf16 = (check: ZodCheck) => utf16Bound(check) !== undefined
  const custom = checks.filter((check) => check._zod.def.check === 'custom' && !isUtf16(check))
  const structural = checks.filter((check) => check._zod.def.check !== 'custom' || isUtf16(check))
  if (def.type !== 'string' && structural.some(isUtf16)) throw unhandled(`UTF-16 length check on ${zodName(def.type)}`)
  let description = describeStructure(schema, def, structural)
  for (let index = 0; index < custom.length; index += 1) description = { type: 'ZodEffects', effect: 'refinement', inner: description }
  return description
}

export function schemaFingerprint(...schemas: unknown[]): string {
  return fingerprint(schemas.map((schema) => JSON.stringify(describeSchema(schema))))
}
