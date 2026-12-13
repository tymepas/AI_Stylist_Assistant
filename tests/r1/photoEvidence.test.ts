/**
 * R1: photo evidence wording and the validation of the application-derived `photo_checks` field.
 * Pure functions; no image, no network.
 */

import { describe, expect, it } from '@jest/globals'
import { PHOTO_CHECKS_VERSION, type PhotoBrightness, type PhotoChecks } from '@/lib/constants/photoChecks'
import {
  NO_LOW_BRIGHTNESS,
  NO_PHOTO_LIMITATION,
  NO_REPORTED_LIMITATION,
  OBSERVATIONS_NOT_AVAILABLE,
  PHOTO_EVIDENCE_CAVEAT,
  describePhotoEvidence,
  measuredBrightnessSentence,
  measuredLowBrightness,
  photoNames,
  sanitizePhotoChecks,
} from '@/lib/services/photoEvidence'
import type { ImageLimitation, Observations } from '@/types/schema'

const checks = (...brightness: PhotoBrightness[]): PhotoChecks => ({ version: PHOTO_CHECKS_VERSION, garment_images: brightness.map((value, index) => ({ image: index + 1, brightness: value })) })

function observations(limits: ImageLimitation[][], overrides: Partial<Observations['images'][number]> = {}): Observations {
  return {
    availability: 'available',
    images: limits.map((entry, index) => ({ image: index + 1, garment: 'Blazer', category: 'outerwear', identification: 'observed', colours: { dominant: ['navy'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: [], limits: entry, ...overrides })),
  } as Observations
}

describe('sanitizePhotoChecks: exactly the known shape, or nothing', () => {
  it('keeps a valid block as it is', () => {
    expect(sanitizePhotoChecks(checks('low'))).toEqual(checks('low'))
    expect(sanitizePhotoChecks(checks('not_low', 'unavailable', 'low'))).toEqual(checks('not_low', 'unavailable', 'low'))
  })

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a string', 'low'],
    ['an array', [{ image: 1, brightness: 'low' }]],
    ['an unknown version', { version: 'photo-checks/2', garment_images: [{ image: 1, brightness: 'low' }] }],
    ['no version', { garment_images: [{ image: 1, brightness: 'low' }] }],
    ['no photos', { version: PHOTO_CHECKS_VERSION, garment_images: [] }],
    ['four photos', { version: PHOTO_CHECKS_VERSION, garment_images: [1, 2, 3, 4].map((image) => ({ image, brightness: 'low' })) }],
    ['an unknown brightness', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'dark' }] }],
    ['a reliability word that is not in the vocabulary', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'High' }] }],
    ['a number instead of a value', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 123 }] }],
    ['a photo numbered from 0', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 0, brightness: 'low' }] }],
    ['photos out of order', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 2, brightness: 'low' }, { image: 1, brightness: 'low' }] }],
    ['a photo listed twice', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'low' }, { image: 1, brightness: 'not_low' }] }],
    ['a gap in the numbering', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'low' }, { image: 3, brightness: 'low' }] }],
    ['a fractional photo number', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1.5, brightness: 'low' }] }],
    ['an extra key on the block', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'low' }], score: 0.2 }],
    ['an extra key on a photo (a raw value)', { version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'low', p99: 121 }] }],
    ['a photo that is not an object', { version: PHOTO_CHECKS_VERSION, garment_images: ['low'] }],
    ['photos that are not a list', { version: PHOTO_CHECKS_VERSION, garment_images: { image: 1, brightness: 'low' } }],
  ])('drops %s', (_label, value) => {
    expect(sanitizePhotoChecks(value)).toBeUndefined()
  })

  it('never throws on hostile input', () => {
    const hostile = Object.create({ version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'low' }] })
    expect(() => sanitizePhotoChecks(hostile)).not.toThrow()
    expect(() => sanitizePhotoChecks({ version: PHOTO_CHECKS_VERSION, garment_images: [null] })).not.toThrow()
    expect(sanitizePhotoChecks({ version: PHOTO_CHECKS_VERSION, garment_images: [null] })).toBeUndefined()
  })

  it('with a context, the block must fit the result: the photo count of its garment mode and of its observations', () => {
    const two = observations([[], []])
    // One garment: exactly one photo. No mode means a single garment, as everywhere else.
    expect(sanitizePhotoChecks(checks('low'), { garmentMode: 'single' })).toEqual(checks('low'))
    expect(sanitizePhotoChecks(checks('low'), {})).toEqual(checks('low'))
    expect(sanitizePhotoChecks(checks('low', 'low'), { garmentMode: 'single' })).toBeUndefined()
    expect(sanitizePhotoChecks(checks('low', 'low'), {})).toBeUndefined()
    // Views and outfits: two or three photos.
    for (const garmentMode of ['same_garment_views', 'outfit_items'] as const) {
      expect(sanitizePhotoChecks(checks('low'), { garmentMode })).toBeUndefined()
      expect(sanitizePhotoChecks(checks('low', 'not_low'), { garmentMode })).toEqual(checks('low', 'not_low'))
      expect(sanitizePhotoChecks(checks('low', 'not_low', 'unavailable'), { garmentMode })).toEqual(checks('low', 'not_low', 'unavailable'))
      // As many as the observations describe, when they are available.
      expect(sanitizePhotoChecks(checks('low', 'not_low', 'low'), { garmentMode, observations: two })).toBeUndefined()
      expect(sanitizePhotoChecks(checks('low', 'not_low'), { garmentMode, observations: two })).toEqual(checks('low', 'not_low'))
    }
    // Unavailable observations say nothing about the count; the mode still does.
    const unavailable = { availability: 'unavailable', images: [] } as unknown as Observations
    expect(sanitizePhotoChecks(checks('low', 'low', 'low'), { garmentMode: 'outfit_items', observations: unavailable })).toEqual(checks('low', 'low', 'low'))
    expect(sanitizePhotoChecks(checks('low', 'low'), { garmentMode: 'single', observations: unavailable })).toBeUndefined()
    // Observations numbered otherwise than 1, 2, 3 cannot be matched photo by photo.
    const misnumbered = { ...two, images: [{ ...two.images[0], image: 2 }, { ...two.images[1], image: 3 }] } as Observations
    expect(sanitizePhotoChecks(checks('low', 'low'), { garmentMode: 'outfit_items', observations: misnumbered })).toBeUndefined()
    // The shape rules still apply with a context.
    expect(sanitizePhotoChecks({ version: PHOTO_CHECKS_VERSION, garment_images: [{ image: 1, brightness: 'dim' }] }, { garmentMode: 'single' })).toBeUndefined()
  })

  it('returns a new object holding only the two known fields per photo', () => {
    const input = checks('low', 'not_low')
    const output = sanitizePhotoChecks(input) as PhotoChecks
    expect(output).not.toBe(input)
    expect(output.garment_images.map((entry) => Object.keys(entry).sort())).toEqual([['brightness', 'image'], ['brightness', 'image']])
  })
})

