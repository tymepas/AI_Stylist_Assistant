/**
 * Backlog F: a colour the explanation attributes to the user's stated
 * favourite colours is not a claim about the garment, so it does not raise
 * `colour_not_observed`. Only that occurrence is exempt, and only for a colour
 * the request actually carried as a favourite; every garment-colour claim is
 * still checked. Flags are advisory: nothing here can move a rating, the score
 * or the band.
 *
 * Conservative expectations for ambiguous wording, fixed before the
 * implementation: a colour named before the preference cue ("black, your
 * favourite"), "you said you like black", Style DNA wording, a favourite that
 * was not in the request, and a colour repeated within one preference list are
 * all still checked (flagged when not observed).
 */

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { existsSync } from 'node:fs'
import path from 'node:path'

jest.mock('server-only', () => ({}), { virtual: true })

import { POST } from '@/app/api/[[...path]]/route'
import { checkConsistency, favouriteColourFamilies } from '@/lib/services/consistencyService'
import { buildCompleteAnalysisResult } from '@/lib/services/analysisResultService'
import { computeVerdict } from '@/lib/services/analysisService'
import { checkAnalysisResponse } from '@/lib/services/analysisResponseValidation'
import { buildVisualEvidence } from '@/lib/services/visualEvidenceService'
import { occasionContextOf } from '@/lib/constants/occasionProfiles'
import { runConsistencyFlags } from '@/evaluation/uncertainty'
import { loadCases, loadRecording } from '@/evaluation/load'
import { datasetFingerprint } from '@/evaluation/recording'
import { detailsFromRecording } from '@/evaluation/evaluate'
import type { BenchmarkCase } from '@/benchmark/harness'
import type { RawOpenAIDimensions, RawOpenAIRating } from '@/types/openai'
import type { ColourFamily, Dimensions, Observations } from '@/types/schema'
import { allRated, dimension, makeDimensions, makePng, openAIResponse } from '../helpers/fixtures'
import { captureLogs } from '../logging/logTestUtils'
import { evidenceFor, image } from '../helpers/visualFixtures'

function observed(...images: Array<{ dominant: ColourFamily[]; secondary?: ColourFamily[]; status?: 'observed' | 'uncertain' | 'not_visible' }>): Observations {
  return {
    availability: 'available',
    images: images.map((entry, index) => ({
      image: index + 1,
      garment: 'top',
      category: 'top',
      identification: 'observed',
      colours: { dominant: entry.dominant, secondary: entry.secondary ?? [] },
      colour_status: entry.status ?? 'observed',
      pattern: 'solid',
      details: [],
      limits: [],
    })),
  } as Observations
}

const WHITE = observed({ dominant: ['white'] })
const withReason = (key: keyof Dimensions, reason: string, base = allRated('Good') as unknown as Dimensions): Dimensions => ({ ...base, [key]: { ...base[key], reason } })
const colourFlags = (reason: string, favoriteColors?: readonly string[], observations: Observations | undefined = WHITE, key: keyof Dimensions = 'style_preference_match') =>
  checkConsistency({ dimensions: withReason(key, reason), observations, favoriteColors }).filter((flag) => flag.code === 'colour_not_observed')
const flag = (detail: string, dimension: keyof Dimensions = 'style_preference_match') => ({ dimension, code: 'colour_not_observed', detail })

/** The style_preference_match reason of the 2026-11-30 smoke-test Case B recording (synthetic images), verbatim. */
const CASE_B_REASON = 'The sneaker fits casual and streetwear preferences, and includes grey. Its dominant white differs from the preferred black and grey.'
const CASE_B_FAVOURITES = ['Black', 'Gray']
const CASE_B_OBSERVATIONS = observed({ dominant: ['white'], secondary: ['grey', 'navy'] }, { dominant: ['white'], secondary: ['grey', 'navy'] })

