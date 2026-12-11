/**
 * Stage 3B-4a: a consistency flag's detail names image limits from a fixed vocabulary, but the browser checks it only
 * as a bounded string. Turning it into display words must ignore anything that is not a known limit, including names
 * every object inherits, without throwing.
 */

import { describe, expect, it } from '@jest/globals'
import { LIMIT_LABELS, limitDetailWords } from '@/lib/services/visualEvidenceDisplay'

describe('limitDetailWords', () => {
  it('turns a valid limit name into its display words', () => {
    expect(limitDetailWords('blur')).toEqual(['blurred'])
  })

  it('keeps several valid limits in the order given, trimming spaces', () => {
    expect(limitDetailWords('blur, cropped')).toEqual(['blurred', 'partly out of frame'])
    expect(limitDetailWords('  lighting ,shadow  ')).toEqual(['lighting may affect the colours', 'strong shadows'])
  })

  it('knows every limit name', () => {
    for (const [limit, label] of Object.entries(LIMIT_LABELS)) expect(limitDetailWords(limit)).toEqual([label.toLowerCase()])
  })

  it('ignores unknown names', () => {
    expect(limitDetailWords('smudge')).toEqual([])
    expect(limitDetailWords('BLUR')).toEqual([])
  })

  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', 'prototype'])('ignores the inherited name %s', (name) => {
    expect(limitDetailWords(name)).toEqual([])
  })

  it('returns nothing for a missing, empty or non-string detail', () => {
    for (const detail of [undefined, null, '', ' ', ',', ', ,', 42, {}, ['blur']]) expect(limitDetailWords(detail)).toEqual([])
  })

  it('keeps only the valid names when valid and invalid ones are mixed', () => {
    expect(limitDetailWords('blur, constructor, smudge, __proto__, occlusion, toString')).toEqual(['blurred', 'partly hidden'])
  })
})
