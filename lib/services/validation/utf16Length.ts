import { z } from 'zod'

/**
 * String length bounds measured in UTF-16 code units, as every string limit of
 * this application has always been measured (backlog G).
 *
 * Zod 3 measured `z.string().min(n)` and `.max(n)` in UTF-16 code units, the
 * value of `String.prototype.length`. Zod 4.5 and later measure them in Unicode
 * code points, so a string with characters outside the Basic Multilingual Plane
 * (an emoji, for example) passes a different set of limits: up to twice as many
 * units at a maximum, and fewer strings at a minimum. Every limit in the
 * application's schemas was set and tested under the old measure, so these
 * checks keep it: what was accepted before is accepted now, and what was refused
 * is refused.
 *
 * Each check reports a standard `too_small` or `too_big` issue at the string's own
 * path, exactly where the Zod 3 check reported it, and does not stop the checks after
 * it (`continue: true`, as Zod's own length checks do): a string that is both too long
 * and fails its pattern reports both. The rejected text is never part of an issue:
 * Zod keeps `input` out of the issues it returns. Nothing here reads Zod internals:
 * the checks are built with Zod's public `z.check`. Each check is registered with
 * its bound so the schema-version guard (tests/helpers/zodFingerprint.ts) can
 * describe it in the canonical form the recorded fingerprints were taken with.
 */

export interface Utf16Bound {
  kind: 'min' | 'max'
  value: number
}

const BOUNDS = new WeakMap<object, Utf16Bound>()

/** The bound a UTF-16 length check enforces, or undefined for any other check. For the schema-version guard. */
export function utf16Bound(check: unknown): Utf16Bound | undefined {
  return check && typeof check === 'object' ? BOUNDS.get(check) : undefined
}

function register<T extends object>(check: T, bound: Utf16Bound): T {
  BOUNDS.set(check, bound)
  return check
}

/** At least `minimum` UTF-16 code units. */
export function utf16Min(minimum: number) {
  return register(
    z.check<string>((payload) => {
      if (payload.value.length < minimum) payload.issues.push({ code: 'too_small', origin: 'string', minimum, inclusive: true, input: payload.value, continue: true })
    }),
    { kind: 'min', value: minimum },
  )
}

/** At most `maximum` UTF-16 code units. */
export function utf16Max(maximum: number) {
  return register(
    z.check<string>((payload) => {
      if (payload.value.length > maximum) payload.issues.push({ code: 'too_big', origin: 'string', maximum, inclusive: true, input: payload.value, continue: true })
    }),
    { kind: 'max', value: maximum },
  )
}
