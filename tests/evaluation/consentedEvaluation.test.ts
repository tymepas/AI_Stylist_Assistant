/**
 * Consented evaluation (engineering backlog H1-A3): the private authorization
 * ledger and its fail-closed checks at every boundary.
 *
 * Everything here is synthetic: invented case ids, dummy image bytes, a ledger
 * and "permission records" written to a temporary folder for the test. No real
 * person, consent or permission record exists. Providers are mocked; any network
 * access fails the test.
 */

import { afterAll, afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'

jest.mock('server-only', () => ({}), { virtual: true })

import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describeComposition, manifestSchema, runCases, summarize, withholdRecords, type AnalyzeFn, type BenchmarkCase, type PreparedCase, type RunOptions } from '@/benchmark/harness'
import {
  ACTION_SCOPES,
  AuthorizationError,
  artifactWriter,
  assertActionsAuthorized,
  CONSENTED_SOURCE,
  EVALUATION_PURPOSE,
  LEDGER_FORMAT,
  gateConsentedAnalyze,
  isAuthorizationError,
  isContained,
  isPrivatePath,
  ledgerProblems,
  permissionsDirOf,
  verifyManifest,
  withdrawalImpact,
  type AuthorizationAction,
} from '@/evaluation/authorization'
import { evaluateFiles, loadCases, loadRecording, recordingAccessProblems } from '@/evaluation/load'
import { OUTPUT_NOT_RETAINED, RECORDABLE_SOURCES, createRecorder, recordingSchema, stableStringify, withholdRecording } from '@/evaluation/recording'
import { describeReadiness } from '@/evaluation/readiness'
import { parseReferenceSet, REAL_IMAGE_SOURCES } from '@/evaluation/reference'
import { ANALYSIS_OUTPUT_SCHEMA_VERSION } from '@/lib/services/openai/openAIAnalysisSchema'
import { allRated, makePng } from '../helpers/fixtures'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const stubs = require('../../scripts/evaluation/review-stubs.cjs') as { consentProblems: (manifest: unknown, options: Record<string, unknown>, root?: string) => string[] }
// eslint-disable-next-line @typescript-eslint/no-require-imports
const secondReview = require('../../scripts/evaluation/second-review.cjs') as {
  consentProblems: (command: string, input: Record<string, unknown>, root?: string) => string[]
  mergeConsentProblems: (input: Record<string, unknown>, root?: string) => string[]
  buildSheet: (manifest: { cases: unknown[] }, set: unknown, caseIds: string[] | null) => { sheet: Record<string, any> }
  main: (argv: string[], root?: string) => number
}

const ROOT = path.join(__dirname, '..', '..')
const TODAY = '2026-12-06'
const OPTIONS: RunOptions = { model: 'gpt-6.1-terra', reasoningEffort: 'low', maxOutputTokens: 4_000, runsPerCase: 1, maxUsd: 5 }
const CURRENT = { promptVersion: 'aaaaaaaaaaaa', schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION }
const PRIVATE_TEXT = 'SYNTHETIC-PRIVATE-MODEL-TEXT'

let dir: string
let imageDir: string
let ledgerPath: string
let fetchSpy: jest.SpiedFunction<typeof fetch>

const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')
const tmpRoot = mkdtempSync(path.join(os.tmpdir(), 'verdict-consented-'))
afterAll(() => rmSync(tmpRoot, { recursive: true, force: true }))

/** Three synthetic consented cases: a comparison pair sharing one photo (s01, v01) and a mixed-source outfit (o01). */
function manifestJson(overrides: { dataset?: string; sources?: Record<string, string> } = {}) {
  const source = (id: string) => overrides.sources?.[id] ?? CONSENTED_SOURCE
  return {
    version: 1,
    dataset: overrides.dataset ?? 'synthetic-consented',
    cases: [
      { id: 'c-s01', category: 'clear', description: 'Synthetic.', source: source('c-s01'), photo: 'p1/photo.jpg', garment: 'p1/front.jpg', occasion: 'Office Work', expected: {} },
      { id: 'c-v01', category: 'clear', description: 'Synthetic.', source: source('c-v01'), photo: 'p1/photo.jpg', garment: 'p1/front.jpg', extra_garments: ['p1/back.jpg'], garment_mode: 'same_garment_views', occasion: 'Office Work', expected: {} },
      { id: 'c-o01', category: 'clear', description: 'Synthetic.', source: source('c-o01'), photo: 'o1/photo.jpg', garment: 'o1/item-1.jpg', extra_garments: ['o1/item-2.jpg'], garment_mode: 'outfit_items', occasion: 'Office Work', expected: {} },
    ],
  }
}

function image(relative: string, basis: string, person: boolean) {
  return { path: relative, sha256: sha(path.join(imageDir, relative)), basis, identifiable_person: person, copyright_record: `copyright-${relative.replace(/[/.]/g, '-')}.txt`, ...(person ? { subject_consent_record: 'consent-synthetic-participant.txt' } : {}) }
}

const ALL_SCOPES = ['local_storage', 'human_review', 'external_ai_processing', 'output_retention', 'replay_evaluation', 'aggregate_sharing']

function authorization(id: string, caseId: string, images: unknown[], extra: Record<string, unknown> = {}) {
  return {
    id,
    case_id: caseId,
    scopes: ALL_SCOPES,
    authorized_on: '2026-12-01',
    review_by: '2027-06-01',
    revoked: false,
    external_processing: { provider: 'openai', purpose: EVALUATION_PURPOSE },
    keeper_verification: { verified_by: 'dk', verified_on: '2026-12-01' },
    images,
    ...extra,
  }
}

function ledgerJson(): Record<string, any> {
  return {
    format: LEDGER_FORMAT,
    dataset: 'synthetic-consented',
    retention_expires_on: '2027-12-01',
    provider_review: { provider: 'openai', reviewed_on: '2026-12-01', record: 'provider-review.txt', approved_by: 'po', approved_on: '2026-12-02' },
    authorizations: [
      authorization('AUTH-S01', 'c-s01', [image('p1/photo.jpg', 'participant_consent', true), image('p1/front.jpg', 'original_photograph', false)]),
      authorization('AUTH-V01', 'c-v01', [image('p1/photo.jpg', 'participant_consent', true), image('p1/front.jpg', 'original_photograph', false), image('p1/back.jpg', 'original_photograph', false)]),
      // Mixed sources: a consented photo with a CC0 garment and one used under written permission.
      authorization('AUTH-O01', 'c-o01', [image('o1/photo.jpg', 'participant_consent', true), image('o1/item-1.jpg', 'institutional_cc0', false), image('o1/item-2.jpg', 'written_permission', false)]),
    ],
  }
}

function writeJson(file: string, value: unknown) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value, null, 2))
}

function writeLedger(mutate: (ledger: Record<string, any>) => void = () => undefined) {
  const ledger = ledgerJson()
  mutate(ledger)
  writeJson(ledgerPath, ledger)
}

function casesOf(json = manifestJson()): BenchmarkCase[] {
  return manifestSchema.parse(json).cases
}

function verify(action: AuthorizationAction, extra: Record<string, unknown> = {}) {
  return verifyManifest({ cases: casesOf(), manifestDataset: 'synthetic-consented', ledgerPath, action, imageDir, permissionsDir: permissionsDirOf(ledgerPath), provider: 'openai', requireImages: true, today: TODAY, ...extra })
}

const codes = (result: { problems: Array<{ case_id: string | null; code: string }> }) => result.problems.map((problem) => `${problem.case_id ?? 'dataset'}:${problem.code}`)

beforeEach(() => {
  // A throwaway fake repository root: the private files sit under its benchmark/data, as they would in the real one.
  dir = mkdtempSync(path.join(tmpRoot, 'case-'))
  imageDir = path.join(dir, 'benchmark', 'data', 'synthetic', 'images')
  for (const file of ['p1/photo.jpg', 'p1/front.jpg', 'p1/back.jpg', 'o1/photo.jpg', 'o1/item-1.jpg', 'o1/item-2.jpg']) {
    mkdirSync(path.dirname(path.join(imageDir, file)), { recursive: true })
    writeFileSync(path.join(imageDir, file), `synthetic bytes of ${file}`)
  }
  ledgerPath = path.join(dir, 'benchmark', 'data', 'synthetic', 'private', 'AUTHORIZATIONS.json')
  writeLedger()
  const records = permissionsDirOf(ledgerPath)
  mkdirSync(records, { recursive: true })
  for (const entry of ledgerJson().authorizations) for (const img of entry.images) {
    writeFileSync(path.join(records, img.copyright_record), 'synthetic record')
    if (img.subject_consent_record) writeFileSync(path.join(records, img.subject_consent_record), 'synthetic record')
  }
  writeFileSync(path.join(records, 'provider-review.txt'), 'synthetic record')
  fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() => {
    throw new Error('Network access is not allowed in this test.')
  })
})

afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled()
  jest.restoreAllMocks()
})

describe('the ledger and the source class', () => {
  it('authorizes every action its scopes cover for every consented case, including the mixed-source outfit', () => {
    for (const action of Object.keys(ACTION_SCOPES) as AuthorizationAction[]) {
      const result = verify(action)
      expect({ action, problems: codes(result) }).toEqual({ action, problems: [] })
      expect([...result.authorized].sort()).toEqual(['c-o01', 'c-s01', 'c-v01'])
    }
  })

  it('refuses a manifest with consented cases and no dataset name', () => {
    const json = manifestJson()
    delete (json as Record<string, unknown>).dataset
    expect(() => manifestSchema.parse(json)).toThrow(/must name its dataset/)
  })

  it('validates the ledger strictly: unknown scopes, missing keeper verification, no names or extra fields', () => {
    const bad = ledgerJson()
    bad.authorizations[0].scopes = ['local_storage', 'everything']
    delete bad.authorizations[1].keeper_verification
    bad.authorizations[2].participant_name = 'Someone'
    bad.authorizations[2].images[0].subject_consent_record = undefined
    const problems = ledgerProblems(JSON.parse(JSON.stringify(bad)))
    expect(problems).toEqual(expect.arrayContaining([
      expect.stringContaining('authorizations[0]: scopes'),
      expect.stringContaining('authorizations[1]: keeper_verification'),
      expect.stringContaining('unexpected field "participant_name"'),
      expect.stringContaining('an identifiable person needs subject_consent_record'),
    ]))
    expect(ledgerProblems(ledgerJson())).toEqual([])
  })

  it.each<[string, (ledger: Record<string, any>) => void, string]>([
    ['missing authorization for a case', (ledger) => { ledger.authorizations = ledger.authorizations.filter((entry: any) => entry.case_id !== 'c-o01') }, 'c-o01:authorization_missing'],
    ['an authorization for another case', (ledger) => { ledger.authorizations[2].case_id = 'c-other' }, 'c-o01:authorization_missing'],
    ['expired review date', (ledger) => { ledger.authorizations[0].review_by = '2026-12-05' }, 'c-s01:expired'],
    ['not yet valid', (ledger) => { ledger.authorizations[0].authorized_on = '2026-12-07'; ledger.authorizations[0].review_by = '2027-01-01' }, 'c-s01:not_yet_valid'],
    ['revoked', (ledger) => { ledger.authorizations[1].revoked = true; ledger.authorizations[1].revoked_on = '2026-12-05' }, 'c-v01:revoked'],
    ['a scope the action needs is missing', (ledger) => { ledger.authorizations[0].scopes = ['local_storage', 'human_review', 'output_retention', 'replay_evaluation', 'aggregate_sharing'] }, 'c-s01:scope_missing'],
    ['an image of the case is not authorized (mixed source)', (ledger) => { ledger.authorizations[2].images.pop() }, 'c-o01:image_not_authorized'],
    ['no provider-specific external processing', (ledger) => { delete ledger.authorizations[0].external_processing; ledger.authorizations[0].scopes = ALL_SCOPES.filter((scope) => scope !== 'external_ai_processing') }, 'c-s01:scope_missing'],
    ['no provider review', (ledger) => { delete ledger.provider_review }, 'c-s01:provider_review_missing'],
  ])('refuses external processing with %s', (_label, mutate, expected) => {
    writeLedger(mutate)
    expect(codes(verify('external_request'))).toContain(expected)
  })

  it('refuses everything when the ledger is missing, malformed, for another dataset, or past its retention date', () => {
    rmSync(ledgerPath)
    expect(codes(verify('load'))).toEqual(['dataset:ledger_missing'])
    writeFileSync(ledgerPath, '{ not json')
    expect(codes(verify('load'))).toEqual(['dataset:ledger_invalid'])
    writeLedger((ledger) => { ledger.dataset = 'another-dataset' })
    expect(codes(verify('load'))).toContain('dataset:dataset_mismatch')
    writeLedger((ledger) => { ledger.retention_expires_on = '2026-12-05' })
    expect(codes(verify('replay'))).toEqual(['c-s01:retention_expired', 'c-v01:retention_expired', 'c-o01:retention_expired'])
  })

  it('processing does not imply retention, and local evaluation does not imply sharing', () => {
    writeLedger((ledger) => { ledger.authorizations[0].scopes = ['local_storage', 'external_ai_processing'] })
    expect(codes(verify('external_request'))).toEqual([])
    expect(codes(verify('record_output'))).toContain('c-s01:scope_missing')
    writeLedger((ledger) => { ledger.authorizations[0].scopes = ALL_SCOPES.filter((scope) => scope !== 'aggregate_sharing') })
    expect(codes(verify('replay'))).toEqual([])
    expect(codes(verify('aggregate_export'))).toContain('c-s01:scope_missing')
  })

  it('refuses an image that is not the authorized file, a missing file and a missing permission record', () => {
    writeFileSync(path.join(imageDir, 'p1/back.jpg'), 'a different file')
    expect(codes(verify('external_request'))).toContain('c-v01:image_hash_mismatch')
    rmSync(path.join(imageDir, 'p1/back.jpg'))
    expect(codes(verify('external_request'))).toContain('c-v01:image_missing')
    writeFileSync(path.join(imageDir, 'p1/back.jpg'), 'synthetic bytes of p1/back.jpg')
    rmSync(path.join(permissionsDirOf(ledgerPath), 'consent-synthetic-participant.txt'))
    expect(codes(verify('external_request'))).toEqual(['c-s01:permission_record_missing', 'c-v01:permission_record_missing', 'c-o01:permission_record_missing'])
  })

  it('refuses attempted relabelling: a ledger naming an ordinary case, or authorizing a file used by one', () => {
    const relabelled = manifestJson({ sources: { 'c-s01': 'approved_volunteer' } })
    const result = verifyManifest({ cases: casesOf(relabelled), manifestDataset: 'synthetic-consented', ledgerPath, action: 'load', imageDir, today: TODAY })
    expect(codes(result)).toContain('c-s01:source_relabelled')
    // Without the image files, the ledger entry alone is enough to refuse it.
    expect(codes(verifyManifest({ cases: casesOf(relabelled), manifestDataset: 'synthetic-consented', ledgerPath, action: 'load', today: TODAY }))).toContain('c-s01:source_relabelled')
    const publicCopy = manifestJson({ sources: { 'c-o01': 'public_license' } })
    expect(codes(verifyManifest({ cases: casesOf(publicCopy), manifestDataset: 'synthetic-consented', ledgerPath, action: 'load', imageDir, today: TODAY }))).toContain('c-o01:source_relabelled')
  })

  it('keeps the original classes as they were: the new class is added, nothing else is recordable', () => {
    expect(RECORDABLE_SOURCES).toEqual(['synthetic', 'public_license'])
    expect(REAL_IMAGE_SOURCES).toEqual(['owned', 'public_license', 'approved_volunteer', 'consented_evaluation'])
    expect(Object.keys(describeComposition(casesOf(manifestJson({ sources: { 'c-s01': 'synthetic', 'c-v01': 'synthetic', 'c-o01': 'synthetic' } }))).cases_by_source)).toEqual(['synthetic', 'owned', 'public_license', 'approved_volunteer'])
    expect(describeComposition(casesOf()).cases_by_source).toEqual({ synthetic: 0, owned: 0, public_license: 0, approved_volunteer: 0, consented_evaluation: 3 })
  })
})

