/**
 * Block-level validity (backlog B): the adapter that judges each optional block
 * with the production builders, its aggregation, the benchmark records and the
 * companion evaluation report.
 *
 * Every output below is hand-written for these tests. None is a model output,
 * and none stands in for a recording. The two Case C checks at the end read the
 * real recordings of 2026-11-30 when they exist on this machine; they are
 * git-ignored, so those checks are skipped elsewhere.
 */

import { afterEach, describe, expect, it, jest } from '@jest/globals'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

jest.mock('server-only', () => ({}), { virtual: true })

import {
  BLOCK_IDS,
  BLOCK_VALIDITY_FORMAT,
  DIAGNOSTIC_PATTERN,
  MIN_CASES_FOR_CONCLUSION,
  PARTIAL_BLOCKS,
  blockContextOf,
  blockSupported,
  measureRunBlocks,
  outputSchemaMajor,
  isBlockValidityFailure,
  summarizeBlockValidity,
  type RunBlockValidity,
  type RunOutput,
} from '@/benchmark/blockValidity'
import { MIN_CASES_PER_MODE, benchmarkBlockValidityOrFailure, evaluateAcceptance, manifestSchema, recordFromResult, resultsFileContent, summarize, summarizeBenchmarkBlockValidity, type BenchmarkCase, type RunOptions } from '@/benchmark/harness'
import { BLOCK_VALIDITY_REPORT_FORMAT, evaluateBlockValidity, evaluateBlockValidityOrFailure, renderBlockValidityMarkdown, serializeBlockValidityReport } from '@/evaluation/blockValidityReport'
import { REPORT_FORMAT, detailsFromRecording, evaluateRecording, renderMarkdown, serializeReport, type EvaluationReport } from '@/evaluation/evaluate'
import { assessBaselineUpdate } from '@/evaluation/regression'
import { DATASETS, datasetPaths, loadCases, loadRecording, loadReferenceSet, type DatasetId } from '@/evaluation/load'
import { MIN_SAMPLE } from '@/evaluation/quality'
import { RECORDING_FORMAT, datasetFingerprint, type Recording } from '@/evaluation/recording'
import { visualContextOf } from '@/evaluation/visualEvidence'
import { GARMENT_MODES } from '@/lib/constants/garmentModes'
import { ANALYSIS_OUTPUT_SCHEMA_VERSION, schemaCapabilities, validateRawOpenAIAnalysis } from '@/lib/services/openai/openAIAnalysisSchema'
import { buildShoppingAdvisor } from '@/lib/services/shoppingAdvisorService'
import { buildOutfitComponents } from '@/lib/services/outfitComponentsService'
import { buildVisualEvidence } from '@/lib/services/visualEvidenceService'
import * as visualEvidenceService from '@/lib/services/visualEvidenceService'
import * as shoppingAdvisorService from '@/lib/services/shoppingAdvisorService'
import { parseAIStyleProfile } from '@/lib/services/aiStyleProfileService'
import { VALID_RECOMMENDATION, allRated, makeDimensions } from '../helpers/fixtures'

const ROOT = process.cwd()
const NO_PREFERENCES = { preferredStyles: [], favoriteColors: [], occasionPreferences: [] }
const OPTIONS: RunOptions = { model: 'gpt-6.1-terra', reasoningEffort: 'low', maxOutputTokens: 4000, runsPerCase: 1, maxUsd: 1 }

/** A synthetic Style DNA profile, taken from a committed synthetic dataset so that it passes the production validator. */
const STYLE_DNA = (() => {
  const withDna = loadCases(datasetPaths(ROOT, 'scenarios-v4').casesPath).find((benchmarkCase) => benchmarkCase.style_dna)
  if (!withDna?.style_dna) throw new Error('scenarios-v4 has no case with Style DNA')
  return withDna.style_dna
})()

type Mode = 'single' | 'same_garment_views' | 'outfit_items'

function makeCase(id: string, mode: Mode, options: { dna?: boolean; garments?: number } = {}): BenchmarkCase {
  const garments = options.garments ?? (mode === 'single' ? 1 : 3)
  return manifestSchema.parse({
    version: 1,
    cases: [{
      id,
      category: mode === 'single' ? 'single_garment' : 'multiple_garments',
      description: 'Hand-written block validity fixture.',
      source: 'synthetic',
      photo: 'photo.jpg',
      garment: 'garment-1.jpg',
      occasion: 'Client Presentation',
      expected: {},
      ...(mode === 'single' ? {} : { garment_mode: mode, extra_garments: Array.from({ length: garments - 1 }, (_, index) => `garment-${index + 2}.jpg`) }),
      ...(options.dna ? { style_dna: STYLE_DNA } : {}),
    }],
  }).cases[0]
}

const CATEGORIES = ['outerwear', 'bottom', 'footwear'] as const

function observation(image: number, category: string) {
  return { image, garment: 'Tailored item', category, identification: 'observed', colours: { dominant: ['navy'], secondary: [] }, colour_status: 'observed', pattern: 'solid', details: ['Clean seams'], limits: [] }
}

function observationsFor(mode: Mode, count: number) {
  if (mode === 'same_garment_views') return { images: Array.from({ length: count }, (_, index) => observation(index + 1, 'outerwear')), views: { same_garment: 'yes' } }
  return { images: Array.from({ length: count }, (_, index) => observation(index + 1, mode === 'single' ? 'outerwear' : CATEGORIES[index])) }
}

function evidence(drop: string[] = []) {
  const entry = { sources: ['garment_images', 'occasion'], cites: ['g1.type'], support: 'sufficient' }
  return Object.fromEntries(['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'].filter((key) => !drop.includes(key)).map((key) => [key, entry]))
}

function outfitComponents(count = 3, change: (item: Record<string, unknown>) => Record<string, unknown> = (item) => item) {
  return Array.from({ length: count }, (_, index) => change({
    item: index + 1,
    garment_type: CATEGORIES[index],
    assessment: 'Works well',
    note: 'A clean, structured piece that suits the occasion.',
    supports: ['formality'],
    cites: [`g${index + 1}.type`],
  }))
}

/** A complete output in which every block the case can carry is valid. */
function fullOutput(benchmarkCase: BenchmarkCase): Record<string, unknown> {
  const context = blockContextOf(benchmarkCase)
  return {
    status: 'complete',
    dimensions: allRated('Good'),
    observations: observationsFor(context.garmentMode, context.garmentCount),
    evidence: evidence(),
    ...(context.garmentMode === 'outfit_items' ? { outfit_components: outfitComponents(context.garmentCount) } : {}),
    shopping_advisor: { recommendations: context.hasStyleDna ? [VALID_RECOMMENDATION] : [] },
  }
}

function complete(output: Record<string, unknown>): RunOutput {
  const result = validateRawOpenAIAnalysis(output)
  if (result.status !== 'complete') throw new Error('fixture is not complete')
  return { outcome: 'complete', result }
}

const measure = (benchmarkCase: BenchmarkCase, output: RunOutput, schema = ANALYSIS_OUTPUT_SCHEMA_VERSION, run = 1) => measureRunBlocks(benchmarkCase, run, output, schema)

const OUTFIT_DNA = makeCase('outfit-dna', 'outfit_items', { dna: true })
const SINGLE = makeCase('single-plain', 'single')
const VIEWS = makeCase('views-plain', 'same_garment_views', { garments: 2 })