describe('the approved regression matrix (white observed, black a stated favourite)', () => {
  it.each<[string, string, readonly string[], Observations, unknown[]]>([
    ['a contrast with the preferred colour', 'White differs from your preferred black.', ['Black'], WHITE, []],
    ['a plain garment claim', 'The garment is black.', ['Black'], WHITE, [flag('black')]],
    ['a garment claim next to the preference', 'The black garment matches your preferred black.', ['Black'], WHITE, [flag('black')]],
    ['another colour claimed, the preference attributed', 'The garment is red, unlike your preferred black.', ['Black'], WHITE, [flag('red')]],
    ['only the preferences listed', 'Your preferred colours are black and grey.', ['Black', 'Grey'], WHITE, []],
    ['two unobserved garment colours', 'The garment is black and grey.', ['Black'], WHITE, [flag('black, grey')]],
    ['the observed colour', 'The garment is white.', ['Black'], WHITE, []],
    ['an observed black garment matching the preference', 'An observed black garment matches your preferred black.', ['Black'], observed({ dominant: ['white', 'black'] }), []],
  ])('%s', (_label, reason, favourites, observations, expected) => {
    expect(colourFlags(reason, favourites, observations)).toEqual(expected)
  })
})

describe('preference wording that describes the garment is a garment claim (final attribution review)', () => {
  // White observed, black a stated favourite. A preference phrase is exempt only where its position sets it against the
  // garment: opening the sentence, after a contrast word, or "you prefer". Otherwise it may be the garment's own colour.
  it.each<[string, unknown[]]>([
    ['White differs from your preferred black.', []],
    ['The garment is black.', [flag('black')]],
    ['The black garment matches your preferred black.', [flag('black')]],
    ['The garment is in your preferred black.', [flag('black')]],
    ['The garment features your favourite black colour.', [flag('black')]],
    ['The garment has your preferred black shade.', [flag('black')]],
    ['It comes in a preferred black.', [flag('black')]],
    ['It matches your preferred black.', [flag('black')]],
    // Until the boundary review "set against" counted as contrast; it is no longer recognised, so it is checked.
    ['A white top, set against your preferred black.', [flag('black')]],
  ])('%j', (reason, expected) => {
    expect(colourFlags(reason, ['Black'])).toEqual(expected)
  })

  it.each([
    'The white is unlike your preferred black.',
    'The garment is not your preferred black.',
    'It is lighter than your favourite black.',
    'Your preferred black is not what this shows.',
    'You prefer black; this is white.',
  ])('a contrast or a standalone preference stays exempt: %j', (reason) => {
    expect(colourFlags(reason, ['Black'])).toEqual([])
  })
})

describe('attribution boundaries (PR #38 boundary review)', () => {
  // White observed. A preference is attributed only in an explicit context and only for a list that ends where the
  // preference ends; otherwise every colour is checked.
  it.each<[string, readonly string[], unknown[]]>([
    ['The garment is made from your preferred black fabric.', ['Black'], [flag('black')]],
    ['Your preferred black blazer looks formal.', ['Black'], [flag('black')]],
    ['White differs from your preferred black.', ['Black'], []],
    ['Your preferred colours are black.', ['Black'], []],
    ['Your preferred black is not what this shows.', ['Black'], []],
    ['Your preferred black.', ['Black'], []],
    ['It is cut from your favourite black cloth.', ['Black'], [flag('black')]],
    // A bare "from" is not contrast even when the list ends cleanly (isolates the "differs from" rule).
    ['The garment is made from your preferred black.', ['Black'], [flag('black')]],
    ['It comes from your favourite black, mostly.', ['Black'], [flag('black')]],
    ['Its white is different from your favourite black.', ['Black'], []],
    ['The white moves away from your preferred black.', ['Black'], []],
  ])('%j', (reason, favourites, expected) => {
    expect(colourFlags(reason, favourites)).toEqual(expected)
  })

  it.each<[string, unknown[]]>([
    // A later garment claim joined to the preference list ends the list in a noun: nothing is attributed.
    ['Unlike your preferred black, grey trim runs along the hem.', [flag('black, grey')]],
    ['It differs from your preferred black, and grey panels cover the sleeves.', [flag('black, grey')]],
    ['Your preferred colours are black and the hem is grey.', [flag('black, grey')]],
    // A list that ends at punctuation, followed by a separate garment claim: only the claim is flagged.
    ['Unlike your preferred black, the garment is grey.', [flag('grey')]],
    ['It differs from your preferred black and grey.', []],
  ])('a later garment claim is never absorbed into the preference list: %j', (reason, expected) => {
    expect(colourFlags(reason, ['Black', 'Grey'])).toEqual(expected)
  })
})