describe('the external request boundary (mocked provider, no network)', () => {
  const prepared = (cases: BenchmarkCase[]): PreparedCase[] => cases.map((benchmarkCase) => ({ benchmarkCase, photo: makePng(), garment: makePng(), extraGarments: benchmarkCase.extra_garments ? [makePng()] : [] }))

  it('sends an authorized case and never sends a refused one', async () => {
    writeLedger((ledger) => { ledger.authorizations[1].revoked = true; ledger.authorizations[1].revoked_on = '2026-12-05' })
    const cases = casesOf()
    const sent: string[] = []
    const provider: AnalyzeFn = async (call) => { sent.push(call.caseId); return { status: 'complete', dimensions: allRated('Good') } }
    const gated = gateConsentedAnalyze(provider, { cases, manifestDataset: 'synthetic-consented', ledgerPath, imageDir, provider: 'openai', today: () => TODAY })
    const outcome = await runCases(prepared(cases), OPTIONS, gated)
    // c-s01 shares the revoked case's personal photo, so the withdrawal stops it too.
    expect(sent.sort()).toEqual(['c-o01'])
    for (const id of ['c-v01', 'c-s01']) expect(outcome.records.find((record) => record.case_id === id)).toMatchObject({ outcome: 'error', error_code: 'authorization_refused' })
  })

  it('makes zero provider calls when the ledger is missing or a file changed', async () => {
    const cases = casesOf()
    const provider = jest.fn<AnalyzeFn>(async () => ({ status: 'complete', dimensions: allRated('Good') }))
    await runCases(prepared(cases), OPTIONS, gateConsentedAnalyze(provider, { cases, manifestDataset: 'synthetic-consented', ledgerPath: undefined, imageDir, provider: 'openai', today: () => TODAY }))
    writeFileSync(path.join(imageDir, 'p1/photo.jpg'), 'swapped')
    writeFileSync(path.join(imageDir, 'o1/photo.jpg'), 'swapped')
    await runCases(prepared(cases), OPTIONS, gateConsentedAnalyze(provider, { cases, manifestDataset: 'synthetic-consented', ledgerPath, imageDir, provider: 'openai', today: () => TODAY }))
    expect(provider).not.toHaveBeenCalled()
  })

  it('lets every other source through unchanged', async () => {
    const cases = casesOf(manifestJson({ sources: { 'c-s01': 'synthetic', 'c-v01': 'public_license', 'c-o01': 'owned' } }))
    const provider = jest.fn<AnalyzeFn>(async () => ({ status: 'complete', dimensions: allRated('Good') }))
    await runCases(prepared(cases), OPTIONS, gateConsentedAnalyze(provider, { cases, ledgerPath: undefined, imageDir, provider: 'openai' }))
    expect(provider).toHaveBeenCalledTimes(3)
  })

  it('the live benchmark checks the whole batch before preparing anything, gates each request and checks retention at recording time', () => {
    const source = readFileSync(path.join(ROOT, 'benchmark', 'run.bench.ts'), 'utf8')
    const preflight = source.indexOf("['external_request', 'record_output'])")
    const prepare = source.indexOf('await prepare(manifest.cases, dataDir)')
    expect(preflight).toBeGreaterThan(0)
    expect(preflight).toBeLessThan(prepare)
    expect(source).toContain('recorder.wrap(gateConsentedAnalyze(')
    expect(source).toContain("action: 'record_output' }).ok")
    expect(source).toContain("alsoRequire: ['record_output']")
  })
})

describe('recording', () => {
  const run = async (authorizeRecording?: (caseId: string) => boolean, sources?: Record<string, string>) => {
    const cases = casesOf(manifestJson({ sources }))
    const recorder = createRecorder({ options: OPTIONS, promptVersion: 'bbbbbbbbbbbb', schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION, cases, dataset: 'synthetic-consented', ...(authorizeRecording ? { authorizeRecording } : {}) })
    const analyze: AnalyzeFn = async (call) => ({ status: 'complete', dimensions: { ...allRated('Good'), color: { rating: 'Good', reason: `${PRIVATE_TEXT}-${call.caseId}`, confidence: 'High' } } })
    await runCases(cases.map((benchmarkCase) => ({ benchmarkCase, photo: makePng(), garment: makePng(), extraGarments: benchmarkCase.extra_garments ? [makePng()] : [] })), OPTIONS, recorder.wrap(analyze))
    return recorder
  }

  it('keeps a consented output only when retention is authorized at the moment it arrives', async () => {
    let revokedNow = false
    const recorder = await run((caseId) => !(revokedNow = caseId === 'c-v01'))
    const recording = recorder.recording()
    expect(recording.entries.map((entry) => `${entry.case_id}:${entry.outcome}`)).toEqual(['c-o01:returned', 'c-s01:returned', 'c-v01:withheld'])
    expect(recorder.refusedAtRecording()).toBe(1)
    expect(revokedNow).toBe(false)
    expect(recording.private_dataset).toEqual({ dataset: 'synthetic-consented' })
  })

  it('keeps no consented output without a record-time check', async () => {
    const recorder = await run()
    expect(recorder.recording().entries.every((entry) => entry.outcome === 'withheld')).toBe(true)
  })

  it('never makes owned or approved_volunteer outputs recordable, whatever the check says', async () => {
    const recorder = await run(() => true, { 'c-s01': 'owned', 'c-v01': 'approved_volunteer' })
    expect(recorder.recording().entries.map((entry) => `${entry.case_id}:${entry.outcome}`)).toEqual(['c-o01:returned', 'c-s01:withheld', 'c-v01:withheld'])
  })

  it('stores no authorization id, record name, image path, hash or participant reference', async () => {
    const text = stableStringify((await run(() => true)).recording())
    for (const secret of ['AUTH-', 'consent-synthetic', 'copyright-', 'provider-review', 'photo.jpg', 'item-1', sha(path.join(imageDir, 'p1/photo.jpg'))]) expect(text).not.toContain(secret)
  })

  it('reads every earlier recording unchanged: the marker is optional', () => {
    const datasets = path.join(ROOT, 'evaluation', 'datasets')
    const files = readdirSync(datasets).map((name) => path.join(datasets, name, 'recording.json')).filter((file) => { try { readFileSync(file); return true } catch { return false } })
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) expect(loadRecording(file).private_dataset).toBeUndefined()
  })
})

describe('replay and evaluation', () => {
  async function writeRun() {
    const casesPath = path.join(dir, 'private', 'cases.json')
    writeJson(casesPath, manifestJson())
    const cases = casesOf()
    const recorder = createRecorder({ options: OPTIONS, promptVersion: 'bbbbbbbbbbbb', schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION, cases, dataset: 'synthetic-consented', authorizeRecording: () => true })
    const analyze: AnalyzeFn = async () => ({ status: 'complete', dimensions: { ...allRated('Good'), color: { rating: 'Good', reason: PRIVATE_TEXT, confidence: 'High' } } })
    await runCases(cases.map((benchmarkCase) => ({ benchmarkCase, photo: makePng(), garment: makePng(), extraGarments: benchmarkCase.extra_garments ? [makePng()] : [] })), OPTIONS, recorder.wrap(analyze))
    const recordingPath = path.join(dir, 'private', 'recording.json')
    writeFileSync(recordingPath, stableStringify(recorder.recording()))
    return { casesPath, recordingPath }
  }
  const evaluate = (casesPath: string, recordingPath: string, authorization?: { ledgerPath: string; today: string }) =>
    evaluateFiles({ casesPath, recordingPath, current: CURRENT, mode: 'replay', ...(authorization ? { authorization } : {}) })

  it('replays an authorized private recording, with no model text, id or record name in the report', async () => {
    const { casesPath, recordingPath } = await writeRun()
    const text = JSON.stringify(evaluate(casesPath, recordingPath, { ledgerPath, today: TODAY }))
    for (const secret of [PRIVATE_TEXT, 'AUTH-', 'consent-synthetic', 'copyright-']) expect(text).not.toContain(secret)
  })

  it('refuses to replay without the ledger, after revocation, or after retention ended, without contacting any provider', async () => {
    const { casesPath, recordingPath } = await writeRun()
    expect(() => evaluate(casesPath, recordingPath)).toThrow(AuthorizationError)
    writeLedger((ledger) => { ledger.authorizations[0].revoked = true; ledger.authorizations[0].revoked_on = '2026-12-05' })
    expect(() => evaluate(casesPath, recordingPath, { ledgerPath, today: TODAY })).toThrow(/c-s01: revoked/)
    writeLedger((ledger) => { ledger.retention_expires_on = '2026-12-01' })
    expect(() => evaluate(casesPath, recordingPath, { ledgerPath, today: TODAY })).toThrow(/retention_expired/)
  })

  it('refuses a private recording copied next to an ordinary manifest, and a consented manifest with an unmarked recording', async () => {
    const { recordingPath } = await writeRun()
    const ordinaryPath = path.join(dir, 'ordinary.json')
    writeJson(ordinaryPath, { version: 1, cases: manifestJson({ sources: { 'c-s01': 'public_license', 'c-v01': 'public_license', 'c-o01': 'public_license' } }).cases })
    expect(() => evaluate(ordinaryPath, recordingPath)).toThrow(AuthorizationError)
    const manifest = manifestSchema.parse(manifestJson())
    const unmarked = { ...loadRecording(recordingPath), private_dataset: undefined }
    expect(recordingAccessProblems(recordingSchema.parse(JSON.parse(JSON.stringify(unmarked))), manifest)).toEqual(['recording_not_private'])
  })

  it('loads a consented manifest only with an authorization, and an ordinary manifest exactly as before', async () => {
    const { casesPath } = await writeRun()
    expect(() => loadCases(casesPath)).toThrow(AuthorizationError)
    expect(loadCases(casesPath, { action: 'human_review', authorization: { ledgerPath, today: TODAY } })).toHaveLength(3)
    expect(loadCases(path.join(ROOT, 'evaluation', 'datasets', 'scenarios-v1', 'cases.json')).length).toBeGreaterThan(10)
  })

  it('counts a consented case as scorable only when its output may be kept and replayed', () => {
    const cases = casesOf()
    // A synthetic, complete image review of c-s01 (no real image or reviewer exists).
    const ratings = Object.fromEntries(['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'].map((key) => [key, { rating: 'Good' }]))
    const reference = {
      case_id: 'c-s01',
      images: [{ id: 'photo', role: 'photo', path: 'p1/photo.jpg', sha256: 'a'.repeat(64) }, { id: 'garment-1', role: 'garment', path: 'p1/front.jpg', sha256: 'b'.repeat(64) }],
      garment_description: 'Synthetic test reference.',
      occasion: 'Office Work',
      basis: 'image_review',
      status: 'complete',
      reviewer: { id: 'synthetic-reviewer' },
      reviewed_on: '2026-12-01',
      provenance: { image_source: 'consented_evaluation', rights: 'Synthetic test: no image exists.' },
      dimension_ratings: ratings,
    }
    const set = parseReferenceSet({ format: 'verdict-reference-set/1', dataset: 'synthetic-consented', dataset_version: '0.1.0', references: [reference] }, cases)
    // Reviewed, but not scorable until the ledger authorizes keeping and replaying its output.
    expect(describeReadiness(set, cases).image_reviewed_scorable).toBe(0)
    expect(describeReadiness(set, cases, { authorizedForScoring: new Set(['c-v01']) }).image_reviewed_scorable).toBe(0)
    expect(describeReadiness(set, cases, { authorizedForScoring: new Set(['c-s01']) }).image_reviewed_scorable).toBe(1)
    // A reference cannot claim a different source from its case.
    expect(() => parseReferenceSet({ format: 'verdict-reference-set/1', dataset: 'synthetic-consented', dataset_version: '0.1.0', references: [{ ...reference, provenance: { image_source: 'public_license', rights: 'Synthetic.' } }] }, cases)).toThrow(/differs from the manifest source/)
  })
})