afterEach(() => {
  jest.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// One run, block by block
// ---------------------------------------------------------------------------

describe('measuring the blocks of one run with the production builders', () => {
  it('1. reports every block available when every block is valid', () => {
    const result = measure(OUTFIT_DNA, complete(fullOutput(OUTFIT_DNA)))
    expect(result.core).toBe('complete')
    for (const block of BLOCK_IDS) expect(result.blocks[block]).toEqual({ status: 'available', diagnostics: [] })
  })

  it('2. reports missing observations as unavailable (absent), and evidence that cites them as refused, as production does', () => {
    const output = fullOutput(SINGLE)
    delete output.observations
    const result = measure(SINGLE, complete(output))
    expect(result.blocks.observations).toEqual({ status: 'unavailable', diagnostics: ['absent'] })
    // Evidence may cite only validated observations: with none, every citation is invalid.
    expect(result.blocks.rating_evidence).toEqual({ status: 'unavailable', diagnostics: ['problem.invalid_citation'] })
  })

  it('3. reports malformed observations with the validator problem code and the schema path', () => {
    const output = { ...fullOutput(SINGLE), observations: { images: 'not a list' } }
    expect(measure(SINGLE, complete(output)).blocks.observations).toEqual({ status: 'unavailable', diagnostics: ['issue_path.images', 'problem.schema'] })
    const mismapped = { ...fullOutput(SINGLE), observations: { images: [observation(2, 'outerwear')] } }
    expect(measure(SINGLE, complete(mismapped)).blocks.observations).toEqual({ status: 'unavailable', diagnostics: ['problem.image_mapping'] })
  })

  it('4. reports rating evidence as available, partial or unavailable exactly as the production builder does', () => {
    const cases: Array<[unknown, string, string[]]> = [
      [evidence(), 'available', []],
      [evidence(['seasonality']), 'partial', ['problem.missing_dimension']],
      ['not an object', 'unavailable', ['issue_path.(root)', 'problem.schema']],
      [undefined, 'unavailable', ['absent']],
    ]
    for (const [raw, status, diagnostics] of cases) {
      const output: Record<string, unknown> = { ...fullOutput(SINGLE), evidence: raw }
      if (raw === undefined) delete output.evidence
      const production = buildVisualEvidence({ rawObservations: output.observations, rawEvidence: output.evidence, dimensions: allRated('Good'), garmentMode: 'single', garmentCount: 1, hasStyleDna: false, styleProfile: NO_PREFERENCES })
      jest.spyOn(console, 'warn').mockImplementation(() => undefined)
      expect(production.evidence.availability).toBe(status)
      expect(measure(SINGLE, complete(output)).blocks.rating_evidence).toEqual({ status, diagnostics })
    }
  })

  it('5. refuses outfit components whose garment type is not a category, and reports the field', () => {
    const output = { ...fullOutput(OUTFIT_DNA), outfit_components: outfitComponents(3, (item) => ({ ...item, garment_type: 'Blazer' })) }
    const result = measure(OUTFIT_DNA, complete(output))
    expect(result.blocks.outfit_components).toEqual({ status: 'unavailable', diagnostics: ['issue_path.*.garment_type'] })
    expect(result.blocks.outfit_contributions).toEqual({ status: 'unavailable', diagnostics: ['parent.outfit_components_unavailable'] })
    // The other blocks of the run are judged on their own.
    expect(result.blocks.observations.status).toBe('available')
    expect(result.blocks.shopping_advisor.status).toBe('available')
  })

  it('6. keeps valid outfit components whose contributions are refused for some items, as partial', () => {
    const output = { ...fullOutput(OUTFIT_DNA), outfit_components: outfitComponents(3, (item) => (item.item === 2 ? { ...item, cites: ['g1.type'] } : item)) }
    const result = measure(OUTFIT_DNA, complete(output))
    expect(result.blocks.outfit_components).toEqual({ status: 'available', diagnostics: [] })
    expect(result.blocks.outfit_contributions).toEqual({ status: 'partial', diagnostics: ['problem.foreign_citation'] })
  })

  it('7. reports a complete refusal of the outfit block, with or without a code from the validator', () => {
    const missing = fullOutput(OUTFIT_DNA)
    delete missing.outfit_components
    expect(measure(OUTFIT_DNA, complete(missing)).blocks.outfit_components).toEqual({ status: 'unavailable', diagnostics: ['absent'] })
    // The item-numbering check throws a plain error: production logs no code and no path, and that limit is reported as such.
    const renumbered = { ...fullOutput(OUTFIT_DNA), outfit_components: outfitComponents(3, (item) => ({ ...item, item: item.item === 3 ? 1 : item.item })) }
    expect(measure(OUTFIT_DNA, complete(renumbered)).blocks.outfit_components).toEqual({ status: 'unavailable', diagnostics: ['no_detail'] })
    // Contributions that no item stated are unavailable in production, without a refusal code.
    const silent = { ...fullOutput(OUTFIT_DNA), outfit_components: outfitComponents(3, ({ supports: _s, cites: _c, ...item }) => item) }
    expect(measure(OUTFIT_DNA, complete(silent)).blocks.outfit_contributions).toEqual({ status: 'unavailable', diagnostics: ['no_detail'] })
  })

  it('8. marks the outfit blocks not applicable outside the outfit mode, even when the output carries them', () => {
    for (const benchmarkCase of [SINGLE, VIEWS]) {
      const result = measure(benchmarkCase, complete({ ...fullOutput(benchmarkCase), outfit_components: outfitComponents(3) }))
      expect(result.blocks.outfit_components).toEqual({ status: 'not_applicable', diagnostics: [] })
      expect(result.blocks.outfit_contributions).toEqual({ status: 'not_applicable', diagnostics: [] })
      expect(result.blocks.observations.status).toBe('available')
    }
  })

  it('9. marks the Shopping Advisor not applicable without Style DNA, whatever the output says', () => {
    const result = measure(SINGLE, complete({ ...fullOutput(SINGLE), shopping_advisor: { recommendations: [VALID_RECOMMENDATION] } }))
    expect(result.blocks.shopping_advisor).toEqual({ status: 'not_applicable', diagnostics: [] })
    expect(buildShoppingAdvisor({ recommendations: [VALID_RECOMMENDATION] }, false).availability).toBe('requires_style_dna')
  })

  it('10. reports a valid Shopping Advisor with Style DNA as available', () => {
    const withDna = makeCase('single-dna', 'single', { dna: true })
    expect(measure(withDna, complete(fullOutput(withDna))).blocks.shopping_advisor).toEqual({ status: 'available', diagnostics: [] })
  })

  it('11. follows production for an empty recommendation list: refused with Style DNA (at least one is required), not applicable without', () => {
    const withDna = makeCase('single-dna', 'single', { dna: true })
    const empty = { ...fullOutput(withDna), shopping_advisor: { recommendations: [] } }
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(buildShoppingAdvisor({ recommendations: [] }, true).availability).toBe('unavailable')
    expect(measure(withDna, complete(empty)).blocks.shopping_advisor).toEqual({ status: 'unavailable', diagnostics: ['issue_path.recommendations'] })
    expect(measure(SINGLE, complete({ ...fullOutput(SINGLE), shopping_advisor: { recommendations: [] } })).blocks.shopping_advisor.status).toBe('not_applicable')
  })

  it('12. reports an invalid Shopping Advisor with the field that failed', () => {
    const withDna = makeCase('single-dna', 'single', { dna: true })
    const invalid = { ...fullOutput(withDna), shopping_advisor: { recommendations: [{ ...VALID_RECOMMENDATION, match_level: 'Perfect' }] } }
    expect(measure(withDna, complete(invalid)).blocks.shopping_advisor).toEqual({ status: 'unavailable', diagnostics: ['issue_path.recommendations.*.match_level'] })
    const missing = fullOutput(withDna)
    delete missing.shopping_advisor
    expect(measure(withDna, complete(missing)).blocks.shopping_advisor).toEqual({ status: 'unavailable', diagnostics: ['absent'] })
  })

  it('13. never judges the blocks of a run whose core output was invalid or whose request failed', () => {
    const invalid = measure(OUTFIT_DNA, { outcome: 'error', error_code: 'invalid_response' })
    const failed = measure(OUTFIT_DNA, { outcome: 'error', error_code: 'timeout' })
    expect(invalid.core).toBe('core_invalid')
    expect(failed.core).toBe('request_failed')
    for (const block of BLOCK_IDS) {
      expect(invalid.blocks[block]).toEqual({ status: 'unmeasurable', reason: 'core_invalid', diagnostics: [] })
      expect(failed.blocks[block]).toEqual({ status: 'unmeasurable', reason: 'request_failed', diagnostics: [] })
    }
    // A block that does not apply to the case stays not applicable.
    expect(measure(SINGLE, { outcome: 'error', error_code: 'invalid_response' }).blocks.outfit_components.status).toBe('not_applicable')
  })

  it('14. treats unable_to_analyze as an abstention, never as failed blocks', () => {
    const result = measure(OUTFIT_DNA, { outcome: 'unable_to_analyze' })
    expect(result.core).toBe('abstained')
    for (const block of BLOCK_IDS) expect(result.blocks[block]).toEqual({ status: 'unmeasurable', reason: 'abstained', diagnostics: [] })
    const summary = summarizeBlockValidity([result])
    for (const block of BLOCK_IDS) expect(summary.blocks[block]).toMatchObject({ eligible_runs: 0, unavailable_runs: 0, available_rate: null, figure_status: 'unavailable' })
  })

  it('15. never counts a block that the output schema of the recording could not carry', () => {
    const output = fullOutput(OUTFIT_DNA)
    const v2 = measure(OUTFIT_DNA, complete(output), 'analysis-output/2')
    expect(v2.blocks.observations).toEqual({ status: 'unmeasurable', reason: 'unsupported_schema', diagnostics: [] })
    expect(v2.blocks.rating_evidence).toEqual({ status: 'unmeasurable', reason: 'unsupported_schema', diagnostics: [] })
    expect(v2.blocks.outfit_contributions).toEqual({ status: 'unmeasurable', reason: 'unsupported_schema', diagnostics: [] })
    expect(v2.blocks.outfit_components.status).toBe('available')
    expect(v2.blocks.shopping_advisor.status).toBe('available')
    const v1 = measure(OUTFIT_DNA, complete(output), 'analysis-output/1')
    expect(v1.blocks.outfit_components).toEqual({ status: 'unmeasurable', reason: 'unsupported_schema', diagnostics: [] })
    const v3 = measure(OUTFIT_DNA, complete(output), 'analysis-output/3')
    expect(v3.blocks.observations.status).toBe('available')
    expect(v3.blocks.outfit_contributions.reason).toBe('unsupported_schema')
    // The schema reading agrees with the production capabilities wherever those state one.
    for (const version of ['analysis-output/1', 'analysis-output/2', 'analysis-output/3', 'analysis-output/4', 'analysis-output/4.1', 'something-else/9']) {
      expect(blockSupported('observations', version)).toBe(schemaCapabilities(version).visualEvidence)
      expect(blockSupported('outfit_contributions', version)).toBe(schemaCapabilities(version).phase4)
      expect(outputSchemaMajor(version) >= 3).toBe(schemaCapabilities(version).visualEvidence)
    }
  })

  it('never invents a partial state for a block whose production contract has none', () => {
    expect([...PARTIAL_BLOCKS].sort()).toEqual(['outfit_contributions', 'rating_evidence'])
    const summary = summarizeBlockValidity([measure(OUTFIT_DNA, complete(fullOutput(OUTFIT_DNA)))])
    for (const block of BLOCK_IDS) {
      expect('partial_runs' in summary.blocks[block]).toBe(PARTIAL_BLOCKS.has(block))
      expect('partial_rate' in summary.blocks[block]).toBe(PARTIAL_BLOCKS.has(block))
    }
  })

  it('uses the outfit observations validated first, as the route does: refused observations cost the contributions their citations', () => {
    const output: Record<string, unknown> = { ...fullOutput(OUTFIT_DNA), observations: { images: [observation(1, 'outerwear')] } }
    const result = measure(OUTFIT_DNA, complete(output))
    expect(result.blocks.observations.status).toBe('unavailable')
    expect(result.blocks.outfit_components.status).toBe('available')
    expect(result.blocks.outfit_contributions).toEqual({ status: 'unavailable', diagnostics: ['problem.invalid_citation'] })
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const production = buildOutfitComponents(output.outfit_components, 'outfit_items', 3, undefined, { availability: 'unavailable', images: [] })
    expect(production.contributions).toBe('unavailable')
  })

  it('derives the case context exactly as the existing evaluation does, for every committed dataset', () => {
    for (const id of Object.keys(DATASETS) as DatasetId[]) {
      for (const benchmarkCase of loadCases(datasetPaths(ROOT, id).casesPath)) {
        const context = blockContextOf(benchmarkCase)
        const visual = visualContextOf(benchmarkCase)
        expect({ mode: context.garmentMode, garmentCount: context.garmentCount, hasStyleDna: context.hasStyleDna }).toEqual({ mode: visual.mode, garmentCount: visual.garmentCount, hasStyleDna: visual.hasStyleDna })
      }
    }
  })

  it('restores the console after every builder call and lets unrelated warnings through', () => {
    const before = console.warn
    const passed: unknown[] = []
    console.warn = (...args: unknown[]) => { passed.push(args) }
    try {
      const output = fullOutput(OUTFIT_DNA)
      delete output.observations
      measure(OUTFIT_DNA, complete(output))
      expect(passed).toEqual([])
      expect(console.warn).not.toBe(before)
      console.warn('unrelated')
      expect(passed).toEqual([['unrelated']])
    } finally {
      console.warn = before
    }
  })
})

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

describe('aggregating block validity', () => {
  it('16. gives an empty dataset counts of zero and no rate at all', () => {
    const summary = summarizeBlockValidity([])
    expect(summary.format).toBe(BLOCK_VALIDITY_FORMAT)
    expect(summary.runs).toEqual({ attempted: 0, core_valid: 0, complete: 0, abstained: 0, core_invalid: 0, request_failed: 0, output_withheld: 0 })
    for (const block of BLOCK_IDS) {
      expect(summary.blocks[block]).toMatchObject({ eligible_runs: 0, eligible_cases: 0, available_rate: null, unavailable_rate: null, figure_status: 'unavailable', diagnostics: {} })
      for (const mode of GARMENT_MODES) expect(summary.by_mode[mode].blocks[block].available_rate).toBeNull()
    }
  })

  it('17. counts runs and cases apart when a case is run several times', () => {
    const output = complete(fullOutput(OUTFIT_DNA))
    const summary = summarizeBlockValidity([1, 2, 3].map((run) => measure(OUTFIT_DNA, output, ANALYSIS_OUTPUT_SCHEMA_VERSION, run)))
    expect(summary.runs.attempted).toBe(3)
    expect(summary.cases).toBe(1)
    expect(summary.blocks.observations).toMatchObject({ eligible_runs: 3, eligible_cases: 1, available_runs: 3, available_rate: 1, figure_status: 'insufficient_sample' })
  })

  it('18. aggregates per garment mode, and the modes add up to the totals', () => {
    const runs: RunBlockValidity[] = [
      measure(SINGLE, complete(fullOutput(SINGLE))),
      measure(VIEWS, complete(fullOutput(VIEWS))),
      measure(OUTFIT_DNA, complete({ ...fullOutput(OUTFIT_DNA), outfit_components: outfitComponents(3, (item) => ({ ...item, garment_type: 'Blazer' })) })),
      measure(OUTFIT_DNA, { outcome: 'unable_to_analyze' }, ANALYSIS_OUTPUT_SCHEMA_VERSION, 2),
    ]
    const summary = summarizeBlockValidity(runs)
    expect(summary.by_mode.single.runs.attempted).toBe(1)
    expect(summary.by_mode.same_garment_views.runs.attempted).toBe(1)
    expect(summary.by_mode.outfit_items.runs).toMatchObject({ attempted: 2, complete: 1, abstained: 1, core_valid: 2 })
    expect(summary.blocks.outfit_components).toMatchObject({ attempted_runs: 4, not_applicable_runs: 2, eligible_runs: 1, unavailable_runs: 1, unavailable_rate: 1, unmeasurable_runs: { abstained: 1 } })
    for (const block of BLOCK_IDS) {
      const total = summary.blocks[block]
      const keys = ['attempted_runs', 'not_applicable_runs', 'eligible_runs', 'available_runs', 'unavailable_runs'] as const
      for (const key of keys) expect(GARMENT_MODES.reduce((sum, mode) => sum + summary.by_mode[mode].blocks[block][key], 0)).toBe(total[key])
      expect(total.attempted_runs).toBe(total.not_applicable_runs + total.eligible_runs + Object.values(total.unmeasurable_runs).reduce((sum, count) => sum + count, 0))
    }
  })

  it('19. counts each refusal diagnostic once per run, in a stable order', () => {
    const refused = complete({ ...fullOutput(OUTFIT_DNA), outfit_components: outfitComponents(3, (item) => ({ ...item, garment_type: 'Blazer', assessment: 'Great' })) })
    const runs = [1, 2].map((run) => measure(OUTFIT_DNA, refused, ANALYSIS_OUTPUT_SCHEMA_VERSION, run))
    const summary = summarizeBlockValidity(runs)
    // Three items each fail two fields; per run each field is counted once.
    expect(summary.blocks.outfit_components.diagnostics).toEqual({ 'issue_path.*.assessment': 2, 'issue_path.*.garment_type': 2 })
    expect(Object.keys(summary.blocks.outfit_components.diagnostics)).toEqual([...Object.keys(summary.blocks.outfit_components.diagnostics)].sort())
    for (const run of runs) for (const block of BLOCK_IDS) for (const code of run.blocks[block].diagnostics) expect(code).toMatch(DIAGNOSTIC_PATTERN)
  })

  it('20. serialises identically whatever the order of the runs', () => {
    const recording = loadRecording(datasetPaths(ROOT, 'scenarios-v4').recordingPath)
    const cases = loadCases(datasetPaths(ROOT, 'scenarios-v4').casesPath)
    const reversed: Recording = { ...recording, entries: [...recording.entries].reverse() }
    const a = serializeBlockValidityReport(evaluateBlockValidity(recording, cases, 'mock'))
    const b = serializeBlockValidityReport(evaluateBlockValidity(reversed, [...cases].reverse(), 'mock'))
    expect(b).toBe(a)
    expect(serializeBlockValidityReport(evaluateBlockValidity(recording, cases, 'mock'))).toBe(a)
  })

  it('keeps the minimum sample equal to the evaluation and benchmark minimums', () => {
    expect(MIN_CASES_FOR_CONCLUSION).toBe(MIN_SAMPLE)
    expect(MIN_CASES_FOR_CONCLUSION).toBe(MIN_CASES_PER_MODE)
  })
})

// ---------------------------------------------------------------------------
// The benchmark records
// ---------------------------------------------------------------------------

describe('benchmark records', () => {
  it('attaches block validity to every record, and summarises it apart from the existing summary', () => {
    const records = [
      recordFromResult({ benchmarkCase: OUTFIT_DNA, run: 1, options: OPTIONS, latencyMs: 10, usage: null, result: validateRawOpenAIAnalysis(fullOutput(OUTFIT_DNA)) }),
      recordFromResult({ benchmarkCase: OUTFIT_DNA, run: 2, options: OPTIONS, latencyMs: 10, usage: null, errorCode: 'invalid_response' }),
      recordFromResult({ benchmarkCase: SINGLE, run: 1, options: OPTIONS, latencyMs: 10, usage: null, result: { status: 'unable_to_analyze', reason: 'No person visible.', confidence: 'Low', next_step: 'Retake.' } }),
    ]
    expect(records.map((record) => record.block_validity?.core)).toEqual(['complete', 'core_invalid', 'abstained'])
    const blocks = summarizeBenchmarkBlockValidity(records)
    const summary = summarize(records, [OUTFIT_DNA, SINGLE])
    // The existing metric is untouched, and the block counts reproduce its numerator and denominator.
    expect(summary.valid_output_rate).toBeCloseTo(2 / 3, 10)
    expect(blocks.runs.core_valid / blocks.runs.attempted).toBeCloseTo(summary.valid_output_rate as number, 10)
    expect(blocks.blocks.outfit_components).toMatchObject({ eligible_runs: 1, available_runs: 1, not_applicable_runs: 1, unmeasurable_runs: { core_invalid: 1 } })
  })

  it('refuses a record without block validity instead of dropping the run', () => {
    const record = recordFromResult({ benchmarkCase: SINGLE, run: 1, options: OPTIONS, latencyMs: 10, usage: null, result: validateRawOpenAIAnalysis(fullOutput(SINGLE)) })
    const { block_validity: _dropped, ...withoutBlocks } = record
    expect(() => summarizeBenchmarkBlockValidity([record, withoutBlocks])).toThrow('has no block validity')
  })

  it('leaves the results file exactly as it was unless block validity is passed, and then adds one key at the end', () => {
    const outcome = { records: [], stoppedEarly: false }
    const base = { options: OPTIONS, promptVersion: '5a46417ea17e', promptVersionsByMode: { single: '5a46417ea17e' }, schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION, summary: summarize([], []), outcome }
    expect(Object.keys(resultsFileContent(base))).toEqual(['options', 'prompt_version', 'prompt_versions', 'schema_version', 'summary', 'stoppedEarly', 'records'])
    const withBlocks = resultsFileContent({ ...base, blockValidity: summarizeBlockValidity([]) })
    expect(Object.keys(withBlocks)).toEqual(['options', 'prompt_version', 'prompt_versions', 'schema_version', 'summary', 'stoppedEarly', 'records', 'block_validity'])
  })
})

// ---------------------------------------------------------------------------
// The companion evaluation report and compatibility
// ---------------------------------------------------------------------------

function datasetReport(id: DatasetId): { report: EvaluationReport; blocks: ReturnType<typeof evaluateBlockValidity>; committed: string | null } {
  const paths = datasetPaths(ROOT, id)
  const cases = loadCases(paths.casesPath)
  const recording = loadRecording(paths.recordingPath)
  const references = paths.referencesPath ? loadReferenceSet(paths.referencesPath, cases) : undefined
  const committed = paths.baselinePath ? readFileSync(paths.baselinePath, 'utf8').replace(/\r\n/g, '\n') : null
  const promptVersion = committed ? (JSON.parse(committed) as EvaluationReport).evaluated_with.prompt_version : '000000000000'
  const report = evaluateRecording(recording, cases, { promptVersion, schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION }, 'mock', { references })
  return { report, blocks: evaluateBlockValidity(recording, cases, 'mock'), committed }
}

describe('the companion report and the existing evaluation', () => {
  it('21. leaves every existing figure alone: the core-valid count reproduces the existing valid rate on every dataset', () => {
    for (const id of Object.keys(DATASETS) as DatasetId[]) {
      const { report, blocks } = datasetReport(id)
      const scored = blocks.summary.runs.attempted - blocks.summary.runs.output_withheld
      expect(blocks.summary.runs.core_valid / scored).toBeCloseTo(report.metrics.structured_output.valid_rate as number, 4)
      expect(blocks.summary.runs.core_invalid + blocks.summary.runs.request_failed).toBe(report.metrics.structured_output.invalid_runs)
      expect(blocks.summary.runs.output_withheld).toBe(report.metrics.withheld_runs)
      expect(report.report_format).toBe(REPORT_FORMAT)
    }
  })

  it('22. keeps every committed baseline byte-identical to a fresh report, in report format /6', () => {
    expect(REPORT_FORMAT).toBe('verdict-evaluation-report/6')
    for (const id of Object.keys(DATASETS) as DatasetId[]) {
      const { report, committed } = datasetReport(id)
      if (committed === null) continue
      expect(serializeReport(report)).toBe(committed)
      expect(committed).not.toContain('block_validity')
    }
  })

  it('agrees with the existing per-case availability figures, which use the same validators per case instead of per run', () => {
    const perCase = (blocks: ReturnType<typeof evaluateBlockValidity>, block: (typeof BLOCK_IDS)[number]) => {
      const byCase = new Map<string, number[]>()
      for (const run of blocks.runs) {
        const status = run.blocks[block].status
        if (status === 'available' || status === 'partial' || status === 'unavailable') byCase.set(run.case_id, [...(byCase.get(run.case_id) ?? []), status === 'available' ? 1 : 0])
      }
      const means = [...byCase.values()].map((values) => values.reduce((a, b) => a + b, 0) / values.length)
      return means.length === 0 ? null : means.reduce((a, b) => a + b, 0) / means.length
    }
    for (const id of ['scenarios-v3', 'scenarios-v4'] as DatasetId[]) {
      const { report, blocks } = datasetReport(id)
      expect(perCase(blocks, 'observations')).toBeCloseTo(report.quality.visual_evidence.structural.observations_valid_rate.value as number, 4)
      expect(perCase(blocks, 'rating_evidence')).toBeCloseTo(report.quality.visual_evidence.structural.evidence_complete_rate.value as number, 4)
      expect(perCase(blocks, 'outfit_components')).toBeCloseTo(report.quality.multi_image.outfit_items.completeness_rate.value as number, 4)
      expect(perCase(blocks, 'shopping_advisor')).toBeCloseTo(report.quality.shopping_advisor.availability_rate.value as number, 4)
    }
  })

  it('23. replays without any network access or model call', () => {
    const fetchSpy = jest.fn(() => { throw new Error('network') })
    const original = globalThis.fetch
    const key = process.env.OPENAI_API_KEY
    globalThis.fetch = fetchSpy as unknown as typeof fetch
    delete process.env.OPENAI_API_KEY
    try {
      for (const id of Object.keys(DATASETS) as DatasetId[]) {
        const paths = datasetPaths(ROOT, id)
        evaluateBlockValidity(loadRecording(paths.recordingPath), loadCases(paths.casesPath), 'mock')
      }
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      globalThis.fetch = original
      if (key !== undefined) process.env.OPENAI_API_KEY = key
    }
  })

  it('24. carries no model text, image path or prompt text in the companion report', () => {
    for (const id of Object.keys(DATASETS) as DatasetId[]) {
      const paths = datasetPaths(ROOT, id)
      const cases = loadCases(paths.casesPath)
      const recording = loadRecording(paths.recordingPath)
      const report = evaluateBlockValidity(recording, cases, 'mock')
      const text = `${serializeBlockValidityReport(report)}\n${renderBlockValidityMarkdown(report)}`
      const strings = new Set<string>()
      const collect = (value: unknown) => {
        // Free text (reasons, notes, garment names, details): enum tokens such as `insufficient` are not model text.
        if (typeof value === 'string' && value.length >= 8 && value.includes(' ')) strings.add(value)
        else if (Array.isArray(value)) value.forEach(collect)
        else if (value && typeof value === 'object') Object.values(value).forEach(collect)
      }
      for (const entry of recording.entries) collect(entry.output)
      for (const value of strings) expect(text).not.toContain(value)
      for (const benchmarkCase of cases) for (const file of [benchmarkCase.photo, benchmarkCase.garment, ...(benchmarkCase.extra_garments ?? [])]) expect(text).not.toContain(file)
      for (const run of report.runs) for (const block of BLOCK_IDS) for (const code of run.blocks[block].diagnostics) expect(code).toMatch(DIAGNOSTIC_PATTERN)
      expect(report.report_format).toBe(BLOCK_VALIDITY_REPORT_FORMAT)
    }
  })

  it('marks a recording made for another manifest, and a partial selection', () => {
    const paths = datasetPaths(ROOT, 'scenarios-v4')
    const cases = loadCases(paths.casesPath)
    const recording = { ...loadRecording(paths.recordingPath), dataset_fingerprint: '000000000000' }
    const report = evaluateBlockValidity(recording, cases, 'replay', { selection: { caseIds: [cases[0].id] } })
    expect(report.dataset.matches_recording).toBe(false)
    expect(report.selection.partial).toBe(true)
    expect(report.summary.cases).toBe(1)
    expect(renderBlockValidityMarkdown(report)).toContain('WARNING: the manifest differs')
    // The evaluation report of the same mismatched replay says so too, and can never become a baseline.
    const evaluation = evaluateRecording(recording, cases, { promptVersion: recording.prompt_version, schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION }, 'replay')
    expect(evaluation.dataset.matches_recording).toBe(false)
    expect(renderMarkdown(evaluation)).toContain('DIFFERS from the dataset the recording was made with')
    const decision = assessBaselineUpdate(null, evaluation)
    expect(decision.allowed).toBe(false)
    expect(decision.allowed ? [] : decision.reasons).toContain('The recording was made for a different dataset than the manifest.')
  })
})

// ---------------------------------------------------------------------------
// Synthetic technical acceptance: the Case C condition, reproduced without the historical files
// ---------------------------------------------------------------------------

describe('synthetic Case C regression fixture (technical acceptance; runs everywhere, no recording needed)', () => {
  // Hand-written. The same CONDITION as the 2026-11-30 Case C run (a garment name where one of the eight
  // categories is required), not a copy of that run. Both outputs carry identical ratings.
  const RATINGS = makeDimensions({ occasion: 'Good', formality: 'Good', style_preference_match: 'Fair', color: 'Good', seasonality: 'Good', style: 'Good' })
  const invalidCase = makeCase('syn-c-invalid-type', 'outfit_items', { dna: true })
  const correctedCase = makeCase('syn-c-corrected', 'outfit_items', { dna: true })
  const withRatings = (benchmarkCase: BenchmarkCase, components: unknown) => ({ ...fullOutput(benchmarkCase), dimensions: RATINGS, outfit_components: components })
  const INVALID = withRatings(invalidCase, outfitComponents(3, (item) => ({ ...item, garment_type: ['Blazer', 'Dress trousers', 'Penny loafers'][(item.item as number) - 1] })))
  const CORRECTED = withRatings(correctedCase, outfitComponents(3))
  const cases = [invalidCase, correctedCase]
  const recording: Recording = {
    format: RECORDING_FORMAT,
    provenance: 'synthetic_fixture',
    model: 'gpt-6.1-terra',
    reasoning_effort: 'low',
    max_output_tokens: 4000,
    prompt_version: '000000000000',
    schema_version: ANALYSIS_OUTPUT_SCHEMA_VERSION,
    dataset_fingerprint: datasetFingerprint(cases),
    entries: [
      { case_id: invalidCase.id, run: 1, outcome: 'returned', output: INVALID, latency_ms: 0 },
      { case_id: correctedCase.id, run: 1, outcome: 'returned', output: CORRECTED, latency_ms: 0 },
    ],
  }

  it('replay path: both cores valid, the invalid fixture refused with the supported diagnostic, the corrected one available', () => {
    const blocks = evaluateBlockValidity(recording, cases, 'mock')
    const report = evaluateRecording(recording, cases, { promptVersion: '000000000000', schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION }, 'mock')
    expect(blocks.dataset.matches_recording).toBe(true)
    expect(report.metrics.structured_output.valid_rate).toBe(1)
    const byCase = new Map(blocks.runs.map((run) => [run.case_id, run]))
    const invalid = byCase.get(invalidCase.id)!
    const corrected = byCase.get(correctedCase.id)!
    expect(invalid.core).toBe('complete')
    expect(corrected.core).toBe('complete')
    expect(invalid.blocks.outfit_components).toEqual({ status: 'unavailable', diagnostics: ['issue_path.*.garment_type'] })
    expect(invalid.blocks.outfit_contributions).toEqual({ status: 'unavailable', diagnostics: ['parent.outfit_components_unavailable'] })
    expect(corrected.blocks.outfit_components).toEqual({ status: 'available', diagnostics: [] })
    expect(corrected.blocks.outfit_contributions).toEqual({ status: 'available', diagnostics: [] })
    for (const block of ['observations', 'rating_evidence', 'shopping_advisor'] as const) {
      expect(invalid.blocks[block].status).toBe('available')
      expect(corrected.blocks[block].status).toBe('available')
    }
    // Identical ratings give the identical deterministic verdict and score, whatever the outfit block.
    const details = new Map(detailsFromRecording(recording, cases).map((detail) => [detail.case_id, detail]))
    expect(details.get(invalidCase.id)).toMatchObject({ outcome: 'complete', band: details.get(correctedCase.id)!.band, score: details.get(correctedCase.id)!.score })
    expect(report.cases.map((entry) => entry.modal_outcome)).toEqual([details.get(correctedCase.id)!.band, details.get(correctedCase.id)!.band])
  })

  it('benchmark path: the same outcome on the run records, with the existing record fields unchanged', () => {
    const [invalid, corrected] = [[invalidCase, INVALID], [correctedCase, CORRECTED]].map(([benchmarkCase, output]) =>
      recordFromResult({ benchmarkCase: benchmarkCase as BenchmarkCase, run: 1, options: OPTIONS, latencyMs: 0, usage: null, result: validateRawOpenAIAnalysis(output) }))
    expect(invalid).toMatchObject({ outcome: 'complete', verdict: corrected.verdict, verdict_score: corrected.verdict_score })
    expect(invalid.block_validity?.blocks.outfit_components).toEqual({ status: 'unavailable', diagnostics: ['issue_path.*.garment_type'] })
    expect(invalid.block_validity?.blocks.outfit_contributions).toEqual({ status: 'unavailable', diagnostics: ['parent.outfit_components_unavailable'] })
    expect(corrected.block_validity?.blocks.outfit_components.status).toBe('available')
    expect(summarize([invalid, corrected], cases).valid_output_rate).toBe(1)
    expect(summarizeBenchmarkBlockValidity([invalid, corrected]).blocks.outfit_components).toMatchObject({ eligible_runs: 2, available_runs: 1, unavailable_runs: 1, diagnostics: { 'issue_path.*.garment_type': 1 } })
  })
})

// ---------------------------------------------------------------------------
// Safety of the warning capture
// ---------------------------------------------------------------------------

describe('capturing the builders\' warnings', () => {
  const warningLine = (event: string, extra: Record<string, unknown> = {}) => JSON.stringify({ level: 'warn', event, ts: '2026-01-01T00:00:00.000Z', ...extra })

  it('restores the console when a builder throws, and marks every applicable block measurement_error without touching the core outcome', () => {
    const before = console.warn
    jest.spyOn(visualEvidenceService, 'buildVisualEvidence').mockImplementation(() => {
      console.warn(warningLine('observations_unavailable', { validation: 'failed', problem_codes: ['schema'] }))
      throw new Error('builder failure with possible model text')
    })
    const result = measure(OUTFIT_DNA, complete(fullOutput(OUTFIT_DNA)))
    expect(console.warn).toBe(before)
    expect(result.core).toBe('complete')
    for (const block of BLOCK_IDS) expect(result.blocks[block]).toEqual({ status: 'unmeasurable', reason: 'measurement_error', diagnostics: [] })
    expect(JSON.stringify(result)).not.toContain('model text')
  })

  it('never reports a half-finished judgement: a failure in a later builder discards the earlier blocks too', () => {
    jest.spyOn(shoppingAdvisorService, 'buildShoppingAdvisor').mockImplementation(() => { throw new Error('later failure') })
    const result = measure(OUTFIT_DNA, complete(fullOutput(OUTFIT_DNA)))
    for (const block of BLOCK_IDS) expect(result.blocks[block].reason).toBe('measurement_error')
    // A block the schema cannot carry keeps that reason.
    const old = measure(OUTFIT_DNA, complete(fullOutput(OUTFIT_DNA)), 'analysis-output/2')
    expect(old.blocks.observations.reason).toBe('unsupported_schema')
    expect(old.blocks.shopping_advisor.reason).toBe('measurement_error')
  })

  it('refuses a builder that returns a promise, after restoring the console', () => {
    const before = console.warn
    jest.spyOn(shoppingAdvisorService, 'buildShoppingAdvisor').mockImplementation((() => Promise.resolve({ availability: 'available', recommendations: [] })) as never)
    const result = measure(OUTFIT_DNA, complete(fullOutput(OUTFIT_DNA)))
    expect(console.warn).toBe(before)
    expect(result.blocks.shopping_advisor.reason).toBe('measurement_error')
  })

  it('passes every unrelated warning through unchanged, including other JSON log events and several arguments', () => {
    const passed: unknown[][] = []
    jest.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => { passed.push(args) })
    const real = visualEvidenceService.buildVisualEvidence
    jest.spyOn(visualEvidenceService, 'buildVisualEvidence').mockImplementation((input) => {
      console.warn(warningLine('openai_request_failed', { problem_codes: ['schema'] }))
      console.warn('[component] plain text warning')
      console.warn('two', 'arguments')
      console.warn('{ not json')
      return real(input)
    })
    const result = measure(SINGLE, complete(fullOutput(SINGLE)))
    expect(passed).toEqual([[warningLine('openai_request_failed', { problem_codes: ['schema'] })], ['[component] plain text warning'], ['two', 'arguments'], ['{ not json']])
    expect(result.blocks.observations).toEqual({ status: 'available', diagnostics: [] })
  })

  it('turns a problem code outside the validator\'s list into measurement_error, never into a key', () => {
    const real = visualEvidenceService.buildVisualEvidence
    jest.spyOn(visualEvidenceService, 'buildVisualEvidence').mockImplementation((input) => {
      const value = real(input)
      console.warn(warningLine('observations_unavailable', { validation: 'failed', problem_codes: ['looks_like_a_code'] }))
      return { ...value, observations: { availability: 'unavailable', images: [] } }
    })
    const result = measure(SINGLE, complete(fullOutput(SINGLE)))
    expect(result.blocks.observations.reason).toBe('measurement_error')
    expect(JSON.stringify(summarizeBlockValidity([result]))).not.toContain('looks_like_a_code')
  })

  it('keeps consecutive runs and cases apart: diagnostics of one run never reach the next', () => {
    const refused = { ...fullOutput(OUTFIT_DNA), outfit_components: outfitComponents(3, (item) => ({ ...item, garment_type: 'Blazer' })) }
    delete (refused as Record<string, unknown>).observations
    const first = measure(OUTFIT_DNA, complete(refused), ANALYSIS_OUTPUT_SCHEMA_VERSION, 1)
    const second = measure(OUTFIT_DNA, complete(fullOutput(OUTFIT_DNA)), ANALYSIS_OUTPUT_SCHEMA_VERSION, 2)
    const third = measure(SINGLE, complete(fullOutput(SINGLE)))
    expect(first.blocks.observations.diagnostics).toEqual(['absent'])
    for (const run of [second, third]) for (const block of BLOCK_IDS) expect(run.blocks[block].diagnostics).toEqual([])
  })

  it('cannot change a live run\'s record: a failing builder leaves it complete, with its verdict, counted as valid', () => {
    jest.spyOn(visualEvidenceService, 'buildVisualEvidence').mockImplementation(() => { throw new Error('failure') })
    const record = recordFromResult({ benchmarkCase: OUTFIT_DNA, run: 1, options: OPTIONS, latencyMs: 0, usage: null, result: validateRawOpenAIAnalysis(fullOutput(OUTFIT_DNA)) })
    expect(record).toMatchObject({ outcome: 'complete', verdict: expect.any(String), verdict_score: expect.any(Number) })
    expect(record.error_code).toBeUndefined()
    expect(summarize([record], [OUTFIT_DNA]).valid_output_rate).toBe(1)
    expect(summarizeBenchmarkBlockValidity([record]).blocks.observations.unmeasurable_runs.measurement_error).toBe(1)
  })

  it('leaves outcome, verdict, score, usage, cost, valid_output_rate and the acceptance criteria exactly as without the failure', () => {
    const usage = { input_tokens: 6820, output_tokens: 1541, total_tokens: 8361, cached_tokens: 1036, reasoning_tokens: 35 }
    const input = { benchmarkCase: OUTFIT_DNA, run: 1, options: OPTIONS, latencyMs: 25_000, usage, result: validateRawOpenAIAnalysis(fullOutput(OUTFIT_DNA)) }
    const normal = recordFromResult(input)
    jest.spyOn(visualEvidenceService, 'buildVisualEvidence').mockImplementation(() => { throw new Error('failure') })
    const failed = recordFromResult(input)
    const { block_validity: normalBlocks, ...normalRest } = normal
    const { block_validity: failedBlocks, ...failedRest } = failed
    expect(failedRest).toEqual(normalRest)
    expect(failedRest.cost_micro_usd).toBeGreaterThan(0)
    expect(normalBlocks?.blocks.observations.status).toBe('available')
    expect(failedBlocks?.blocks.observations.reason).toBe('measurement_error')
    const before = summarize([normal], [OUTFIT_DNA])
    const after = summarize([failed], [OUTFIT_DNA])
    expect(after).toEqual(before)
    expect(evaluateAcceptance(after, before, 60_000)).toEqual(evaluateAcceptance(before, before, 60_000))
  })

  it('reports an aggregation that cannot be computed as an explicit measurement failure, never as a summary with missing figures', () => {
    const record = recordFromResult({ benchmarkCase: SINGLE, run: 1, options: OPTIONS, latencyMs: 0, usage: null, result: validateRawOpenAIAnalysis(fullOutput(SINGLE)) })
    const { block_validity: _dropped, ...withoutBlocks } = record
    const failure = benchmarkBlockValidityOrFailure([record, withoutBlocks])
    expect(isBlockValidityFailure(failure)).toBe(true)
    expect(failure).toMatchObject({ format: BLOCK_VALIDITY_FORMAT, status: 'measurement_failed' })
    expect(isBlockValidityFailure(benchmarkBlockValidityOrFailure([record]))).toBe(false)
    const content = resultsFileContent({ options: OPTIONS, promptVersion: '5a46417ea17e', promptVersionsByMode: { single: '5a46417ea17e' }, schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION, summary: summarize([record], [SINGLE]), outcome: { records: [record], stoppedEarly: false }, blockValidity: failure })
    expect(content.block_validity).toMatchObject({ status: 'measurement_failed' })
    // The companion report of an evaluation does the same.
    const paths = datasetPaths(ROOT, 'scenarios-v4')
    const companion = evaluateBlockValidityOrFailure(loadRecording(paths.recordingPath), loadCases(paths.casesPath), 'replay', { selection: { caseIds: ['no-such-case'] } })
    expect(companion).toMatchObject({ report_format: BLOCK_VALIDITY_REPORT_FORMAT, status: 'measurement_failed' })
    expect(renderBlockValidityMarkdown(companion)).toContain('MEASUREMENT FAILED')
    expect(serializeBlockValidityReport(companion)).not.toContain('no-such-case')
  })
})

// ---------------------------------------------------------------------------
// Metric integrity on every committed dataset
// ---------------------------------------------------------------------------

describe('metric integrity', () => {
  const ELIGIBLE = new Set(['available', 'partial', 'unavailable'])

  it('reconciles every count, overall and per garment mode, for every block of every committed dataset', () => {
    for (const id of Object.keys(DATASETS) as DatasetId[]) {
      const paths = datasetPaths(ROOT, id)
      const report = evaluateBlockValidity(loadRecording(paths.recordingPath), loadCases(paths.casesPath), 'mock')
      const groups = [{ runs: report.runs, section: report.summary }, ...GARMENT_MODES.map((mode) => ({ runs: report.runs.filter((run) => run.garment_mode === mode), section: report.summary.by_mode[mode] }))]
      for (const { runs, section } of groups) {
        expect(section.runs.attempted).toBe(runs.length)
        expect(section.cases).toBe(new Set(runs.map((run) => run.case_id)).size)
        for (const block of BLOCK_IDS) {
          const figures = section.blocks[block]
          const unmeasurable = Object.values(figures.unmeasurable_runs).reduce((sum, count) => sum + count, 0)
          expect(figures.attempted_runs).toBe(figures.eligible_runs + figures.not_applicable_runs + unmeasurable)
          expect(figures.eligible_runs).toBe(figures.available_runs + (figures.partial_runs ?? 0) + figures.unavailable_runs)
          // Sample sufficiency counts the distinct cases behind THIS block's eligible runs in THIS group.
          const eligibleCases = new Set(runs.filter((run) => ELIGIBLE.has(run.blocks[block].status)).map((run) => run.case_id)).size
          expect(figures.eligible_cases).toBe(eligibleCases)
          if (figures.eligible_runs === 0) {
            expect([figures.available_rate, figures.unavailable_rate, figures.partial_rate ?? null]).toEqual([null, null, null])
            expect(figures.figure_status).toBe('unavailable')
          } else {
            expect(figures.figure_status).toBe(eligibleCases < MIN_CASES_FOR_CONCLUSION ? 'insufficient_sample' : 'measured')
          }
          // A block the recording's schema cannot carry is never eligible, so it can never count as a failure.
          if (!report.schema_support[block]) expect(figures.eligible_runs).toBe(0)
        }
      }
      for (const run of report.runs) {
        // Refused outfit components never come with usable contributions.
        if (run.blocks.outfit_components.status === 'unavailable') expect(run.blocks.outfit_contributions).toEqual({ status: 'unavailable', diagnostics: ['parent.outfit_components_unavailable'] })
        if (run.blocks.outfit_contributions.status === 'available' || run.blocks.outfit_contributions.status === 'partial') expect(run.blocks.outfit_components.status).toBe('available')
      }
    }
  })

  it('applies the Shopping Advisor exactly when production would see a Style DNA profile', () => {
    const manifests = (Object.keys(DATASETS) as DatasetId[]).map((id) => datasetPaths(ROOT, id).casesPath)
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    for (const benchmarkCase of manifests.flatMap((file) => loadCases(file))) {
      // The route reads the profile from a form field: JSON text, size-limited, validated.
      const field = benchmarkCase.style_dna ? JSON.stringify(benchmarkCase.style_dna.profile) : undefined
      const production = Boolean(parseAIStyleProfile(field).profile)
      expect(blockContextOf(benchmarkCase).hasStyleDna).toBe(production)
      const run = measure(benchmarkCase, { outcome: 'unable_to_analyze' })
      expect(run.blocks.shopping_advisor.status === 'not_applicable').toBe(!production)
    }
  })
})

// ---------------------------------------------------------------------------
// Case C of the 2026-11-30 smoke test (local recordings, git-ignored)
// ---------------------------------------------------------------------------

const SMOKE = {
  manifest: path.join(ROOT, 'benchmark', 'data', 'phase4-smoke', 'c-outfit.json'),
  original: path.join(ROOT, 'benchmark', 'results', '2026-11-30T18-41-25-451Z-gpt-6.1-terra-low.recording.json'),
  corrected: path.join(ROOT, 'benchmark', 'results', '2026-11-30T19-07-41-302Z-gpt-6.1-terra-low.recording.json'),
}
const haveSmoke = [SMOKE.manifest, SMOKE.original, SMOKE.corrected].every((file) => existsSync(file))
const describeLocal = haveSmoke ? describe : describe.skip

describeLocal('Case C historical replays (actual recordings of 2026-11-30, git-ignored; skipped when absent; no model call)', () => {
  const cases = () => loadCases(SMOKE.manifest)
  const replay = (file: string) => {
    const recording = loadRecording(file)
    expect(recording.format).toBe(RECORDING_FORMAT)
    expect(recording.provenance).toBe('model')
    const report = evaluateRecording(recording, cases(), { promptVersion: recording.prompt_version, schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION }, 'replay')
    // The verdict the benchmark recorded on 2026-11-30, from the results file written next to the recording.
    const results = file.replace(/\.recording\.json$/, '.json')
    const recorded = existsSync(results) ? (JSON.parse(readFileSync(results, 'utf8')) as { records: Array<{ verdict?: string; verdict_score?: number }> }).records : null
    // The verdict recomputed now by the replay, from the same ratings.
    const replayed = detailsFromRecording(recording, cases())
    return { recording, report, blocks: evaluateBlockValidity(recording, cases(), 'replay'), recorded, replayed }
  }
  const expectUnchangedVerdict = (recorded: Array<{ verdict?: string; verdict_score?: number }> | null, replayed: ReturnType<typeof detailsFromRecording>) => {
    expect(replayed).toHaveLength(1)
    expect(replayed[0]).toMatchObject({ outcome: 'complete', band: 'Recommended', score: 3.8 })
    if (recorded) expect(recorded.map((record) => [record.verdict, record.verdict_score])).toEqual([[replayed[0].band, replayed[0].score]])
  }

  it('original recording, MISMATCHED manifest (supplementary diagnostic, not a matching historical replay): outfit components refused, core and verdict unchanged', () => {
    const { recording, report, blocks, recorded, replayed } = replay(SMOKE.original)
    expectUnchangedVerdict(recorded, replayed)
    expect(recording.dataset_fingerprint).toBe('e4dd3bbfb370')
    // The manifest this recording was made with no longer exists; the corrected one replaced it in place.
    expect(datasetFingerprint(cases())).toBe('9c63f139b81e')
    expect(blocks.dataset.matches_recording).toBe(false)
    // Supplementary diagnostic only: the mismatch is stated in every artefact, and the report can never become a baseline.
    expect(renderMarkdown(report)).toContain('DIFFERS from the dataset the recording was made with')
    expect(renderBlockValidityMarkdown(blocks)).toContain('WARNING: the manifest differs')
    expect(assessBaselineUpdate(null, report).allowed).toBe(false)
    expect(recording.entries.map((entry) => entry.prompt_version)).toEqual(['a16c1bb5794a'])
    expect(report.metrics.structured_output.valid_rate).toBe(1)
    expect(report.cases[0].outcomes).toEqual(['Recommended'])
    const [run] = blocks.runs
    expect(run.core).toBe('complete')
    expect(run.blocks.outfit_components).toEqual({ status: 'unavailable', diagnostics: ['issue_path.*.garment_type'] })
    expect(run.blocks.outfit_contributions).toEqual({ status: 'unavailable', diagnostics: ['parent.outfit_components_unavailable'] })
    expect(run.blocks.observations.status).toBe('available')
    expect(run.blocks.rating_evidence.status).toBe('available')
    expect(run.blocks.shopping_advisor.status).toBe('available')
  })

  it('corrected recording, matching manifest (historical evidence): core valid, outfit components and every contribution survive validation, verdict unchanged', () => {
    const { recording, report, blocks, recorded, replayed } = replay(SMOKE.corrected)
    expectUnchangedVerdict(recorded, replayed)
    expect(blocks.dataset.matches_recording).toBe(true)
    expect(recording.entries.map((entry) => entry.prompt_version)).toEqual(['0e83c8874060'])
    expect(report.metrics.structured_output.valid_rate).toBe(1)
    expect(report.cases[0].outcomes).toEqual(['Recommended'])
    for (const block of BLOCK_IDS) expect(blocks.runs[0].blocks[block]).toEqual({ status: 'available', diagnostics: [] })
  })
})