describe('the historical Case B reason', () => {
  it('raised colour_not_observed (black) without the favourites, as recorded', () => {
    expect(colourFlags(CASE_B_REASON, undefined, CASE_B_OBSERVATIONS)).toEqual([flag('black')])
  })

  it('raises nothing with the favourites the request carried ("Black", "Gray")', () => {
    expect(colourFlags(CASE_B_REASON, CASE_B_FAVOURITES, CASE_B_OBSERVATIONS)).toEqual([])
  })

  it('still flags black if the same reason calls the garment black', () => {
    expect(colourFlags(`${CASE_B_REASON} The black sole stands out.`, CASE_B_FAVOURITES, CASE_B_OBSERVATIONS)).toEqual([flag('black')])
  })
})

describe('the preference context', () => {
  it('maps favourites to colour families: case-insensitive, trimmed, "Gray" is grey, anything else ignored', () => {
    expect([...favouriteColourFamilies(['BLACK', ' gray ', 'Navy', 'Navy blue', 'teal', '', 42, null, {}] as unknown[])].sort()).toEqual(['black', 'grey', 'navy'])
    expect(favouriteColourFamilies(undefined).size).toBe(0)
    expect(favouriteColourFamilies('Black' as unknown as string[]).size).toBe(0)
  })

  it.each<[string, readonly string[] | undefined]>([
    ['missing', undefined],
    ['empty', []],
    ['not colour families', ['Teal', 'Charcoal black']],
    ['malformed entries', [42, null, {}] as unknown as string[]],
  ])('with %s favourites nothing is attributed: the Case B reason flags black', (_label, favourites) => {
    expect(colourFlags(CASE_B_REASON, favourites, CASE_B_OBSERVATIONS)).toEqual([flag('black')])
  })

  it('a preference reference not confirmed by the favourites the request carried is still checked', () => {
    expect(colourFlags('White differs from your preferred black.', ['Grey'])).toEqual([flag('black')])
    expect(colourFlags('Your preferred colours are black and red.', ['Black'])).toEqual([flag('red')])
  })

  it('accepts favourites in any capitalisation, and several of them', () => {
    expect(colourFlags('Its white differs from your favourite colours: black, grey and navy.', ['bLaCk', 'GRAY', 'navy'])).toEqual([])
    expect(colourFlags('Its white differs from your favorite black or red.', ['Black', 'Red'])).toEqual([])
  })
})

describe('what counts as attributed', () => {
  const favourites = ['Black', 'Grey']

  it.each<[string, string, unknown[]]>([
    ['you prefer', 'You prefer black, so this white piece is a departure.', []],
    ['a preference for', 'It departs from your preference for black and grey.', []],
    ['favourite colours are', 'Your favourite colours are black and grey, not white.', []],
    ['several sentences and punctuation', 'The cut suits you! Your preferred black; it is white. Grey is your other favourite.', [flag('grey')]],
    ['a garment claim and a preference in one sentence', 'The garment is black, unlike your preferred black and grey.', [flag('black')]],
    ['a colour repeated within one list', 'Your preferred black, and black again on the garment.', [flag('black')]],
    ['a garment claim after the list', 'Your preferred colour is black and the garment is black.', [flag('black')]],
    ['a colour before the cue (not recognised)', 'Black, your favourite colour, is the main colour here.', [flag('black')]],
    ['"you said you like" (not recognised)', 'It is not the black you said you like.', [flag('black')]],
    ['Style DNA wording (not a stated favourite)', 'Your Style DNA palette leans to black.', [flag('black')]],
    ['too many words between the cue and the colour', 'Your preferred everyday office wardrobe staple black.', [flag('black')]],
  ])('%s', (_label, reason, expected) => {
    expect(colourFlags(reason, favourites)).toEqual(expected)
  })

  it('handles compound colour names as before, and only exempts the favourite inside them', () => {
    const navy = observed({ dominant: ['navy'] })
    expect(colourFlags('Your preferred navy blue is close to this.', ['Navy'], navy)).toEqual([])
    // The list ("navy blue") is followed by a verb, not by the end of the preference, so since the boundary review
    // nothing in it is attributed: navy and blue are both checked (conservative).
    expect(colourFlags('Your preferred navy blue differs from this white.', ['Navy'])).toEqual([flag('blue, navy')])
  })

  it('applies to every dimension, not to the style preference dimension alone', () => {
    expect(colourFlags('The white differs from your preferred black.', ['Black'], WHITE, 'color')).toEqual([])
    expect(colourFlags('The black jacket differs from your preferred grey.', ['Grey'], WHITE, 'color')).toEqual([flag('black', 'color')])
  })

  it('works with several garment observations and colours that are uncertain or not visible', () => {
    const two = observed({ dominant: ['white'] }, { dominant: ['grey'] })
    expect(colourFlags('White and grey here; it differs from your preferred black.', ['Black'], two)).toEqual([])
    // "is absent" is not a recognised preference-only form (only "is not" / "are not"), so it stays checked.
    expect(colourFlags('White and grey here; your preferred black is absent.', ['Black'], two)).toEqual([flag('black')])
    const hidden = observed({ dominant: ['white'] }, { dominant: ['black'], status: 'not_visible' })
    expect(colourFlags('The black panel is striking.', ['Black'], hidden)).toEqual([flag('black')])
    expect(colourFlags('Your preferred black is not the white shown.', ['Black'], hidden)).toEqual([])
  })
})