describe('private artifacts and safe diagnostics', () => {
  it('allows private artifacts only inside the git-ignored benchmark/data and benchmark/results', () => {
    expect(isPrivatePath(ROOT, 'benchmark/data/golden-private/cases.json')).toBe(true)
    expect(isPrivatePath(ROOT, path.join(ROOT, 'benchmark', 'results', 'private-evaluation', 'r.json'))).toBe(true)
    for (const tracked of ['evaluation/reports/r.json', 'evaluation/datasets/golden-v1/references.json', 'benchmark/data', 'benchmark/datax/x.json', '../outside.json', 'README.md']) {
      expect({ tracked, private: isPrivatePath(ROOT, tracked) }).toEqual({ tracked, private: false })
    }
  })

  it('the review scripts refuse consented work without a ledger or with a tracked destination', () => {
    const manifest = manifestJson()
    const privateReferences = path.join(dir, 'benchmark', 'data', 'synthetic', 'references.json')
    expect(stubs.consentProblems(manifest, { references: privateReferences }, dir)).toContain('dataset: ledger_missing')
    expect(stubs.consentProblems(manifest, { references: path.join(dir, 'evaluation', 'references.json'), ledger: ledgerPath }, dir)).toContain('dataset: private_destination_required:references')
    expect(stubs.consentProblems(manifest, { references: privateReferences, ledger: ledgerPath }, dir)).toEqual([])
    // The ledger itself must be private too.
    const publicLedger = path.join(dir, 'AUTHORIZATIONS.json')
    writeFileSync(publicLedger, readFileSync(ledgerPath))
    expect(stubs.consentProblems(manifest, { references: privateReferences, ledger: publicLedger }, dir)).toContain('dataset: private_destination_required:ledger')
    expect(secondReview.consentProblems('sheet', { manifest, ledger: ledgerPath, out: path.join(dir, 'second-review.json') }, dir)).toContain('dataset: private_destination_required:sheet')
    expect(secondReview.consentProblems('sheet', { manifest, ledger: ledgerPath, out: path.join(dir, 'benchmark', 'data', 'synthetic', 'sheet.json') }, dir)).toEqual([])
    expect(secondReview.consentProblems('merge', { set: { references: [{ provenance: { image_source: 'consented_evaluation' } }] }, references: 'evaluation/x.json' })).toContain('dataset: private_destination_required:references')
    expect(stubs.consentProblems({ cases: manifestJson({ sources: { 'c-s01': 'synthetic', 'c-v01': 'synthetic', 'c-o01': 'synthetic' } }).cases }, { references: 'anywhere.json' })).toEqual([])
  })

  it('reports refusals as fixed codes and case ids only', () => {
    writeLedger((ledger) => { ledger.authorizations[0].revoked = true; ledger.authorizations[0].revoked_on = '2026-12-05' })
    let message = ''
    try {
      loadCases(path.join(dir, 'm.json'))
    } catch {
      // the manifest does not exist yet: write it and try with the ledger
    }
    writeJson(path.join(dir, 'm.json'), manifestJson())
    try {
      loadCases(path.join(dir, 'm.json'), { action: 'replay', authorization: { ledgerPath, today: TODAY } })
    } catch (error) {
      expect(isAuthorizationError(error)).toBe(true)
      message = (error as Error).message
    }
    expect(message).toContain('c-s01: revoked')
    for (const secret of ['consent-synthetic', 'copyright-', sha(path.join(imageDir, 'p1/photo.jpg')), 'AUTH-S01', PRIVATE_TEXT]) expect(message).not.toContain(secret)
  })

  it('writes consented reports to a private folder, never to evaluation/reports', () => {
    const source = readFileSync(path.join(ROOT, 'evaluation', 'run.eval.ts'), 'utf8')
    expect(source).toContain("const PRIVATE_REPORTS_DIR = path.join('benchmark', 'results', 'private-evaluation')")
    expect(source).toContain('privateDataset ? reportArtifacts(name, PRIVATE_REPORTS_DIR)')
    expect(isPrivatePath(ROOT, path.join('benchmark', 'results', 'private-evaluation', 'report.json'))).toBe(true)
  })
})

describe('freshness: every boundary reads the ledger and the date as they are at that moment', () => {
  const prepared = (cases: BenchmarkCase[]): PreparedCase[] => cases.map((benchmarkCase) => ({ benchmarkCase, photo: makePng(), garment: makePng(), extraGarments: benchmarkCase.extra_garments ? [makePng()] : [] }))
  const okProvider = () => jest.fn<AnalyzeFn>(async () => ({ status: 'complete', dimensions: allRated('Good') }))

  it('a batch that passed preflight is refused per request once an authorization is revoked', async () => {
    const cases = casesOf()
    expect(codes(verify('external_request'))).toEqual([])
    writeLedger((ledger) => { ledger.authorizations[0].revoked = true; ledger.authorizations[0].revoked_on = TODAY })
    const provider = okProvider()
    const outcome = await runCases(prepared(cases), OPTIONS, gateConsentedAnalyze(provider, { cases, manifestDataset: 'synthetic-consented', ledgerPath, imageDir, provider: 'openai', today: () => TODAY }))
    // c-v01 shares c-s01's photo: it stops too.
    expect(provider.mock.calls.map(([call]) => call.caseId).sort()).toEqual(['c-o01'])
    expect(outcome.records.find((record) => record.case_id === 'c-s01')).toMatchObject({ outcome: 'error', error_code: 'authorization_refused' })
  })

  it('a batch that passed preflight is refused once the date passes review_by or the retention date during the run', async () => {
    const cases = casesOf()
    writeLedger((ledger) => { ledger.authorizations[2].review_by = TODAY })
    expect(codes(verify('external_request'))).toEqual([])
    const provider = okProvider()
    // The gate asks for the date at each request; the run crosses midnight before the requests are made.
    await runCases(prepared(cases), OPTIONS, gateConsentedAnalyze(provider, { cases, manifestDataset: 'synthetic-consented', ledgerPath, imageDir, provider: 'openai', today: () => '2026-12-07' }))
    expect(provider.mock.calls.map(([call]) => call.caseId).sort()).toEqual(['c-s01', 'c-v01'])
    writeLedger((ledger) => { ledger.retention_expires_on = TODAY })
    provider.mockClear()
    await runCases(prepared(cases), OPTIONS, gateConsentedAnalyze(provider, { cases, manifestDataset: 'synthetic-consented', ledgerPath, imageDir, provider: 'openai', today: () => '2026-12-07' }))
    expect(provider).not.toHaveBeenCalled()
  })

  it('a ledger that becomes malformed after preflight stops every request, with no fallback', async () => {
    const cases = casesOf()
    expect(codes(verify('external_request'))).toEqual([])
    writeFileSync(ledgerPath, '{ "format": "verdict-authorization-ledger/1", ')
    const provider = okProvider()
    await runCases(prepared(cases), OPTIONS, gateConsentedAnalyze(provider, { cases, manifestDataset: 'synthetic-consented', ledgerPath, imageDir, provider: 'openai', today: () => TODAY }))
    expect(provider).not.toHaveBeenCalled()
  })

  it('withholds an output when the authorization is revoked after the model answered but before it is recorded', async () => {
    const cases = casesOf()
    // The record-time check the live benchmark uses: the ledger is read again when each output arrives.
    const authorizeRecording = (caseId: string) => verifyManifest({ cases: cases.filter((benchmarkCase) => benchmarkCase.id === caseId), manifestDataset: 'synthetic-consented', ledgerPath, action: 'record_output', imageDir, permissionsDir: permissionsDirOf(ledgerPath), provider: 'openai', requireImages: true, today: TODAY }).ok
    const recorder = createRecorder({ options: OPTIONS, promptVersion: 'bbbbbbbbbbbb', schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION, cases, dataset: 'synthetic-consented', authorizeRecording })
    const gated = gateConsentedAnalyze(async (call) => {
      // The participant withdraws while c-v01's request is in flight: the response exists, the authorization does not.
      if (call.caseId === 'c-v01') writeLedger((ledger) => { ledger.authorizations[1].revoked = true; ledger.authorizations[1].revoked_on = TODAY })
      return { status: 'complete', dimensions: { ...allRated('Good'), color: { rating: 'Good', reason: `${PRIVATE_TEXT}-${call.caseId}`, confidence: 'High' } } }
    }, { cases, manifestDataset: 'synthetic-consented', ledgerPath, imageDir, provider: 'openai', today: () => TODAY })
    const order = ['c-s01', 'c-v01', 'c-o01']
    await runCases(prepared(order.map((id) => cases.find((benchmarkCase) => benchmarkCase.id === id)!)), { ...OPTIONS }, recorder.wrap(gated))
    const recording = recorder.recording()
    const outcomes = Object.fromEntries(recording.entries.map((entry) => [entry.case_id, entry.outcome]))
    expect(outcomes['c-v01']).toBe('withheld')
    expect(outcomes['c-s01']).toBe('returned')
    expect(recorder.refusedAtRecording()).toBeGreaterThanOrEqual(1)
    expect(stableStringify(recording)).not.toContain(`${PRIVATE_TEXT}-c-v01`)
  })
})

describe('image integrity: the bytes sent are the bytes authorized', () => {
  const prepared = (cases: BenchmarkCase[]): PreparedCase[] => cases.map((benchmarkCase) => ({ benchmarkCase, photo: makePng(), garment: makePng(), extraGarments: benchmarkCase.extra_garments ? [makePng()] : [] }))
  const filesOf = (benchmarkCase: BenchmarkCase) => [benchmarkCase.photo, benchmarkCase.garment, ...(benchmarkCase.extra_garments ?? [])]
  /** What prepare() in benchmark/run.bench.ts produces: the SHA-256 of the bytes it read, per case, in image order. */
  const hashesNow = (cases: BenchmarkCase[]) => new Map(cases.map((benchmarkCase) => [benchmarkCase.id, filesOf(benchmarkCase).map((file) => sha(path.join(imageDir, file)))]))
  const gate = (provider: AnalyzeFn, cases: BenchmarkCase[], suppliedHashes: ReadonlyMap<string, readonly string[]>) =>
    gateConsentedAnalyze(provider, { cases, manifestDataset: 'synthetic-consented', ledgerPath, imageDir, provider: 'openai', today: () => TODAY, suppliedHashes })

  it('sends a case whose prepared bytes are exactly the authorized files', async () => {
    const cases = casesOf()
    const provider = jest.fn<AnalyzeFn>(async () => ({ status: 'complete', dimensions: allRated('Good') }))
    await runCases(prepared(cases), OPTIONS, gate(provider, cases, hashesNow(cases)))
    expect(provider).toHaveBeenCalledTimes(3)
  })

  it('refuses a case whose image changed after batch validation and before it was read, even though preflight passed', async () => {
    const cases = casesOf()
    expect(codes(verify('external_request'))).toEqual([])
    writeFileSync(path.join(imageDir, 'o1/item-2.jpg'), 'replaced after preflight')
    const supplied = hashesNow(cases)
    const provider = jest.fn<AnalyzeFn>(async () => ({ status: 'complete', dimensions: allRated('Good') }))
    await runCases(prepared(cases), OPTIONS, gate(provider, cases, supplied))
    expect(provider.mock.calls.map(([call]) => call.caseId).sort()).toEqual(['c-s01', 'c-v01'])
  })

  it('refuses bytes that differ from the authorized file even when the file on disk was put back', async () => {
    const cases = casesOf()
    const original = readFileSync(path.join(imageDir, 'p1/back.jpg'))
    writeFileSync(path.join(imageDir, 'p1/back.jpg'), 'swapped while the batch was prepared')
    const supplied = hashesNow(cases)
    writeFileSync(path.join(imageDir, 'p1/back.jpg'), original)
    expect(codes(verify('external_request'))).toEqual([])
    const provider = jest.fn<AnalyzeFn>(async () => ({ status: 'complete', dimensions: allRated('Good') }))
    const outcome = await runCases(prepared(cases), OPTIONS, gate(provider, cases, supplied))
    expect(provider.mock.calls.map(([call]) => call.caseId).sort()).toEqual(['c-o01', 'c-s01'])
    expect(outcome.records.find((record) => record.case_id === 'c-v01')).toMatchObject({ outcome: 'error', error_code: 'authorization_refused' })
    expect(codes(verify('external_request', { suppliedHashes: supplied.get('c-v01') }))).toEqual(expect.arrayContaining(['c-v01:image_hash_mismatch']))
  })

  it('refuses a case whose prepared hashes are missing, short or out of order', async () => {
    const cases = casesOf()
    const good = hashesNow(cases)
    const s01 = good.get('c-s01')!
    for (const supplied of [new Map([...good].filter(([id]) => id !== 'c-s01')), new Map([...good, ['c-s01', s01.slice(0, 1)]]), new Map([...good, ['c-s01', [...s01].reverse()]])]) {
      const provider = jest.fn<AnalyzeFn>(async () => ({ status: 'complete', dimensions: allRated('Good') }))
      await runCases(prepared(cases), OPTIONS, gate(provider, cases, supplied))
      expect(provider.mock.calls.map(([call]) => call.caseId).sort()).toEqual(['c-o01', 'c-v01'])
    }
    // Called directly: an external request that must carry its prepared hashes and carries none is refused.
    expect(codes(verify('external_request', { requireSuppliedHashes: true }))).toEqual(['c-s01:image_hash_mismatch', 'c-v01:image_hash_mismatch', 'c-o01:image_hash_mismatch'])
    expect(codes(verify('external_request'))).toEqual([])
  })

  it('the live benchmark hashes the bytes it read once and hands those hashes to the gate', () => {
    const source = readFileSync(path.join(ROOT, 'benchmark', 'run.bench.ts'), 'utf8')
    expect(source).toContain("createHash('sha256')")
    expect(source).toContain('suppliedHashes: sourceHashes')
  })
})