describe('naming the affected photos', () => {
  it('names each photo, by mode', () => {
    expect(photoNames('single', [1])).toBe('the garment photo')
    expect(photoNames(undefined, [1])).toBe('the garment photo')
    expect(photoNames('same_garment_views', [2])).toBe('view 2')
    expect(photoNames('same_garment_views', [1, 3])).toBe('views 1 and 3')
    expect(photoNames('outfit_items', [3])).toBe('item 3')
    expect(photoNames('outfit_items', [1, 2, 3])).toBe('items 1, 2 and 3')
  })

  it('words the measured line as a measurement, with the suggested sentence for one photo', () => {
    expect(measuredBrightnessSentence('single', [1])).toBe('The garment photo has low measured brightness, which may make colour and garment details harder to assess.')
    expect(measuredBrightnessSentence('same_garment_views', [2])).toBe('View 2 has low measured brightness, which may make colour and garment details harder to assess.')
    expect(measuredBrightnessSentence('outfit_items', [1, 3])).toBe('Items 1 and 3 have low measured brightness, which may make colour and garment details harder to assess.')
  })

  it('lists only the photos measured as low', () => {
    expect(measuredLowBrightness(checks('not_low', 'low', 'unavailable'))).toEqual([2])
    expect(measuredLowBrightness(undefined)).toEqual([])
  })
})