describe('unchanged behaviour', () => {
  it('raises no colour flag without observations, with unavailable observations, or when no colour is visible', () => {
    for (const observations of [undefined, { availability: 'unavailable', images: [] } as Observations, observed({ dominant: ['white'], status: 'not_visible' })]) {
      // Called directly: the helper's default would replace `undefined` with observations.
      expect(checkConsistency({ dimensions: withReason('color', 'The garment is black.'), observations, favoriteColors: ['Black'] })).toEqual([])
    }
  })

  it('keeps the existing exemptions with favourites present', () => {
    expect(colourFlags('It suits your black hair.', ['Black'])).toEqual([])
    expect(colourFlags('Consider pairing it with black shoes.', ['Black'])).toEqual([])
    expect(checkConsistency({ dimensions: withReason('occasion', 'A white shirt falls short of a black tie dress code.'), observations: WHITE, occasion: 'Black Tie Event', favoriteColors: ['Black'] })).toEqual([])
    expect(colourFlags('The off-white knit is soft.', ['White'], observed({ dominant: ['cream'] }))).toEqual([])
  })

  it('keeps the existing true positives with and without favourites', () => {
    const navy = observed({ dominant: ['navy'] })
    for (const favourites of [undefined, ['Red'], ['Navy', 'Black']]) {
      expect(checkConsistency({ dimensions: withReason('color', 'The red jacket is bold for the office.'), observations: navy, favoriteColors: favourites })).toEqual([flag('red', 'color')])
    }
  })

  it('leaves occasion_not_selected and confident_on_partial_evidence, and the order of all flags, as they were', () => {
    const dimensions: Dimensions = {
      ...(allRated('Good') as unknown as Dimensions),
      occasion: { rating: 'Excellent', confidence: 'High', reason: 'Perfect for a relaxed beach outing.' },
      color: { rating: 'Good', confidence: 'High', reason: 'The red jacket is bold. It differs from your preferred black.' },
    }
    const evidence = { availability: 'available', dimensions: { occasion: { sources: ['occasion'], cites: [], support: 'partial', missing: 'Dress code unknown' } } } as never
    const base = { dimensions, observations: WHITE, evidence, occasion: 'Office Work' }
    const expected = [flag('red', 'color'), { dimension: 'occasion', code: 'occasion_not_selected', detail: 'beach' }, { dimension: 'occasion', code: 'confident_on_partial_evidence' }]
    expect(checkConsistency({ ...base, favoriteColors: ['Black'] })).toEqual(expected)
    expect(checkConsistency(base)).toEqual([flag('black, red', 'color'), ...expected.slice(1)])
  })

  it('names flagged colours only from the colour vocabulary, never a favourite as written', () => {
    const flags = colourFlags('The garment is black and teal.', [' BLACK ', 'Teal-ish'])
    expect(flags).toEqual([flag('black')])
  })
})