describe('the private filesystem boundary', () => {
  const linkOrSkip = (target: string, link: string, type: 'junction' | 'file' | 'dir') => {
    try {
      symlinkSync(target, link, type)
      return true
    } catch {
      return false // this platform or account cannot create the link: the case is covered where it can
    }
  }

  it('rejects traversal, absolute paths outside the private roots, and look-alike folders', () => {
    const outside = path.join(dir, '..', 'outside.json')
    for (const target of ['benchmark/data/../../README.md', 'benchmark/data/x/../../../evaluation/r.json', 'benchmark/results/..', outside, path.resolve(os.tmpdir(), 'x.json'), 'benchmark/data-copy/x.json']) {
      expect({ target, private: isPrivatePath(dir, target) }).toEqual({ target, private: false })
    }
    expect(isPrivatePath(dir, 'benchmark/data/x/../y/cases.json')).toBe(true)
  })

  it('rejects a dataset name with a path separator or traversal, in the manifest and in the ledger', () => {
    for (const dataset of ['../x', 'a/b', 'a\\b', '.', 'A-Upper']) {
      expect(() => manifestSchema.parse(manifestJson({ dataset }))).toThrow()
      expect(ledgerProblems({ ...ledgerJson(), dataset })).toContain('ledger: dataset must be a short slug')
    }
  })

  it('rejects ledger image paths and record names that point outside their folders', () => {
    const bad = ledgerJson()
    bad.authorizations[0].images[0].path = '../../outside.jpg'
    bad.authorizations[0].images[1].path = path.resolve(dir, 'outside.jpg')
    bad.authorizations[1].images[0].copyright_record = '../outside.txt'
    bad.authorizations[1].images[1].copyright_record = 'sub/record.txt'
    bad.authorizations[2].images[0].subject_consent_record = '..\\outside.txt'
    const problems = ledgerProblems(bad)
    expect(problems.filter((problem) => problem.includes('path must be relative to the image folder'))).toHaveLength(2)
    expect(problems.filter((problem) => problem.includes('copyright_record must be a file name'))).toHaveLength(2)
    expect(problems).toEqual(expect.arrayContaining([expect.stringContaining('authorizations[2].images[0]: an identifiable person needs subject_consent_record')]))
    writeLedger((ledger) => { ledger.authorizations[0].images[0].path = '../../outside.jpg' })
    expect(codes(verify('load'))).toContain('dataset:ledger_invalid')
  })

  it('rejects a manifest image path that escapes the image folder', () => {
    const json = manifestJson()
    json.cases[0].photo = '../../private/AUTHORIZATIONS.json'
    expect(() => manifestSchema.parse(json)).toThrow()
  })

  it('a junction inside a private root that leads outside it is not private (Windows junction or directory link)', () => {
    const outside = mkdtempSync(path.join(tmpRoot, 'outside-'))
    mkdirSync(path.join(dir, 'benchmark', 'data'), { recursive: true })
    const link = path.join(dir, 'benchmark', 'data', 'linked')
    if (!linkOrSkip(outside, link, 'junction')) return
    expect(isPrivatePath(dir, path.join('benchmark', 'data', 'linked', 'cases.json'))).toBe(false)
    expect(isPrivatePath(dir, path.join('benchmark', 'data', 'linked'))).toBe(false)
    // A link that stays inside the private root is still private.
    const inside = path.join(dir, 'benchmark', 'data', 'inside-target')
    mkdirSync(inside)
    const innerLink = path.join(dir, 'benchmark', 'data', 'inner-link')
    if (linkOrSkip(inside, innerLink, 'junction')) expect(isPrivatePath(dir, path.join('benchmark', 'data', 'inner-link', 'cases.json'))).toBe(true)
  })

  it('a ledger reached through a junction that leaves the private root is refused by the review scripts', () => {
    const outside = mkdtempSync(path.join(tmpRoot, 'outside-'))
    writeFileSync(path.join(outside, 'AUTHORIZATIONS.json'), readFileSync(ledgerPath))
    mkdirSync(path.join(outside, 'permissions'))
    for (const name of readdirSync(permissionsDirOf(ledgerPath))) writeFileSync(path.join(outside, 'permissions', name), 'synthetic record')
    const link = path.join(dir, 'benchmark', 'data', 'escaped')
    if (!linkOrSkip(outside, link, 'junction')) return
    const references = path.join(dir, 'benchmark', 'data', 'synthetic', 'references.json')
    expect(stubs.consentProblems(manifestJson(), { references, ledger: path.join(link, 'AUTHORIZATIONS.json') }, dir)).toContain('dataset: private_destination_required:ledger')
  })

  it('an image or permission record that is a link leading out of its folder is treated as missing', () => {
    const outside = mkdtempSync(path.join(tmpRoot, 'outside-'))
    // A permission "record" that is really a junction to a folder elsewhere.
    const record = path.join(permissionsDirOf(ledgerPath), 'consent-synthetic-participant.txt')
    rmSync(record)
    if (!linkOrSkip(outside, record, 'junction')) return
    expect(isContained(permissionsDirOf(ledgerPath), record)).toBe(false)
    expect(codes(verify('external_request'))).toEqual(['c-s01:permission_record_missing', 'c-v01:permission_record_missing', 'c-o01:permission_record_missing'])
    // An image folder entry that is a junction out of the image folder: the authorized file is not found inside it.
    rmSync(record)
    writeFileSync(record, 'synthetic record')
    const o1 = path.join(imageDir, 'o1')
    for (const name of readdirSync(o1)) writeFileSync(path.join(outside, name), readFileSync(path.join(o1, name)))
    rmSync(o1, { recursive: true })
    if (!linkOrSkip(outside, o1, 'junction')) return
    expect(codes(verify('external_request'))).toEqual(['c-o01:image_missing'])
  })
})

describe('older readers and mismatched replays', () => {
  it('the recording and manifest schemas stay strict: a reader without the new fields refuses private files instead of ignoring the marker', () => {
    // The pre-H1-A3 reader is the same schema without private_dataset/dataset/consented_evaluation. Strictness is what
    // makes it fail closed; this proves the strictness is still in place for every other field.
    expect(() => recordingSchema.parse({ ...JSON.parse(readFileSync(path.join(ROOT, 'evaluation', 'datasets', 'scenarios-v1', 'recording.json'), 'utf8')), unexpected_marker: true })).toThrow()
    expect(() => manifestSchema.parse({ ...manifestJson(), unexpected_field: true })).toThrow()
  })

  it('refuses a private recording replayed against a consented manifest of another dataset, or with cases it does not have', async () => {
    const cases = casesOf()
    const recorder = createRecorder({ options: OPTIONS, promptVersion: 'bbbbbbbbbbbb', schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION, cases, dataset: 'synthetic-consented', authorizeRecording: () => true })
    await runCases(cases.map((benchmarkCase) => ({ benchmarkCase, photo: makePng(), garment: makePng(), extraGarments: benchmarkCase.extra_garments ? [makePng()] : [] })), OPTIONS, recorder.wrap(async () => ({ status: 'complete', dimensions: allRated('Good') })))
    const recording = recordingSchema.parse(JSON.parse(stableStringify(recorder.recording())))
    expect(recordingAccessProblems(recording, manifestSchema.parse(manifestJson()))).toEqual([])
    expect(recordingAccessProblems(recording, manifestSchema.parse(manifestJson({ dataset: 'another-dataset' })))).toContain('dataset_mismatch')
  })
})