describe('describePhotoEvidence: the basis is always stated', () => {
  it('says nothing at all for a result without photo checks (every result from before R1)', () => {
    expect(describePhotoEvidence({ garmentMode: 'single', observations: observations([['blur']]) })).toBeNull()
    expect(describePhotoEvidence({})).toBeNull()
  })

  it('measured only', () => {
    expect(describePhotoEvidence({ garmentMode: 'single', observations: observations([[]]), photoChecks: checks('low') })).toEqual({
      basis: 'measured', unmeasured: [], lines: ['Measured by the application: the garment photo has low brightness.'],
    })
  })

  it('reported only', () => {
    expect(describePhotoEvidence({ garmentMode: 'single', observations: observations([['lighting', 'blur']]), photoChecks: checks('not_low') })).toEqual({
      basis: 'reported', unmeasured: [], lines: ['Reported by the model: lighting may affect the colours; blurred.'],
    })
  })

  it('both: two statements, each with its source, never merged into one', () => {
    const evidence = describePhotoEvidence({ garmentMode: 'single', observations: observations([['lighting']]), photoChecks: checks('low') })
    expect(evidence).toEqual({
      basis: 'both', unmeasured: [],
      lines: ['Measured by the application: the garment photo has low brightness.', 'Reported by the model: lighting may affect the colours.'],
    })
  })

  it('measured without a warning and nothing reported: both halves are stated, and the photo is not called good', () => {
    const evidence = describePhotoEvidence({ garmentMode: 'single', observations: observations([[]]), photoChecks: checks('not_low') })
    expect(evidence).toEqual({ basis: 'none', unmeasured: [], lines: [NO_PHOTO_LIMITATION] })
    expect(NO_PHOTO_LIMITATION).toBe('No low-brightness warning was triggered, and the model reported no photo limitations.')
    expect(PHOTO_EVIDENCE_CAVEAT).toBe('The application measures brightness only; other limits are reported by the model. Neither is a check of overall photo quality, and neither changes the ratings or the verdict.')
    // The same for several photos, all measured and none low.
    expect(describePhotoEvidence({ garmentMode: 'outfit_items', observations: observations([[], [], []]), photoChecks: checks('not_low', 'not_low', 'not_low') })?.lines).toEqual([NO_PHOTO_LIMITATION])
    for (const text of [NO_PHOTO_LIMITATION, PHOTO_EVIDENCE_CAVEAT]) expect(text).not.toMatch(/good|clear|high quality|verified|reliable|sufficient/i)
  })

  it('the combined sentence is used only when both halves are supported', () => {
    const unavailable = { availability: 'unavailable', images: [] } as unknown as Observations
    const cases: Array<[string, ReturnType<typeof describePhotoEvidence>]> = [
      ['measurement unavailable', describePhotoEvidence({ garmentMode: 'single', observations: observations([[]]), photoChecks: checks('unavailable') })],
      ['one of two photos not measured', describePhotoEvidence({ garmentMode: 'outfit_items', observations: observations([[], []]), photoChecks: checks('not_low', 'unavailable') })],
      ['observations unavailable', describePhotoEvidence({ garmentMode: 'single', observations: unavailable, photoChecks: checks('not_low') })],
      ['observations absent', describePhotoEvidence({ garmentMode: 'single', photoChecks: checks('not_low') })],
      ['a reported limit', describePhotoEvidence({ garmentMode: 'single', observations: observations([['blur']]), photoChecks: checks('not_low') })],
      ['a low measurement', describePhotoEvidence({ garmentMode: 'single', observations: observations([[]]), photoChecks: checks('low') })],
    ]
    for (const [label, evidence] of cases) expect([label, evidence?.lines.includes(NO_PHOTO_LIMITATION)]).toEqual([label, false])
    // A failed measurement is never worded as a check that passed.
    expect(cases[0][1]?.lines.join(' ')).not.toMatch(/No low-brightness warning/)
    expect(cases[1][1]?.lines).toEqual(['Brightness could not be measured for item 2.', NO_REPORTED_LIMITATION])
    // Missing observations are never worded as the model finding nothing.
    for (const index of [2, 3]) expect(cases[index][1]?.lines.join(' ')).not.toMatch(/model reported no/)
  })

  it('measurement unavailable: stated, and the absence of a limit is attributed to the model only', () => {
    expect(describePhotoEvidence({ garmentMode: 'single', observations: observations([[]]), photoChecks: checks('unavailable') })).toEqual({
      basis: 'none', unmeasured: [1], lines: ['Brightness could not be measured for the garment photo.', NO_REPORTED_LIMITATION],
    })
    expect(describePhotoEvidence({ garmentMode: 'single', observations: observations([['blur']]), photoChecks: checks('unavailable') })).toEqual({
      basis: 'reported', unmeasured: [1], lines: ['Brightness could not be measured for the garment photo.', 'Reported by the model: blurred.'],
    })
  })

  it('observations unavailable or absent: said, and nothing is claimed for the model', () => {
    const unavailable = { availability: 'unavailable', images: [] } as unknown as Observations
    expect(describePhotoEvidence({ garmentMode: 'single', observations: unavailable, photoChecks: checks('not_low') })).toEqual({ basis: 'none', unmeasured: [], lines: [NO_LOW_BRIGHTNESS, OBSERVATIONS_NOT_AVAILABLE] })
    expect(NO_LOW_BRIGHTNESS).toBe('No low-brightness warning was triggered.')
    expect(NO_REPORTED_LIMITATION).toBe('The model reported no photo limitations.')
    expect(describePhotoEvidence({ garmentMode: 'single', observations: unavailable, photoChecks: checks('unavailable') })).toEqual({ basis: 'none', unmeasured: [1], lines: ['Brightness could not be measured for the garment photo.', OBSERVATIONS_NOT_AVAILABLE] })
    expect(describePhotoEvidence({ garmentMode: 'single', photoChecks: checks('low') })).toEqual({
      basis: 'measured', unmeasured: [], lines: ['Measured by the application: the garment photo has low brightness.', OBSERVATIONS_NOT_AVAILABLE],
    })
  })

  it('text in a photo is not a photographic limitation; an uncertain colour or garment is', () => {
    expect(describePhotoEvidence({ garmentMode: 'single', observations: observations([['image_text']]), photoChecks: checks('not_low') })?.lines).toEqual([NO_PHOTO_LIMITATION])
    expect(describePhotoEvidence({ garmentMode: 'single', observations: observations([[]], { colour_status: 'uncertain' }), photoChecks: checks('not_low') })?.lines).toEqual(['Reported by the model: colour uncertain.'])
    expect(describePhotoEvidence({ garmentMode: 'single', observations: observations([[]], { identification: 'not_visible' }), photoChecks: checks('not_low') })?.lines).toEqual(['Reported by the model: garment not identified.'])
  })

  it('several views: one dark view is named as that view, and the others are not implied', () => {
    const evidence = describePhotoEvidence({ garmentMode: 'same_garment_views', observations: observations([[], [], []]), photoChecks: checks('not_low', 'low', 'not_low') })
    expect(evidence?.lines).toEqual(['Measured by the application: view 2 has low brightness.'])
    expect(evidence?.lines.join(' ')).not.toMatch(/photos|every|all/i)
  })

  it('several views: every view dark, and limits reported per view', () => {
    expect(describePhotoEvidence({ garmentMode: 'same_garment_views', observations: observations([['blur'], []]), photoChecks: checks('low', 'low') })?.lines).toEqual([
      'Measured by the application: views 1 and 2 have low brightness.',
      'Reported by the model: blurred (view 1).',
    ])
  })

  it('an outfit: one item, several items, and a mix of measured and unmeasured', () => {
    expect(describePhotoEvidence({ garmentMode: 'outfit_items', observations: observations([[], [], []]), photoChecks: checks('not_low', 'not_low', 'low') })?.lines).toEqual(['Measured by the application: item 3 has low brightness.'])
    expect(describePhotoEvidence({ garmentMode: 'outfit_items', observations: observations([[], [], []]), photoChecks: checks('low', 'not_low', 'low') })?.lines).toEqual(['Measured by the application: items 1 and 3 have low brightness.'])
    expect(describePhotoEvidence({ garmentMode: 'outfit_items', observations: observations([['cropped'], []]), photoChecks: checks('unavailable', 'low') })).toEqual({
      basis: 'both', unmeasured: [1],
      lines: ['Measured by the application: item 2 has low brightness.', 'Brightness could not be measured for item 1.', 'Reported by the model: partly out of frame (item 1).'],
    })
  })

  it('never states a number, a score or a High, Medium or Low reliability', () => {
    const everything = [
      describePhotoEvidence({ garmentMode: 'single', observations: observations([['lighting']]), photoChecks: checks('low') }),
      describePhotoEvidence({ garmentMode: 'outfit_items', observations: observations([[], ['blur']]), photoChecks: checks('unavailable', 'not_low') }),
      describePhotoEvidence({ garmentMode: 'single', observations: observations([[]]), photoChecks: checks('not_low') }),
    ].flatMap((evidence) => evidence?.lines ?? []).concat(PHOTO_EVIDENCE_CAVEAT).join(' ')
    expect(everything).not.toMatch(/\b(high|medium)\b|reliab|score|percent|%|\d{2,}/i)
    // "low" appears only as "low brightness", a description of the measurement.
    expect(everything.replace(/low[- ]brightness/gi, '')).not.toMatch(/\blow\b/i)
  })
})