describe('production assembly', () => {
  const dimensions = withReason('style_preference_match', CASE_B_REASON, makeDimensions({ occasion: 'Excellent', formality: 'Excellent', style_preference_match: 'Good', color: 'Good', seasonality: 'Good' }) as unknown as Dimensions) as unknown as RawOpenAIDimensions
  const extras = { observations: CASE_B_OBSERVATIONS, occasionContext: occasionContextOf('Office Work') }

  it('passes the favourites to the check only: the flag goes, nothing else in the result changes', () => {
    const without = buildCompleteAnalysisResult(dimensions, undefined, extras)
    const withFavourites = buildCompleteAnalysisResult(dimensions, undefined, { ...extras, favoriteColors: CASE_B_FAVOURITES })
    expect(without.consistency?.flags).toEqual([flag('black')])
    expect(withFavourites.consistency?.flags).toEqual([])
    const { consistency: _a, ...restWithout } = without
    const { consistency: _b, ...restWith } = withFavourites
    expect(restWith).toEqual(restWithout)
    expect(Object.keys(withFavourites)).not.toContain('favoriteColors')
    expect(JSON.stringify(withFavourites)).not.toMatch(/"Gray"|favoriteColors|favourite_colours/)
    expect(checkAnalysisResponse(JSON.parse(JSON.stringify(withFavourites)), 'current').ok).toBe(true)
  })

  it('never moves a score or band: every weighted rating combination, with and without favourites and an attributed reason', () => {
    const RATINGS: RawOpenAIRating[] = ['Excellent', 'Good', 'Fair', 'Poor', 'Unable to Evaluate']
    const keys = ['occasion', 'formality', 'style_preference_match', 'color', 'seasonality'] as const
    let combinations = 0
    for (let n = 0; n < 5 ** 5; n += 1) {
      const ratings = keys.map((_, index) => RATINGS[Math.floor(n / 5 ** index) % 5])
      const raw = Object.fromEntries([...keys.map((key, index) => [key, dimension(ratings[index], key === 'style_preference_match' ? CASE_B_REASON : 'The garment is black.')]), ['style', dimension('Good')]]) as unknown as RawOpenAIDimensions
      const expected = computeVerdict(raw as unknown as Dimensions)
      for (const favoriteColors of [undefined, [], CASE_B_FAVOURITES]) {
        const result = buildCompleteAnalysisResult(raw, undefined, { ...extras, favoriteColors })
        if (result.verdict_score !== expected.verdict_score || result.overall_recommendation !== expected.overall_recommendation) throw new Error(`verdict moved for ${ratings.join(',')}`)
      }
      combinations += 1
    }
    expect(combinations).toBe(3_125)
  })
})

describe('evaluation uses the same check with the same context', () => {
  const dimensions = withReason('style_preference_match', CASE_B_REASON, makeDimensions({ occasion: 'Excellent', formality: 'Excellent', style_preference_match: 'Good', color: 'Good', seasonality: 'Good' }) as unknown as Dimensions) as unknown as RawOpenAIDimensions
  const observations = { images: [image(1, { colours: { dominant: ['white'], secondary: ['grey', 'navy'] }, details: [] })] }
  const caseWith = (favoriteColors: string[]) => ({
    id: 'synthetic-f', occasion: 'Office Work', garment_mode: 'single', style_profile: { preferredStyles: ['Streetwear'], favoriteColors, occasionPreferences: [] },
  }) as unknown as BenchmarkCase
  const run = { outcome: 'complete', run: 1, dimensions, observations, evidence: evidenceFor(dimensions) } as never

  it.each([
    ['with the favourites', CASE_B_FAVOURITES, []],
    ['without favourites', [], ['colour_not_observed']],
  ])('%s: evaluation and production assembly agree', (_label, favourites, expected) => {
    const benchmarkCase = caseWith(favourites)
    const evaluation = runConsistencyFlags(benchmarkCase, run)
    const visual = buildVisualEvidence({ rawObservations: observations, rawEvidence: evidenceFor(dimensions), dimensions, garmentMode: 'single', garmentCount: 1, hasStyleDna: false, styleProfile: benchmarkCase.style_profile })
    const production = buildCompleteAnalysisResult(dimensions, undefined, { ...visual, occasionContext: occasionContextOf('Office Work'), favoriteColors: benchmarkCase.style_profile.favoriteColors })
    expect(evaluation).toEqual(expected)
    expect(production.consistency?.flags.map((entry) => entry.code)).toEqual(expected)
  })
})