describe('output retention across every persisted artifact (PR #39 correction)', () => {
  const prepared = (cases: BenchmarkCase[]): PreparedCase[] => cases.map((benchmarkCase) => ({ benchmarkCase, photo: makePng(), garment: makePng(), extraGarments: benchmarkCase.extra_garments ? [makePng()] : [] }))
  const USAGE = { input_tokens: 1000, output_tokens: 200, total_tokens: 1200, cached_tokens: 0, reasoning_tokens: 0 }
  /** A mocked provider that reports usage, then returns a complete answer carrying identifiable synthetic text. */
  const providerWithUsage = () => jest.fn<AnalyzeFn>(async (call) => {
    call.onUsage(USAGE)
    return { status: 'complete', dimensions: { ...allRated('Good'), color: { rating: 'Good', reason: `${PRIVATE_TEXT}-${call.caseId}`, confidence: 'High' } } }
  })
  const recordTimeCheck = (cases: BenchmarkCase[]) => (caseId: string) => verifyManifest({ cases: cases.filter((benchmarkCase) => benchmarkCase.id === caseId), manifestDataset: 'synthetic-consented', ledgerPath, action: 'record_output', imageDir, permissionsDir: permissionsDirOf(ledgerPath), provider: 'openai', requireImages: true, today: TODAY }).ok
  const gateInput = (cases: BenchmarkCase[]) => ({ cases, manifestDataset: 'synthetic-consented', ledgerPath, imageDir, provider: 'openai', today: () => TODAY, alsoRequire: ['record_output' as const] })
  const derivedFree = (record: Record<string, unknown>) => {
    expect(record).toMatchObject({ outcome: 'error', error_code: OUTPUT_NOT_RETAINED, prohibited_hits: [], forbidden_claim_hits: [] })
    expect(record.verdict).toBeUndefined()
    expect(record.verdict_score).toBeUndefined()
    expect(JSON.stringify(record)).not.toContain(PRIVATE_TEXT)
  }

  it('preflight refuses a batch whose outputs may not be kept, and external processing alone is not enough', () => {
    writeLedger((ledger) => { ledger.authorizations[2].scopes = ['local_storage', 'external_ai_processing'] })
    expect(codes(verify('external_request'))).toEqual([])
    const input = { cases: casesOf(), manifestDataset: 'synthetic-consented', ledgerPath, imageDir, permissionsDir: permissionsDirOf(ledgerPath), provider: 'openai', requireImages: true, today: TODAY }
    expect(() => assertActionsAuthorized(input, ['external_request'])).not.toThrow()
    expect(() => assertActionsAuthorized(input, ['external_request', 'record_output'])).toThrow(/c-o01: scope_missing/)
    // ...and retention alone does not allow sending.
    writeLedger((ledger) => { ledger.authorizations[2].scopes = ['local_storage', 'output_retention', 'replay_evaluation'] })
    expect(() => assertActionsAuthorized(input, ['record_output'])).not.toThrow()
    expect(() => assertActionsAuthorized(input, ['external_request', 'record_output'])).toThrow(/c-o01: scope_missing/)
  })

  it('retention revoked between preflight and the request: the case is never sent', async () => {
    const cases = casesOf()
    const input = { cases, manifestDataset: 'synthetic-consented', ledgerPath, imageDir, permissionsDir: permissionsDirOf(ledgerPath), provider: 'openai', requireImages: true, today: TODAY }
    assertActionsAuthorized(input, ['external_request', 'record_output'])
    writeLedger((ledger) => { ledger.authorizations[2].scopes = ALL_SCOPES.filter((scope) => scope !== 'output_retention') })
    const provider = providerWithUsage()
    const outcome = await runCases(prepared(cases), OPTIONS, gateConsentedAnalyze(provider, gateInput(cases)))
    expect(provider.mock.calls.map(([call]) => call.caseId).sort()).toEqual(['c-s01', 'c-v01'])
    expect(outcome.records.find((record) => record.case_id === 'c-o01')).toMatchObject({ outcome: 'error', error_code: 'authorization_refused' })
  })

  it('retention revoked between the response and the recording: no output and nothing derived from it, usage and cost kept, no retry', async () => {
    const cases = casesOf()
    const recorder = createRecorder({ options: OPTIONS, promptVersion: 'bbbbbbbbbbbb', schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION, cases, dataset: 'synthetic-consented', authorizeRecording: recordTimeCheck(cases) })
    const inner = providerWithUsage()
    const provider = jest.fn<AnalyzeFn>(async (call) => {
      const result = await inner(call)
      if (call.caseId === 'c-o01') writeLedger((ledger) => { ledger.authorizations[2].revoked = true; ledger.authorizations[2].revoked_on = TODAY })
      return result
    })
    const outcome = await runCases(prepared(cases), OPTIONS, recorder.wrap(gateConsentedAnalyze(provider, gateInput(cases))))
    expect(provider).toHaveBeenCalledTimes(3)
    const o01 = outcome.records.find((record) => record.case_id === 'c-o01')!
    derivedFree(o01 as unknown as Record<string, unknown>)
    expect(o01.usage).toEqual(USAGE)
    expect(o01.cost_micro_usd).toBeGreaterThan(0)
    expect(o01.block_validity?.core).toBeDefined()
    expect(JSON.stringify(o01.block_validity)).not.toContain(PRIVATE_TEXT)
    expect(outcome.records.find((record) => record.case_id === 'c-s01')).toMatchObject({ outcome: 'complete' })
    expect(stableStringify(recorder.recording())).not.toContain(`${PRIVATE_TEXT}-c-o01`)
    expect(recorder.recording().entries.find((entry) => entry.case_id === 'c-o01')).toMatchObject({ outcome: 'withheld', usage: USAGE })
  })

  it('retention revoked after the run but before its files are written: every derived record and output is removed', async () => {
    const cases = casesOf()
    const recorder = createRecorder({ options: OPTIONS, promptVersion: 'bbbbbbbbbbbb', schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION, cases, dataset: 'synthetic-consented', authorizeRecording: recordTimeCheck(cases) })
    const outcome = await runCases(prepared(cases), OPTIONS, recorder.wrap(gateConsentedAnalyze(providerWithUsage(), gateInput(cases))))
    expect(outcome.records.every((record) => record.outcome === 'complete')).toBe(true)
    // The participant of c-s01 (and so the pair c-v01 sharing the photo) withdraws before anything is persisted.
    writeLedger((ledger) => { ledger.authorizations[0].revoked = true; ledger.authorizations[0].revoked_on = TODAY })
    const retained = verifyManifest({ cases, manifestDataset: 'synthetic-consented', ledgerPath, action: 'record_output', imageDir, permissionsDir: permissionsDirOf(ledgerPath), provider: 'openai', requireImages: true, today: TODAY }).authorized
    const keep = (caseId: string) => retained.has(caseId)
    const records = withholdRecords(outcome.records, cases, OPTIONS, keep)
    const recording = withholdRecording(recorder.recording(), keep)
    for (const id of ['c-s01', 'c-v01']) derivedFree(records.find((record) => record.case_id === id) as unknown as Record<string, unknown>)
    expect(records.find((record) => record.case_id === 'c-o01')).toBe(outcome.records.find((record) => record.case_id === 'c-o01'))
    const persisted = stableStringify(recording)
    expect(persisted).not.toContain(`${PRIVATE_TEXT}-c-s01`)
    expect(persisted).not.toContain(`${PRIVATE_TEXT}-c-v01`)
    expect(persisted).toContain(`${PRIVATE_TEXT}-c-o01`)
    // Discarded outputs cannot improve a quality figure: they count as errors, and their cost is still counted.
    const summary = summarize(records, cases)
    expect(summary.error_codes).toEqual({ [OUTPUT_NOT_RETAINED]: 2 })
    expect(summary.valid_output_rate).toBeCloseTo(1 / 3)
    expect(summary.total_cost_micro_usd).toBe(summarize(outcome.records, cases).total_cost_micro_usd)
  })

  it('ordinary owned and approved_volunteer cases are unchanged: their records are built as before, only the text is withheld', async () => {
    const cases = casesOf(manifestJson({ sources: { 'c-s01': 'owned', 'c-v01': 'approved_volunteer', 'c-o01': 'synthetic' } }))
    const recorder = createRecorder({ options: OPTIONS, promptVersion: 'bbbbbbbbbbbb', schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION, cases })
    const outcome = await runCases(prepared(cases), OPTIONS, recorder.wrap(providerWithUsage()))
    expect(outcome.records.map((record) => `${record.case_id}:${record.outcome}`).sort()).toEqual(['c-o01:complete', 'c-s01:complete', 'c-v01:complete'])
    expect(withholdRecords(outcome.records, cases, OPTIONS, () => true)).toEqual(outcome.records)
    expect(recorder.recording().entries.map((entry) => `${entry.case_id}:${entry.outcome}`)).toEqual(['c-o01:returned', 'c-s01:withheld', 'c-v01:withheld'])
  })

  it('the live benchmark reads the ledger again after the run and before its first write, and writes only through the checked writer', () => {
    const source = readFileSync(path.join(ROOT, 'benchmark', 'run.bench.ts'), 'utf8')
    const run = source.indexOf('const outcome = await runCases(')
    const finalCheck = source.indexOf("verifyManifest({ ...authorizationInput, cases: manifest.cases, action: 'record_output' }).authorized")
    const firstWrite = source.indexOf('writer.mkdir(resultsDir')
    expect(run).toBeGreaterThan(0)
    expect(finalCheck).toBeGreaterThan(run)
    expect(firstWrite).toBeGreaterThan(finalCheck)
    for (const artifact of ["'results')", "reviewSheet(records), 'review_sheet')", "stableStringify(recording), 'recording')"]) expect(source).toContain(artifact)
    expect(source).not.toMatch(/\b(writeFileSync|mkdirSync)\(/)
    expect(source).not.toContain('outcome.records)')
    const evalSource = readFileSync(path.join(ROOT, 'evaluation', 'run.eval.ts'), 'utf8')
    for (const what of ["reportText, 'report')", "'block_validity')", "'markdown')", "writer.mkdir(runsDir, 'run_record')", "serializeRunRecord(record), 'run_record')", "writer.mkdir(reportsDir, 'reports')"]) expect(evalSource).toContain(what)
    // The only raw writes left are the committed baseline of a committed (never consented) dataset in mock mode.
    expect(evalSource.match(/\b(writeFileSync|mkdirSync)\(/g)).toHaveLength(2)
  })
})

describe('artifact destinations (PR #39 correction)', () => {
  const linkOrSkip = (target: string, link: string) => {
    try {
      symlinkSync(target, link, 'junction')
      return true
    } catch {
      return false
    }
  }
  let root: string
  let outside: string
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpRoot, 'root-'))
    outside = mkdtempSync(path.join(tmpRoot, 'elsewhere-'))
    mkdirSync(path.join(root, 'benchmark'), { recursive: true })
  })
  const nothingOutside = () => expect(readdirSync(outside, { recursive: true })).toEqual([])
  const refusal = (fn: () => void) => {
    try {
      fn()
    } catch (error) {
      expect(isAuthorizationError(error)).toBe(true)
      return (error as Error).message
    }
    throw new Error('expected a refusal')
  }

  it('writes a consented artifact inside a private folder, and refuses one anywhere else', () => {
    const writer = artifactWriter(root, true)
    writer.mkdir(path.join(root, 'benchmark', 'results'), 'results')
    writer.write(path.join(root, 'benchmark', 'results', 'run.json'), '{}', 'results')
    expect(readFileSync(path.join(root, 'benchmark', 'results', 'run.json'), 'utf8')).toBe('{}')
    expect(refusal(() => writer.write(path.join(root, 'evaluation', 'reports', 'r.json'), '{}', 'report'))).toContain('private_destination_required:report')
    expect(refusal(() => writer.mkdir(path.join(root, 'evaluation', 'reports'), 'reports'))).toContain('private_destination_required:reports')
    expect(() => readdirSync(path.join(root, 'evaluation'))).toThrow()
  })

  it('refuses a private root that is itself a junction to another folder, before creating or writing anything', () => {
    if (!linkOrSkip(outside, path.join(root, 'benchmark', 'results'))) return
    const writer = artifactWriter(root, true)
    expect(isPrivatePath(root, path.join('benchmark', 'results', 'run.json'))).toBe(false)
    expect(refusal(() => writer.mkdir(path.join(root, 'benchmark', 'results', 'private-evaluation'), 'reports'))).toContain('private_destination_required:reports')
    expect(refusal(() => writer.write(path.join(root, 'benchmark', 'results', 'run.json'), 'x', 'results'))).toContain('private_destination_required:results')
    nothingOutside()
  })

  it('refuses an output whose own name, or folder, is a link leading out, including a dangling one', () => {
    const results = path.join(root, 'benchmark', 'results')
    mkdirSync(results, { recursive: true })
    const writer = artifactWriter(root, true)
    // A folder inside the private root that is a junction elsewhere.
    if (!linkOrSkip(outside, path.join(results, 'runs'))) return
    expect(refusal(() => writer.mkdir(path.join(results, 'runs'), 'run_record'))).toContain('run_record')
    expect(refusal(() => writer.write(path.join(results, 'runs', 'record.json'), 'x', 'run_record'))).toContain('run_record')
    // An output name that is a dangling junction: creating through it would land wherever it points.
    const gone = mkdtempSync(path.join(tmpRoot, 'gone-'))
    linkOrSkip(gone, path.join(results, 'out.recording.json'))
    rmSync(gone, { recursive: true })
    expect(isPrivatePath(root, path.join('benchmark', 'results', 'out.recording.json'))).toBe(false)
    expect(refusal(() => writer.write(path.join(results, 'out.recording.json'), 'x', 'recording'))).toContain('recording')
    nothingOutside()
  })

  it('writes exactly as before for a run without consented cases', () => {
    const writer = artifactWriter(root, false)
    writer.mkdir(path.join(root, 'evaluation', 'reports'), 'reports')
    writer.write(path.join(root, 'evaluation', 'reports', 'r.json'), '{}', 'report')
    expect(readFileSync(path.join(root, 'evaluation', 'reports', 'r.json'), 'utf8')).toBe('{}')
  })
})

describe('permission records, the permissions folder and dates (PR #39 correction)', () => {
  it('a directory with the record name is not a record', () => {
    const record = path.join(permissionsDirOf(ledgerPath), 'consent-synthetic-participant.txt')
    rmSync(record)
    mkdirSync(record)
    expect(codes(verify('human_review'))).toEqual(['c-s01:permission_record_missing', 'c-v01:permission_record_missing', 'c-o01:permission_record_missing'])
  })

  it('a permissions folder redirected by a junction is refused, even when every record is there', () => {
    const records = permissionsDirOf(ledgerPath)
    const elsewhere = mkdtempSync(path.join(tmpRoot, 'records-'))
    for (const name of readdirSync(records)) writeFileSync(path.join(elsewhere, name), 'synthetic record')
    rmSync(records, { recursive: true })
    try {
      symlinkSync(elsewhere, records, 'junction')
    } catch {
      return
    }
    expect(codes(verify('human_review'))).toEqual(['c-s01:permissions_folder_outside', 'c-v01:permissions_folder_outside', 'c-o01:permissions_folder_outside'])
  })

  it.each<[string, (ledger: Record<string, any>) => void, string]>([
    ['a keeper verification dated in the future', (ledger) => { ledger.authorizations[2].keeper_verification.verified_on = '2026-12-07' }, 'c-o01:keeper_verification_future'],
    ['a provider review dated in the future', (ledger) => { ledger.provider_review.reviewed_on = '2026-12-07'; ledger.provider_review.approved_on = '2026-12-08' }, 'c-s01:provider_review_future'],
    ['a provider approval dated in the future', (ledger) => { ledger.provider_review.approved_on = '2026-12-07' }, 'c-s01:provider_review_future'],
  ])('refuses %s', (_label, mutate, expected) => {
    writeLedger(mutate)
    expect(codes(verify('load'))).toContain(expected)
  })

  it('refuses a provider approval dated before the review it approves', () => {
    const ledger = ledgerJson()
    ledger.provider_review.approved_on = '2026-11-30'
    expect(ledgerProblems(ledger)).toContain('provider_review: approved_on is before reviewed_on')
    writeLedger((value) => { value.provider_review.approved_on = '2026-11-30' })
    expect(codes(verify('load'))).toEqual(['dataset:ledger_invalid'])
  })
})

describe('withdrawal of a shared photograph (PR #39 correction)', () => {
  it('revoking one authorization stops every other authorization of the same photo, for every action', () => {
    writeLedger((ledger) => { ledger.authorizations[0].revoked = true; ledger.authorizations[0].revoked_on = TODAY })
    for (const action of Object.keys(ACTION_SCOPES) as AuthorizationAction[]) {
      expect({ action, problems: codes(verify(action)) }).toEqual({ action, problems: ['c-s01:revoked', 'c-v01:shared_image_revoked'] })
    }
  })

  it('a revoked authorization does not block a publicly licensed file that another case also uses', () => {
    writeLedger((ledger) => {
      // Synthetic: c-s01's garment is declared CC0 in both entries, and c-s01 is revoked. The CC0 licence cannot be withdrawn.
      ledger.authorizations[0].images[1].basis = 'institutional_cc0'
      ledger.authorizations[1].images[1].basis = 'institutional_cc0'
      ledger.authorizations[0].images = [ledger.authorizations[0].images[1], { ...ledger.authorizations[0].images[0], sha256: 'f'.repeat(64) }]
      ledger.authorizations[0].revoked = true
      ledger.authorizations[0].revoked_on = TODAY
    })
    expect(codes(verify('load'))).toEqual(['c-s01:revoked'])
  })
})