describe('the analysis route passes the validated favourites (mocked provider, no network)', () => {
  const originalEnv = { ...process.env }
  const dimensions = withReason('style_preference_match', CASE_B_REASON, makeDimensions({ occasion: 'Excellent', formality: 'Excellent', style_preference_match: 'Good', color: 'Good', seasonality: 'Good' }) as unknown as Dimensions) as unknown as RawOpenAIDimensions
  const output = { status: 'complete', observations: { images: [image(1, { colours: { dominant: ['white'], secondary: ['grey', 'navy'] }, details: [] })] }, dimensions, evidence: evidenceFor(dimensions), shopping_advisor: { recommendations: [] } }

  beforeEach(() => {
    process.env = { ...originalEnv, ANALYSIS_MODE: 'openai', OPENAI_API_KEY: 'sk-test-fake-key-colour-f-0000', OPENAI_MODEL: 'gpt-6.1-terra' }
  })
  afterEach(() => {
    process.env = { ...originalEnv }
    jest.restoreAllMocks()
  })

  async function analyse(favoriteColors: string[]) {
    jest.spyOn(global, 'fetch').mockImplementation(async () => openAIResponse(output, { usage: { input_tokens: 1, output_tokens: 1 } }))
    const logs = captureLogs()
    const form = new FormData()
    form.append('occasion', 'Office Work')
    form.append('photo', makePng(800, 800, 'photo.png', 200))
    form.append('garment', makePng(800, 800, 'garment.png', 60))
    form.append('styleProfile', JSON.stringify({ preferredStyles: ['Streetwear'], favoriteColors, occasionPreferences: [] }))
    const response = await POST(new Request('http://localhost/api/analyze', { method: 'POST', body: form }), { params: Promise.resolve({ path: ['analyze'] }) })
    return { response, body: await response.json(), logs: JSON.stringify(logs.events()) }
  }

  it('no flag with the favourites, the recorded flag without them, and the same verdict either way', async () => {
    const withFavourites = await analyse(CASE_B_FAVOURITES)
    const without = await analyse([])
    expect(withFavourites.response.status).toBe(200)
    expect(withFavourites.body.consistency).toEqual({ flags: [] })
    expect(without.body.consistency).toEqual({ flags: [flag('black')] })
    expect([withFavourites.body.overall_recommendation, withFavourites.body.verdict_score]).toEqual([without.body.overall_recommendation, without.body.verdict_score])
    expect(withFavourites.response.headers.get('X-Verdict-Scoring-Version')).toBe('verdict-score/3')
    // The favourites are not echoed in the result or the logs.
    expect(JSON.stringify(withFavourites.body)).not.toContain('Gray')
    expect(withFavourites.logs).not.toContain('Gray')
  })
})

// The authentic recording and manifest are git-ignored local files: this runs where they exist and is skipped elsewhere (CI).
const ROOT = path.join(__dirname, '..', '..')
const CASE_B = { manifest: path.join(ROOT, 'benchmark/data/phase4-smoke/b-views.json'), recording: path.join(ROOT, 'benchmark/results/2026-11-30T18-33-11-502Z-gpt-6.1-terra-low.recording.json') }
const describeLocal = existsSync(CASE_B.manifest) && existsSync(CASE_B.recording) ? describe : describe.skip

describeLocal('the historical Case B recording (local only)', () => {
  it('matches its manifest strictly and no longer raises colour_not_observed; verdict and score unchanged', () => {
    const cases = loadCases(CASE_B.manifest)
    const recording = loadRecording(CASE_B.recording)
    expect(datasetFingerprint(cases)).toBe(recording.dataset_fingerprint)
    expect(recording.dataset_fingerprint).toBe('a0d72b998c35')
    const detail = detailsFromRecording(recording, cases)[0]
    expect([detail.band, detail.score]).toEqual(['Highly Recommended', 4.6])
    expect(runConsistencyFlags(cases[0], detail as never)).toEqual([])
    expect(runConsistencyFlags({ ...cases[0], style_profile: { ...cases[0].style_profile, favoriteColors: [] } }, detail as never)).toEqual(['colour_not_observed'])
  })
})