describe('withdrawal impact (dry run, deletes nothing)', () => {
  it('finds every case and recording touched by a withdrawal, including the pair that shares the photo', async () => {
    const cases = casesOf()
    const recorder = createRecorder({ options: OPTIONS, promptVersion: 'bbbbbbbbbbbb', schemaVersion: ANALYSIS_OUTPUT_SCHEMA_VERSION, cases, dataset: 'synthetic-consented', authorizeRecording: () => true })
    const analyze: AnalyzeFn = async () => ({ status: 'complete', dimensions: allRated('Good') })
    await runCases(cases.map((benchmarkCase) => ({ benchmarkCase, photo: makePng(), garment: makePng(), extraGarments: benchmarkCase.extra_garments ? [makePng()] : [] })), OPTIONS, recorder.wrap(analyze))
    const before = readdirSync(imageDir, { recursive: true }).length
    const impact = withdrawalImpact({ ledger: ledgerJson(), authorizationIds: ['AUTH-S01', 'AUTH-NOPE'], recordings: [{ file: 'private/recording.json', recording: recorder.recording() }] })
    expect(impact).toEqual({
      authorizations_withdrawn: ['AUTH-S01'],
      unknown_authorizations: ['AUTH-NOPE'],
      also_affected_by_shared_images: ['AUTH-V01'],
      affected_cases: ['c-s01', 'c-v01'],
      image_files_to_remove: ['p1/front.jpg', 'p1/photo.jpg'],
      recordings_to_rewrite_or_delete: ['private/recording.json'],
      references_to_remove: ['c-s01', 'c-v01'],
      also_check_by_hand: expect.arrayContaining([expect.stringContaining('private-evaluation'), expect.stringContaining('review CSV'), expect.stringContaining('second-review sheets'), expect.stringContaining('backups')]),
      deletes_nothing: true,
    })
    expect(readdirSync(imageDir, { recursive: true }).length).toBe(before)
    expect(JSON.stringify(impact)).not.toMatch(/[0-9a-f]{64}/)
  })
})

describe('second-review merge of consented references (H1-A4 correction)', () => {
  const FAR = '2099-12-31'
  const DIMENSIONS = ['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match']
  const rated = (rating: string) => Object.fromEntries(DIMENSIONS.map((key) => [key, { rating }]))
  let data: string
  let manifestPath: string
  let referencesPath: string
  let sheetPath: string
  let out: string[]

  /** A first review of each synthetic consented case, tied to its files by the SHA-256 a stub would record. */
  function referenceSet(mutate: (set: Record<string, any>) => void = () => undefined) {
    const set: Record<string, any> = {
      format: 'verdict-reference-set/1',
      dataset: 'synthetic-consented',
      dataset_version: '0.2.0',
      references: casesOf().map((benchmarkCase) => ({
        case_id: benchmarkCase.id,
        images: [benchmarkCase.photo, benchmarkCase.garment, ...(benchmarkCase.extra_garments ?? [])].map((relative, index) => ({ id: index === 0 ? 'photo' : `garment-${index}`, role: index === 0 ? 'photo' : 'garment', path: relative, sha256: sha(path.join(imageDir, relative)) })),
        garment_description: 'Synthetic garment.',
        occasion: benchmarkCase.occasion,
        basis: 'image_review',
        status: 'complete',
        reviewer: { id: 'r1' },
        reviewed_on: '2026-12-04',
        provenance: { image_source: CONSENTED_SOURCE, rights: 'Synthetic consented evaluation fixture.' },
        dimension_ratings: rated('Good'),
      })),
    }
    mutate(set)
    writeJson(referencesPath, set)
    return set
  }

  /** The blind sheet the tool builds, filled in by a synthetic second reviewer. */
  function filledSheet(mutate: (sheet: Record<string, any>) => void = () => undefined) {
    const { sheet } = secondReview.buildSheet(manifestJson(), JSON.parse(readFileSync(referencesPath, 'utf8')), null)
    sheet.reviewer = { id: 'r2' }
    sheet.reviewed_on = '2026-12-05'
    for (const entry of sheet.cases) entry.dimension_ratings = rated('Fair')
    mutate(sheet)
    writeJson(sheetPath, sheet)
  }

  const args = (extra: string[] = [], omit: string[] = []) => {
    const all: Record<string, string> = { '--sheet': sheetPath, '--references': referencesPath, '--manifest': manifestPath, '--ledger': ledgerPath, '--images': imageDir }
    return ['merge', ...Object.entries(all).filter(([flag]) => !omit.includes(flag)).flat(), ...extra]
  }

  /** Runs the real command; returns its exit code, everything it printed, and whether the reference file changed. */
  function merge(extra: string[] = [], omit: string[] = []) {
    const before = readFileSync(referencesPath, 'utf8')
    out = []
    jest.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { out.push(`OUT ${String(chunk)}`); return true })
    jest.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { out.push(`ERR ${String(chunk)}`); return true })
    const status = secondReview.main(args(extra, omit), dir)
    jest.mocked(process.stdout.write).mockRestore()
    jest.mocked(process.stderr.write).mockRestore()
    return { status, printed: out.join(''), changed: readFileSync(referencesPath, 'utf8') !== before }
  }

  beforeEach(() => {
    data = path.join(dir, 'benchmark', 'data', 'synthetic')
    manifestPath = path.join(data, 'cases.json')
    referencesPath = path.join(data, 'references.json')
    sheetPath = path.join(data, 'review', 'second-review-r2.json')
    writeJson(manifestPath, manifestJson())
    // Dates far ahead so that the command, which reads today's real date, stays valid whenever the test runs.
    writeLedger((ledger) => { ledger.retention_expires_on = FAR; for (const entry of ledger.authorizations) entry.review_by = FAR })
    referenceSet()
    filledSheet()
  })

  it('merges when the ledger authorizes human review of every consented case and the sheet is tied to the authorized files', () => {
    const dry = merge()
    expect(dry).toMatchObject({ status: 0, changed: false })
    expect(dry.printed).toMatch(/3 second review\(s\) by "r2"/)
    expect(dry.printed).toMatch(/Nothing was written/)
    const written = merge(['--write'])
    expect(written).toMatchObject({ status: 0, changed: true })
    const merged = JSON.parse(readFileSync(referencesPath, 'utf8'))
    for (const reference of merged.references) {
      // The first review is untouched; the second is added as given.
      expect(reference.dimension_ratings).toEqual(rated('Good'))
      expect(reference.second_reviews).toEqual([{ reviewer: { id: 'r2' }, reviewed_on: '2026-12-05', dimension_ratings: rated('Fair') }])
    }
  })

  const refusals: Array<[string, () => void, string[], string]> = [
    ['no manifest', () => undefined, ['--manifest'], 'dataset: manifest_required'],
    ['no ledger', () => undefined, ['--ledger'], 'dataset: ledger_required'],
    ['no image folder', () => undefined, ['--images'], 'dataset: images_required'],
    ['a malformed ledger', () => writeFileSync(ledgerPath, '{ "format": "verdict-authorization-ledger/1" }'), [], 'dataset: ledger_invalid'],
    ['a ledger of another dataset', () => writeLedger((ledger) => { ledger.dataset = 'other-dataset'; ledger.retention_expires_on = FAR; for (const entry of ledger.authorizations) entry.review_by = FAR }), [], 'dataset: dataset_mismatch'],
    ['an expired authorization', () => writeLedger((ledger) => { ledger.retention_expires_on = FAR; for (const entry of ledger.authorizations) entry.review_by = FAR; ledger.authorizations[2].review_by = '2026-12-02' }), [], 'c-o01: expired'],
    ['an expired retention period', () => writeLedger((ledger) => { ledger.retention_expires_on = '2026-12-03'; for (const entry of ledger.authorizations) entry.review_by = FAR }), [], 'c-s01: retention_expired'],
    ['a revoked authorization', () => writeLedger((ledger) => { ledger.retention_expires_on = FAR; for (const entry of ledger.authorizations) entry.review_by = FAR; ledger.authorizations[0].revoked = true; ledger.authorizations[0].revoked_on = '2026-12-04' }), [], 'c-s01: revoked'],
    ['a photo withdrawn through the other case of its pair', () => writeLedger((ledger) => { ledger.retention_expires_on = FAR; for (const entry of ledger.authorizations) entry.review_by = FAR; ledger.authorizations[0].revoked = true; ledger.authorizations[0].revoked_on = '2026-12-04' }), [], 'c-v01: shared_image_revoked'],
    ['no human_review scope', () => writeLedger((ledger) => { ledger.retention_expires_on = FAR; for (const entry of ledger.authorizations) entry.review_by = FAR; ledger.authorizations[1].scopes = ['local_storage'] ; delete ledger.authorizations[1].external_processing }), [], 'c-v01: scope_missing'],
    ['an image changed on disk', () => writeFileSync(path.join(imageDir, 'o1/item-2.jpg'), 'swapped bytes'), [], 'c-o01: image_hash_mismatch'],
    ['a case relabelled in the manifest', () => writeJson(manifestPath, manifestJson({ sources: { 'c-o01': 'public_license' } })), [], 'c-o01: source_relabelled'],
    ['a reference set of another dataset', () => referenceSet((set) => { set.dataset = 'golden-v1' }), [], 'dataset: reference_dataset_mismatch'],
    ['a sheet without image hashes (the legacy check skips a missing hash)', () => filledSheet((sheet) => { for (const image of sheet.cases[1].images) delete image.sha256 }), [], 'c-v01: image_hash_missing'],
    ['a sheet without its image list', () => filledSheet((sheet) => { delete sheet.cases[0].images }), [], 'c-s01: sheet_images_mismatch'],
    ['a sheet naming other files', () => filledSheet((sheet) => { sheet.cases[2].images.pop() }), [], 'c-o01: sheet_images_mismatch'],
    ['a sheet hash the first review did not record', () => filledSheet((sheet) => { sheet.cases[0].images[1].sha256 = 'b'.repeat(64) }), [], 'c-s01: image_not_first_reviewed'],
    ['a review of files the ledger does not authorize', () => { referenceSet((set) => { set.references[1].images[2].sha256 = 'a'.repeat(64) }); filledSheet() }, [], 'c-v01: image_not_authorized'],
  ]

  it.each(refusals)('refuses %s before printing any difference, and changes nothing', (_name, arrange, omit, code) => {
    arrange()
    for (const extra of [[], ['--write']]) {
      const result = merge(extra, omit)
      expect(result.status).toBe(1)
      expect(result.changed).toBe(false)
      expect(result.printed).toContain(`  - ${code}\n`)
      expect(result.printed).toMatch(/Nothing was printed or written/)
      // No review content reaches the console: no difference, rating, hash or record name.
      expect(result.printed).not.toMatch(/OUT |second review\(s\) by|Fair|Good|[0-9a-f]{64}|\.txt/)
    }
  })

  it('refuses a sheet, manifest or ledger outside the private folders', () => {
    for (const [flag, name, code] of [['--sheet', 'sheet.json', 'sheet'], ['--manifest', 'cases.json', 'manifest'], ['--ledger', 'AUTHORIZATIONS.json', 'ledger']] as const) {
      const outside = path.join(dir, 'outside', name)
      const source = { '--sheet': sheetPath, '--manifest': manifestPath, '--ledger': ledgerPath }[flag]
      mkdirSync(path.dirname(outside), { recursive: true })
      writeFileSync(outside, readFileSync(source))
      const before = readFileSync(referencesPath, 'utf8')
      const problems = secondReview.mergeConsentProblems({ set: JSON.parse(before), sheet: JSON.parse(readFileSync(sheetPath, 'utf8')), manifest: manifestJson(), references: referencesPath, sheetPath: flag === '--sheet' ? outside : sheetPath, manifestPath: flag === '--manifest' ? outside : manifestPath, ledger: flag === '--ledger' ? outside : ledgerPath, images: imageDir }, dir)
      expect(problems).toContain(`dataset: private_destination_required:${code}`)
    }
  })

  it('leaves merges of non-consented references as they were: no manifest, ledger or image folder needed', () => {
    const legacy = referenceSet((set) => { for (const reference of set.references) reference.provenance = { image_source: 'public_license', rights: 'CC0 1.0 synthetic.' } })
    filledSheet((sheet) => { for (const entry of sheet.cases) for (const image of entry.images) delete image.sha256 })
    expect(secondReview.mergeConsentProblems({ set: legacy, sheet: {}, references: path.join(dir, 'anywhere.json') }, dir)).toEqual([])
    const result = merge(['--write'], ['--manifest', '--ledger', '--images'])
    expect(result).toMatchObject({ status: 0, changed: true })
  })
})

describe('comparison groups from the plan template (H1-A4)', () => {
  const FAR = '2099-12-31'
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const stubTool = require('../../scripts/evaluation/review-stubs.cjs') as {
    main: (argv: string[], root?: string) => number
    plan: (manifest: unknown, existing: unknown, imagesDir?: string, groups?: Map<string, string>) => { stubs: Array<Record<string, any>> }
    groupsFromTemplate: (template: unknown, manifest: unknown, existing: unknown) => { groups: Map<string, string>; problems: string[]; notes: string[] }
  }
  const JUDGEMENTS = ['dimension_ratings', 'garment_facts', 'key_facts', 'unverifiable_terms', 'views_same_garment', 'second_reviews', 'review_notes', 'reviewer', 'reviewed_on']
  let data: string
  let referencesPath: string
  let templatePath: string
  let out: string[]

  /** A planning template: the stubs plus a group for the pair, and decoy judgements that must never be copied. */
  function template(mutate: (template: Record<string, any>) => void = () => undefined) {
    const { stubs: planned } = stubTool.plan(manifestJson(), { references: [] })
    const value: Record<string, any> = {
      format: 'verdict-reference-set/1',
      dataset: 'synthetic-plan',
      dataset_version: '0.3.0',
      references: planned.map((stub) => ({
        ...stub,
        ...(stub.case_id === 'c-o01' ? {} : { comparison_group: 'pair-p1' }),
        garment_description: 'DECOY description from the template.',
        basis: 'image_review',
        status: 'complete',
        reviewer: { id: 'decoy' },
        reviewed_on: '2026-01-01',
        dimension_ratings: { occasion: { rating: 'Poor', note: 'DECOY note' } },
        key_facts: [{ id: 'decoy', statement: 'DECOY fact.', attribute: 'other', importance: 'key', terms: ['decoy'] }],
        review_notes: 'DECOY review notes',
        expected: { acceptable_bands: ['DECOY'] },
      })),
    }
    mutate(value)
    writeJson(templatePath, value)
  }

  function stubs(extra: string[] = []) {
    const before = existsSyncSafe(referencesPath) ? readFileSync(referencesPath, 'utf8') : null
    out = []
    jest.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { out.push(`OUT ${String(chunk)}`); return true })
    jest.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { out.push(`ERR ${String(chunk)}`); return true })
    const status = stubTool.main(['--manifest', path.join(data, 'cases.json'), '--references', referencesPath, '--images', imageDir, '--dataset', 'synthetic-consented', '--ledger', ledgerPath, ...extra], dir)
    jest.mocked(process.stdout.write).mockRestore()
    jest.mocked(process.stderr.write).mockRestore()
    const after = existsSyncSafe(referencesPath) ? readFileSync(referencesPath, 'utf8') : null
    return { status, printed: out.join(''), changed: after !== before, set: after ? JSON.parse(after) : null }
  }

  function existsSyncSafe(file: string) {
    try { readFileSync(file); return true } catch { return false }
  }

  beforeEach(() => {
    data = path.join(dir, 'benchmark', 'data', 'synthetic')
    referencesPath = path.join(data, 'references.json')
    templatePath = path.join(dir, 'plan', 'references.template.json')
    writeJson(path.join(data, 'cases.json'), manifestJson())
    writeLedger((ledger) => { ledger.retention_expires_on = FAR; for (const entry of ledger.authorizations) entry.review_by = FAR })
    template()
  })

  it('gives new stubs the planned comparison group, keeps every image hash, and copies nothing else', () => {
    const result = stubs(['--groups-from', templatePath, '--write'])
    expect(result.status).toBe(0)
    expect(result.printed).toContain('Comparison groups from the template: c-s01 pair-p1, c-v01 pair-p1; 1 new stub(s) without a group.')
    const byId = Object.fromEntries(result.set.references.map((reference: Record<string, any>) => [reference.case_id, reference]))
    expect(byId['c-s01'].comparison_group).toBe('pair-p1')
    expect(byId['c-v01'].comparison_group).toBe('pair-p1')
    expect(byId['c-o01']).not.toHaveProperty('comparison_group')
    for (const reference of result.set.references) {
      for (const image of reference.images) expect(image.sha256).toBe(sha(path.join(imageDir, image.path)))
      expect(reference).toMatchObject({ basis: 'unreviewed', status: 'pending', provenance: { image_source: CONSENTED_SOURCE } })
      expect(reference.garment_description).toMatch(/^TO DO/)
      for (const field of [...JUDGEMENTS, 'expected']) expect(reference).not.toHaveProperty(field)
    }
    expect(JSON.stringify(result.set)).not.toMatch(/DECOY|decoy/)
  })

  it('without the flag writes exactly what it wrote before: the same stubs, no group', () => {
    const plain = stubs(['--write'])
    expect(plain.status).toBe(0)
    expect(plain.printed).not.toMatch(/Comparison groups/)
    for (const reference of plain.set.references) expect(reference).not.toHaveProperty('comparison_group')
    // The grouped run differs only by the group.
    rmSync(referencesPath)
    const grouped = stubs(['--groups-from', templatePath, '--write'])
    expect(grouped.set.references.map(({ comparison_group: _group, ...stub }: Record<string, any>) => stub)).toEqual(plain.set.references)
  })

  it('reproduces the committed golden-v1 template from its plan (the flag agrees with the plan generator)', () => {
    const plan = JSON.parse(readFileSync(path.join(ROOT, 'evaluation', 'datasets', 'golden-v1', 'cases.template.json'), 'utf8'))
    const committed = JSON.parse(readFileSync(path.join(ROOT, 'evaluation', 'datasets', 'golden-v1', 'references.template.json'), 'utf8'))
    const { groups, problems } = stubTool.groupsFromTemplate(committed, plan, { references: [] })
    expect(problems).toEqual([])
    expect(stubTool.plan(plan, { references: [] }, undefined, groups).stubs).toEqual(committed.references)
    // The pilot subset: the g01 pair is grouped, the outfit is not.
    const pilot = { ...plan, cases: plan.cases.filter((planned: { id: string }) => ['gv-g01-single', 'gv-g01-views', 'gv-o01-outfit'].includes(planned.id)).map((planned: Record<string, unknown>) => ({ ...planned, source: CONSENTED_SOURCE })) }
    expect([...stubTool.groupsFromTemplate(committed, pilot, { references: [] }).groups]).toEqual([['gv-g01-single', 'g01'], ['gv-g01-views', 'g01']])
  })

  const refusals: Array<[string, () => void, string]> = [
    ['a case the template does not list', () => template((value) => { value.references = value.references.filter((entry: { case_id: string }) => entry.case_id !== 'c-o01') }), 'c-o01: not in the grouping template'],
    ['a case listed twice', () => template((value) => { value.references.push({ ...value.references[0] }) }), 'c-s01: listed more than once in the grouping template'],
    ['a template entry for other images under the same id', () => template((value) => { value.references[1].images[2].path = 'p1/side.jpg' }), 'c-v01: the grouping template describes other images or another occasion for this case'],
    ['a template entry for another occasion', () => template((value) => { value.references[0].occasion = 'Wedding Guest' }), 'c-s01: the grouping template describes other images or another occasion for this case'],
    ['a group joining cases of different photos', () => template((value) => { value.references[2].comparison_group = 'pair-p1' }), 'group pair-p1: its cases differ in photo, garment or occasion'],
    ['an invalid group name', () => template((value) => { value.references[0].comparison_group = 'Pair P1!' }), 'c-s01: the grouping template gives an invalid comparison group'],
    ['a file that is not a reference set', () => writeJson(templatePath, { format: 'something-else', references: [] }), 'the grouping template is not a verdict-reference-set/1 file'],
    ['a file that is not JSON', () => writeFileSync(templatePath, 'not json'), 'the grouping template is not a verdict-reference-set/1 file'],
  ]

  it.each(refusals)('refuses %s and writes nothing', (_name, arrange, problem) => {
    arrange()
    for (const extra of [[], ['--write']]) {
      const result = stubs(['--groups-from', templatePath, ...extra])
      expect(result.status).toBe(1)
      expect(result.changed).toBe(false)
      expect(result.printed).toContain(`  - ${problem}\n`)
      expect(result.printed).toMatch(/Comparison groups refused\. Nothing was written/)
    }
  })

  it('never changes an existing reviewed reference, and refuses one whose group conflicts with the template', () => {
    const reviewed = {
      case_id: 'c-s01',
      images: [{ id: 'photo', role: 'photo', path: 'p1/photo.jpg', sha256: sha(path.join(imageDir, 'p1/photo.jpg')) }, { id: 'garment-1', role: 'garment', path: 'p1/front.jpg', sha256: sha(path.join(imageDir, 'p1/front.jpg')) }],
      garment_description: 'Synthetic reviewed garment.',
      occasion: 'Office Work',
      basis: 'image_review',
      status: 'complete',
      reviewer: { id: 'r1' },
      reviewed_on: '2026-12-04',
      provenance: { image_source: CONSENTED_SOURCE, rights: 'Synthetic fixture.' },
      dimension_ratings: Object.fromEntries(['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'].map((key) => [key, { rating: 'Good' }])),
      comparison_group: 'pair-p1',
    }
    writeJson(referencesPath, { format: 'verdict-reference-set/1', dataset: 'synthetic-consented', dataset_version: '0.2.0', references: [reviewed] })
    const result = stubs(['--groups-from', templatePath, '--write'])
    expect(result.status).toBe(0)
    expect(result.set.references[0]).toEqual(reviewed)
    expect(result.set.references.slice(1).map((reference: Record<string, any>) => [reference.case_id, reference.comparison_group ?? null])).toEqual([['c-v01', 'pair-p1'], ['c-o01', null]])

    writeJson(referencesPath, { format: 'verdict-reference-set/1', dataset: 'synthetic-consented', dataset_version: '0.2.0', references: [{ ...reviewed, comparison_group: 'other-pair' }] })
    const conflict = stubs(['--groups-from', templatePath, '--write'])
    expect(conflict).toMatchObject({ status: 1, changed: false })
    expect(conflict.printed).toContain('  - c-s01: the existing reference has another comparison group than the grouping template\n')
  })

  it('keeps the consent checks mandatory: a template never stands in for an authorization', () => {
    rmSync(ledgerPath)
    const missing = stubs(['--groups-from', templatePath, '--write'])
    expect(missing).toMatchObject({ status: 1, changed: false })
    expect(missing.printed).toContain('  - dataset: ledger_missing\n')
    writeLedger((ledger) => { ledger.retention_expires_on = FAR; for (const entry of ledger.authorizations) entry.review_by = FAR; ledger.authorizations[0].revoked = true; ledger.authorizations[0].revoked_on = '2026-12-04' })
    const revoked = stubs(['--groups-from', templatePath, '--write'])
    expect(revoked).toMatchObject({ status: 1, changed: false })
    expect(revoked.printed).toContain('  - c-s01: revoked\n')
    expect(revoked.printed).not.toMatch(/Comparison groups/)
  })

  it('runs the whole synthetic pilot workflow: grouped stubs, reviews, a blind sheet without groups, an authorized merge', () => {
    expect(stubs(['--groups-from', templatePath, '--write']).status).toBe(0)
    // Synthetic first reviews of synthetic bytes, written by the test: not a human judgement of any real image.
    const set = JSON.parse(readFileSync(referencesPath, 'utf8'))
    for (const reference of set.references) Object.assign(reference, {
      garment_description: 'Synthetic test garment.', basis: 'image_review', status: 'complete', reviewer: { id: 'synthetic-r1' }, reviewed_on: '2026-12-04',
      provenance: { image_source: CONSENTED_SOURCE, rights: 'Synthetic test fixture, no real image.' },
      dimension_ratings: Object.fromEntries(['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'].map((key) => [key, { rating: 'Good' }])),
    })
    set.dataset_version = '0.2.0'
    writeJson(referencesPath, set)
    expect(() => parseReferenceSet(set, casesOf())).not.toThrow()

    const sheetPath = path.join(data, 'review', 'second-review-synthetic-r2.json')
    mkdirSync(path.dirname(sheetPath), { recursive: true })
    const run =(argv: string[]) => {
      jest.spyOn(process.stdout, 'write').mockImplementation(() => true)
      jest.spyOn(process.stderr, 'write').mockImplementation(() => true)
      const status = secondReview.main(argv, dir)
      jest.mocked(process.stdout.write).mockRestore()
      jest.mocked(process.stderr.write).mockRestore()
      return status
    }
    expect(run(['sheet', '--manifest', path.join(data, 'cases.json'), '--references', referencesPath, '--out', sheetPath, '--ledger', ledgerPath])).toBe(0)
    // The blind sheet carries no comparison group (nor anything else the first reviewer concluded).
    const sheetText = readFileSync(sheetPath, 'utf8')
    expect(sheetText).not.toMatch(/comparison_group|pair-p1|Synthetic test garment/)
    const sheet = JSON.parse(sheetText)
    sheet.reviewer = { id: 'synthetic-r2' }
    sheet.reviewed_on = '2026-12-05'
    for (const entry of sheet.cases) entry.dimension_ratings = Object.fromEntries(['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'].map((key) => [key, { rating: 'Fair' }]))
    writeJson(sheetPath, sheet)
    expect(run(['merge', '--sheet', sheetPath, '--references', referencesPath, '--manifest', path.join(data, 'cases.json'), '--ledger', ledgerPath, '--images', imageDir, '--write'])).toBe(0)

    const merged = JSON.parse(readFileSync(referencesPath, 'utf8'))
    expect(merged.references.map((reference: Record<string, any>) => [reference.case_id, reference.comparison_group ?? null, reference.second_reviews.length, reference.images.every((image: { sha256?: string }) => /^[0-9a-f]{64}$/.test(image.sha256 ?? ''))]))
      .toEqual([['c-s01', 'pair-p1', 1, true], ['c-v01', 'pair-p1', 1, true], ['c-o01', null, 1, true]])
    expect(() => parseReferenceSet(merged, casesOf())).not.toThrow()
  })
})

describe('hybrid evaluation: AI-generated garment renderings (H1-A4)', () => {
  const HYBRID = 'hybrid-golden-v1-pilot'
  const FAR = '2099-12-31'
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const stubTool = require('../../scripts/evaluation/review-stubs.cjs') as { main: (argv: string[], root?: string) => number }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const core = require('../../evaluation/authorizationCore.cjs') as { HYBRID_DATASETS: readonly string[]; verifyCase: (input: Record<string, unknown>) => { ok: boolean; code?: string } }
  const hybridManifest = () => manifestJson({ dataset: HYBRID })
  const hybridCases = () => casesOf(hybridManifest())

  /** The synthetic ledger with every garment image recorded as a generated rendering (no person), the photos as consented. */
  function hybridLedger(mutate: (ledger: Record<string, any>) => void = () => undefined) {
    writeLedger((ledger) => {
      ledger.dataset = HYBRID
      ledger.retention_expires_on = FAR
      for (const entry of ledger.authorizations) {
        entry.review_by = FAR
        entry.images = entry.images.map((img: Record<string, any>) => (img.path.endsWith('photo.jpg') ? img : image(img.path, 'ai_generated', false)))
      }
      mutate(ledger)
    })
  }
  const verifyHybrid = (action: AuthorizationAction, extra: Record<string, unknown> = {}) => verifyManifest({ cases: hybridCases(), manifestDataset: HYBRID, ledgerPath, action, imageDir, permissionsDir: permissionsDirOf(ledgerPath), provider: 'openai', requireImages: true, today: TODAY, ...extra })

  beforeEach(() => hybridLedger())

  it('accepts generated garments with a consented personal photo, for every action the scopes cover', () => {
    expect(core.HYBRID_DATASETS).toEqual([HYBRID])
    expect(ledgerProblems(JSON.parse(readFileSync(ledgerPath, 'utf8')))).toEqual([])
    for (const action of Object.keys(ACTION_SCOPES) as AuthorizationAction[]) {
      const result = verifyHybrid(action)
      expect({ action, problems: codes(result) }).toEqual({ action, problems: [] })
    }
    // Every case stays consented_evaluation: a generated garment never changes the case class.
    expect(hybridCases().every((benchmarkCase) => benchmarkCase.source === CONSENTED_SOURCE)).toBe(true)
  })

  it('refuses the generated basis in any dataset not approved for hybrid evaluation, golden-v1 copies included', () => {
    for (const dataset of ['synthetic-consented', 'golden-v1', 'golden-v1-pilot', 'hybrid-golden-v1-pilot-2', 'Hybrid-golden-v1-pilot']) {
      hybridLedger((ledger) => { ledger.dataset = dataset })
      const problems = ledgerProblems(JSON.parse(readFileSync(ledgerPath, 'utf8')))
      // Five garment images in three entries (1 + 2 + 2) are generated; each is refused on its own.
      expect({ dataset, refused: problems.filter((problem: string) => problem.endsWith('basis ai_generated is allowed only in an approved hybrid evaluation dataset')).length }).toEqual({ dataset, refused: 5 })
      expect(codes(verifyManifest({ cases: casesOf(), manifestDataset: 'synthetic-consented', ledgerPath, action: 'load', today: TODAY }))).toEqual(['dataset:ledger_invalid'])
    }
  })

  it('refuses a generated image declared to show a person, and a generated personal photo', () => {
    hybridLedger((ledger) => { ledger.authorizations[2].images[1].identifiable_person = true; ledger.authorizations[2].images[1].subject_consent_record = 'consent-synthetic-participant.txt' })
    expect(ledgerProblems(JSON.parse(readFileSync(ledgerPath, 'utf8')))).toContain('authorizations[2].images[1]: basis ai_generated requires identifiable_person false')
    expect(codes(verifyHybrid('human_review'))).toEqual(['dataset:ledger_invalid'])
    // A "generated" personal photo that claims no person: well formed, but never a stand-in for the person's consent.
    hybridLedger((ledger) => { for (const entry of ledger.authorizations) entry.images[0] = image(entry.images[0].path, 'ai_generated', false) })
    expect(ledgerProblems(JSON.parse(readFileSync(ledgerPath, 'utf8')))).toEqual([])
    expect(codes(verifyHybrid('human_review'))).toEqual(['c-s01:generated_personal_photo', 'c-v01:generated_personal_photo', 'c-o01:generated_personal_photo'])
  })

  it('refuses a missing generation-provenance record and a file that is not the authorized rendering', () => {
    rmSync(path.join(permissionsDirOf(ledgerPath), image('o1/item-2.jpg', 'ai_generated', false).copyright_record))
    expect(codes(verifyHybrid('human_review'))).toEqual(['c-o01:permission_record_missing'])
    writeFileSync(path.join(permissionsDirOf(ledgerPath), image('o1/item-2.jpg', 'ai_generated', false).copyright_record), 'synthetic record')
    writeFileSync(path.join(imageDir, 'p1/back.jpg'), 'another rendering')
    expect(codes(verifyHybrid('human_review'))).toEqual(['c-v01:image_hash_mismatch'])
    hybridLedger((ledger) => { ledger.authorizations[2].images[2].sha256 = 'f'.repeat(64) })
    expect(codes(verifyHybrid('human_review'))).toContain('c-o01:image_hash_mismatch')
  })

  it('still blocks the case on a missing or revoked consent of the real person', () => {
    rmSync(path.join(permissionsDirOf(ledgerPath), 'consent-synthetic-participant.txt'))
    expect(codes(verifyHybrid('human_review'))).toEqual(['c-s01:permission_record_missing', 'c-v01:permission_record_missing', 'c-o01:permission_record_missing'])
    writeFileSync(path.join(permissionsDirOf(ledgerPath), 'consent-synthetic-participant.txt'), 'synthetic record')
    hybridLedger((ledger) => { ledger.authorizations[0].revoked = true; ledger.authorizations[0].revoked_on = '2026-12-04' })
    expect(codes(verifyHybrid('human_review'))).toEqual(['c-s01:revoked', 'c-v01:shared_image_revoked'])
  })

  it('does not treat a generated garment as withdrawable: another case sharing only the rendering stays usable', () => {
    const rendering = { path: 'g/item.png', sha256: 'a'.repeat(64), basis: 'ai_generated', identifiable_person: false, copyright_record: 'generation.txt' }
    const person = (n: number) => ({ path: `p${n}/photo.jpg`, sha256: String(n).repeat(64), basis: 'participant_consent', identifiable_person: true, copyright_record: 'c.txt', subject_consent_record: 's.txt' })
    const ledger = { ...ledgerJson(), dataset: HYBRID, authorizations: [
      authorization('AUTH-A', 'case-a', [person(1), rendering], { revoked: true, revoked_on: '2026-12-04', review_by: FAR }),
      authorization('AUTH-B', 'case-b', [person(2), rendering], { review_by: FAR }),
    ] }
    expect(ledgerProblems(ledger)).toEqual([])
    const caseB = { id: 'case-b', source: CONSENTED_SOURCE, photo: 'p2/photo.jpg', garment: 'g/item.png' }
    expect(core.verifyCase({ benchmarkCase: caseB, ledger, manifestDataset: HYBRID, action: 'human_review', today: TODAY })).toEqual({ ok: true, authorization_id: 'AUTH-B' })
  })

  it('keeps every scope check: a missing scope blocks only the actions that need it', () => {
    hybridLedger((ledger) => { for (const entry of ledger.authorizations) { entry.scopes = ['local_storage', 'human_review']; delete entry.external_processing } })
    expect(codes(verifyHybrid('human_review'))).toEqual([])
    for (const action of ['external_request', 'record_output', 'replay', 'aggregate_export'] as AuthorizationAction[]) expect(codes(verifyHybrid(action))).toEqual(['c-s01:scope_missing', 'c-v01:scope_missing', 'c-o01:scope_missing'])
  })

  it('leaves ordinary consented and non-consented datasets as they were', () => {
    writeLedger()
    for (const action of Object.keys(ACTION_SCOPES) as AuthorizationAction[]) expect(codes(verify(action))).toEqual([])
    const synthetic = casesOf(manifestJson({ sources: { 'c-s01': 'synthetic', 'c-v01': 'synthetic', 'c-o01': 'synthetic' } }))
    expect(verifyManifest({ cases: synthetic, manifestDataset: undefined, ledgerPath: undefined, action: 'replay' }).ok).toBe(true)
  })

  it('runs the hybrid workflow offline: grouped stubs with hashes, a blind sheet, an authorized merge', () => {
    const data = path.join(dir, 'benchmark', 'data', 'synthetic')
    const manifestPath = path.join(data, 'cases.json')
    const referencesPath = path.join(data, 'references.json')
    const templatePath = path.join(data, 'grouping-template.json')
    const sheetPath = path.join(data, 'review', 'second-review-synthetic-r2.json')
    writeJson(manifestPath, hybridManifest())
    // A grouping template for the hybrid plan: the planned stubs plus the pair's group, nothing else.
    const planned = [['c-s01', 'pair-p1'], ['c-v01', 'pair-p1'], ['c-o01', null]] as const
    writeJson(templatePath, { format: 'verdict-reference-set/1', dataset: HYBRID, dataset_version: '0.0.0', references: hybridCases().map((benchmarkCase, index) => ({ case_id: benchmarkCase.id, occasion: benchmarkCase.occasion, images: [benchmarkCase.photo, benchmarkCase.garment, ...(benchmarkCase.extra_garments ?? [])].map((p) => ({ path: p })), ...(planned[index][1] ? { comparison_group: planned[index][1] } : {}) })) })
    mkdirSync(path.dirname(sheetPath), { recursive: true })
    const quiet = <T,>(run: () => T): T => {
      jest.spyOn(process.stdout, 'write').mockImplementation(() => true)
      jest.spyOn(process.stderr, 'write').mockImplementation(() => true)
      try { return run() } finally { jest.mocked(process.stdout.write).mockRestore(); jest.mocked(process.stderr.write).mockRestore() }
    }
    expect(quiet(() => stubTool.main(['--manifest', manifestPath, '--references', referencesPath, '--images', imageDir, '--dataset', HYBRID, '--ledger', ledgerPath, '--groups-from', templatePath, '--write'], dir))).toBe(0)
    const set = JSON.parse(readFileSync(referencesPath, 'utf8'))
    expect(set.references.map((reference: Record<string, any>) => [reference.case_id, reference.comparison_group ?? null, reference.images.every((img: { path: string; sha256?: string }) => img.sha256 === sha(path.join(imageDir, img.path)))])).toEqual([['c-s01', 'pair-p1', true], ['c-v01', 'pair-p1', true], ['c-o01', null, true]])
    // Synthetic first reviews written by the test, not human judgements.
    const rated = (rating: string) => Object.fromEntries(['occasion', 'color', 'formality', 'seasonality', 'style', 'style_preference_match'].map((key) => [key, { rating }]))
    for (const reference of set.references) Object.assign(reference, { garment_description: 'Synthetic rendering.', basis: 'image_review', status: 'complete', reviewer: { id: 'synthetic-r1' }, reviewed_on: '2026-12-04', provenance: { image_source: CONSENTED_SOURCE, rights: 'Synthetic hybrid fixture.' }, dimension_ratings: rated('Good') })
    writeJson(referencesPath, set)
    expect(quiet(() => secondReview.main(['sheet', '--manifest', manifestPath, '--references', referencesPath, '--out', sheetPath, '--ledger', ledgerPath], dir))).toBe(0)
    expect(readFileSync(sheetPath, 'utf8')).not.toMatch(/comparison_group|pair-p1/)
    const sheet = JSON.parse(readFileSync(sheetPath, 'utf8'))
    Object.assign(sheet, { reviewer: { id: 'synthetic-r2' }, reviewed_on: '2026-12-05' })
    for (const entry of sheet.cases) entry.dimension_ratings = rated('Fair')
    writeJson(sheetPath, sheet)
    const before = readFileSync(referencesPath, 'utf8')
    // Without the ledger the merge refuses and changes nothing; with it, the second reviews are added.
    expect(quiet(() => secondReview.main(['merge', '--sheet', sheetPath, '--references', referencesPath, '--manifest', manifestPath, '--images', imageDir, '--write'], dir))).toBe(1)
    expect(readFileSync(referencesPath, 'utf8')).toBe(before)
    expect(quiet(() => secondReview.main(['merge', '--sheet', sheetPath, '--references', referencesPath, '--manifest', manifestPath, '--ledger', ledgerPath, '--images', imageDir, '--write'], dir))).toBe(0)
    expect(JSON.parse(readFileSync(referencesPath, 'utf8')).references.map((reference: Record<string, any>) => reference.second_reviews.length)).toEqual([1, 1, 1])
  })
})
