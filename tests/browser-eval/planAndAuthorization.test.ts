/**
 * Browser evaluation runner: what an invocation is allowed to do.
 *
 * The default is a mock run against the runner's own server. A live run needs
 * the mode, the exact opt-in phrase and an authorization that matches the
 * manifest and the image bytes; everything else is refused before a browser
 * or a server starts. These tests start neither.
 */

import { afterEach, describe, expect, it } from '@jest/globals'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { AUTHORIZATION_FORMAT, estimateBatch, LIVE_OPT_IN, outputDirProblem, parseAuthorization, targetOrigin } from '@/browser-eval/authorization'
import { parseManifest } from '@/browser-eval/manifest'
import { DEFAULT_PORT, describePlan, liveAuthorizationProblem, MOCK_SERVER_ENV, newRunId, resolvePlan, type Plan } from '@/browser-eval/plan'
import { manifestJson, REPO_ROOT, workspace, type Workspace } from '@/tests/helpers/browserEval'

const RUN_ID = '20261207T101500Z-ab12'
const TODAY = '2026-12-07'
const OWNER = { person: 'owner', garments: 'ai_generated' }

let space: Workspace
afterEach(() => space?.cleanup())

function plan(env: Record<string, string>, root = space.root): Plan {
  return resolvePlan({ BROWSER_EVAL_RUN_ID: RUN_ID, BROWSER_EVAL_MANIFEST: 'manifest.json', ...env }, { repoRoot: root, today: TODAY })
}

function problems(result: Plan): string[] {
  return result.ok ? [] : result.problems
}

/** Writes an authorization for the workspace's manifest and images, exactly as an owner would after a preflight. */
function authorize(overrides: Record<string, unknown> = {}): Record<string, string> {
  const facts = plan({ BROWSER_EVAL_MODE: 'live' }).facts
  const authorization = {
    format: AUTHORIZATION_FORMAT,
    batch: 'unit-batch',
    manifest_sha256: facts.manifestSha256,
    image_set_sha256: facts.imageSetSha256,
    target_url: 'https://verdict.example',
    approved_case_ids: ['case-001', 'case-002', 'case-003'],
    max_usd: 0.5,
    model_for_estimate: 'gpt-6.1-terra',
    spend_guard_confirmed: true,
    processing: { external_ai_processing: true, output_retention: true, person_sources: ['owner'] },
    output_dir: space.output,
    expires_on: '2026-12-31',
    ...overrides,
  }
  writeFileSync(path.join(space.root, 'authorization.json'), JSON.stringify(authorization))
  return { BROWSER_EVAL_MODE: 'live', BROWSER_EVAL_LIVE: LIVE_OPT_IN, BROWSER_EVAL_AUTHORIZATION: 'authorization.json' }
}

describe('the default run', () => {
  it('is a mock run of the tracked demonstration manifest against the runner\'s own server', () => {
    const result = resolvePlan({ BROWSER_EVAL_RUN_ID: RUN_ID }, { repoRoot: REPO_ROOT, today: TODAY })
    if (!result.ok) throw new Error(result.problems.join('; '))
    expect(result).toMatchObject({ mode: 'mock', preflight: false, expectedProvenance: 'mock', port: DEFAULT_PORT, baseURL: `http://localhost:${DEFAULT_PORT}`, authorization: null, paceSeconds: 0 })
    expect(result.manifest.cases.map((entry) => entry.mode)).toEqual(['single', 'same_garment_views', 'outfit_items'])
    expect(result.runDir).toBe(path.join(REPO_ROOT, 'browser-eval', 'results', 'mock', RUN_ID))
    expect(result.facts.estimate).toBeNull()
  })

  it('starts its server in the application\'s mock mode with no API key', () => {
    expect(MOCK_SERVER_ENV).toMatchObject({ ANALYSIS_MODE: 'mock', OPENAI_API_KEY: '' })
  })

  it('has no option that names another server: a mock run only ever opens localhost on its own port', () => {
    space = workspace()
    const result = plan({ BROWSER_EVAL_PORT: '3333', BROWSER_EVAL_TARGET: 'https://verdictai-fawn.vercel.app', BROWSER_EVAL_BASE_URL: 'https://verdictai-fawn.vercel.app' })
    expect(result.ok && result.baseURL).toBe('http://localhost:3333')
    expect(problems(plan({ BROWSER_EVAL_PORT: '3000' }))).toEqual(['--port must be a whole number from 1024 to 65535, and not 3000'])
  })

  it('refuses a person photo that is not synthetic, before any image file is opened', () => {
    space = workspace(manifestJson({ assetRoot: 'no-such-folder', defaults: { source: OWNER } }))
    const result = plan({})
    expect(problems(result)).toEqual(['case-001', 'case-002', 'case-003'].map((id) => `${id}: a person photo that is not synthetic is only processed in an authorized live run`))
    // The asset root does not exist, and that was never looked at.
    expect(result.facts).toMatchObject({ distinctFiles: null, imageSetSha256: null })
  })

  it('refuses an invalid manifest, a missing manifest and a missing image', () => {
    space = workspace({ ...manifestJson(), format: 'something-else' })
    expect(problems(plan({}))).toEqual(['format: must be verdict-browser-eval-manifest/1'])
    expect(problems(plan({ BROWSER_EVAL_MANIFEST: 'absent.json' }))).toEqual(['manifest: file not found'])
    writeFileSync(space.manifestFile, '{ not json')
    expect(problems(plan({}))).toEqual(['manifest: not valid JSON'])
    space.cleanup()
    space = workspace(manifestJson({ assetRoot: 'elsewhere' }))
    mkdirSync(path.join(space.root, 'elsewhere'))
    expect(problems(plan({}))).toContain('case-001: person: image file is missing')
  })

  it('refuses results inside the repository outside a git-ignored results folder', () => {
    space = workspace()
    expect(problems(plan({ BROWSER_EVAL_OUTPUT_DIR: 'images' }))).toEqual(['the output directory is inside the repository but not in a git-ignored results folder'])
    expect(plan({ BROWSER_EVAL_OUTPUT_DIR: space.output }).ok).toBe(true)
  })
})

describe('accidental live invocation', () => {
  it('refuses a live opt-in or an authorization file without --mode live', () => {
    space = workspace()
    expect(problems(plan({ BROWSER_EVAL_LIVE: LIVE_OPT_IN }))).toEqual(['a live opt-in was given without --mode live: refusing to guess which run was meant'])
    expect(problems(plan({ BROWSER_EVAL_AUTHORIZATION: 'authorization.json' }))).toEqual(['an authorization file is only used with --mode live: refusing to guess which run was meant'])
  })

  it('refuses --mode live without the exact opt-in phrase', () => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    for (const optIn of [undefined, '1', 'true', 'yes', LIVE_OPT_IN.toLowerCase()]) {
      const result = plan({ BROWSER_EVAL_MODE: 'live', BROWSER_EVAL_AUTHORIZATION: 'authorization.json', ...(optIn === undefined ? {} : { BROWSER_EVAL_LIVE: optIn }) })
      expect(problems(result)).toContain(`a live run needs --live ${LIVE_OPT_IN}`)
    }
  })

  it('refuses --mode live without an authorization file (missing live authorization)', () => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    expect(problems(plan({ BROWSER_EVAL_MODE: 'live', BROWSER_EVAL_LIVE: LIVE_OPT_IN }))).toEqual(['a live run needs --authorization <file>'])
    expect(problems(plan({ BROWSER_EVAL_MODE: 'live', BROWSER_EVAL_LIVE: LIVE_OPT_IN, BROWSER_EVAL_AUTHORIZATION: 'absent.json' }))).toContain('authorization: file not found')
  })

  it('refuses a live run in CI, on Vercel and in production, and any mode other than mock or live', () => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    const live = authorize()
    const environments: Array<Record<string, string>> = [{ CI: 'true' }, { VERCEL: '1' }, { NODE_ENV: 'production' }]
    for (const extra of environments) {
      expect(problems(plan({ ...live, ...extra }))).toEqual(['a live run is refused when the runner itself runs in CI, on Vercel or with NODE_ENV=production (the target may still be a production URL)'])
    }
    expect(problems(plan({ BROWSER_EVAL_MODE: 'openai' }))).toEqual(['mode must be mock or live'])
  })

  it('the tracked example authorization authorizes nothing', () => {
    const example = JSON.parse(readFileSync(path.join(REPO_ROOT, 'browser-eval', 'fixtures', 'authorization.example.json'), 'utf8'))
    const parsed = parseAuthorization(example)
    expect(parsed.ok).toBe(false)
    expect(example).toMatchObject({ spend_guard_confirmed: false, processing: { external_ai_processing: false, output_retention: false }, expires_on: '2000-01-01' })
  })
})

describe('an authorized live run', () => {
  it('is ready only when the authorization matches the manifest, the images and the cases', () => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    const result = plan(authorize({ pace_seconds: 120 }))
    if (!result.ok) throw new Error(result.problems.join('; '))
    expect(result).toMatchObject({ mode: 'live', expectedProvenance: 'openai', port: null, baseURL: 'https://verdict.example', paceSeconds: 120 })
    expect(result.runDir).toBe(path.join(space.output, 'live', RUN_ID))
    // What the application's spend guard would reserve: text bound + images x image bound, plus the output cap (gpt-6.1-terra).
    expect(result.facts.estimate).toEqual({ model: 'gpt-6.1-terra', perCaseMicroUsd: [35_200, 38_800, 42_400], totalMicroUsd: 116_400 })
  })

  it('accepts an authorized production URL as the target: the CI and production restriction is about where the runner runs', () => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    const live = authorize({ target_url: 'https://verdictai-fawn.vercel.app' })
    expect(plan(live)).toMatchObject({ ok: true, mode: 'live', baseURL: 'https://verdictai-fawn.vercel.app', port: null })
    // The same batch is refused only when the runner's own process is a CI job, a Vercel build or a production process.
    expect(plan({ ...live, VERCEL: '1' }).ok).toBe(false)
  })

  it('a preflight of the same batch is ready too and is marked as sending nothing', () => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    const live = authorize()
    const result = plan({ ...live, BROWSER_EVAL_PREFLIGHT: '1' })
    expect(result).toMatchObject({ ok: true, preflight: true })
    // A preflight sends nothing, so it needs no opt-in. A wrong one is still refused, and so is the run itself without one.
    const { BROWSER_EVAL_LIVE: _optIn, ...withoutOptIn } = live
    expect(plan({ ...withoutOptIn, BROWSER_EVAL_PREFLIGHT: '1' })).toMatchObject({ ok: true, preflight: true })
    expect(problems(plan({ ...withoutOptIn, BROWSER_EVAL_PREFLIGHT: '1', BROWSER_EVAL_LIVE: 'yes' }))).toEqual([`a live run needs --live ${LIVE_OPT_IN}`])
    expect(problems(plan(withoutOptIn))).toEqual([`a live run needs --live ${LIVE_OPT_IN}`])
    const lines = describePlan(result)
    expect(lines).toContain('mode: live (preflight: nothing is opened and nothing is sent)')
    expect(lines).toContain('status: READY')
    // The preflight never prints an image path or the asset root.
    expect(lines.join('\n')).not.toMatch(/person\.jpg|garment-|images/)
  })

  it('a preflight without an authorization prints the two digests an authorization must contain', () => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    const result = plan({ BROWSER_EVAL_MODE: 'live', BROWSER_EVAL_PREFLIGHT: '1', BROWSER_EVAL_MODEL_FOR_ESTIMATE: 'gpt-6.1-terra' })
    expect(result.ok).toBe(false)
    const text = describePlan(result).join('\n')
    expect(text).toMatch(/manifest_sha256: [0-9a-f]{64}/)
    expect(text).toMatch(/image_set_sha256: [0-9a-f]{64}/)
    expect(text).toContain('$0.1164 for the batch')
    expect(text).toContain('status: REFUSED')
  })

  it.each<[string, Record<string, unknown>, string]>([
    ['another batch', { batch: 'other-batch' }, 'authorization: batch does not match the manifest'],
    ['another manifest', { manifest_sha256: 'a'.repeat(64) }, 'authorization: manifest_sha256 does not match the manifest file (the manifest changed after it was approved, or a different manifest was approved)'],
    ['other images', { image_set_sha256: 'b'.repeat(64) }, 'authorization: image_set_sha256 does not match the image files (an image changed after it was approved, or different images were approved)'],
    ['fewer cases', { approved_case_ids: ['case-001', 'case-002'] }, "authorization: approved_case_ids must be exactly the manifest's 3 case id(s), in the manifest's order"],
    ['cases in another order', { approved_case_ids: ['case-002', 'case-001', 'case-003'] }, "authorization: approved_case_ids must be exactly the manifest's 3 case id(s), in the manifest's order"],
    ['a target with a path', { target_url: 'https://verdict.example/dashboard' }, 'authorization: target_url must be an https origin with no path, query or credentials (http is accepted only for localhost)'],
    ['a remote target over plain http', { target_url: 'http://verdict.example' }, 'authorization: target_url must be an https origin with no path, query or credentials (http is accepted only for localhost)'],
    ['an expired authorization', { expires_on: '2026-12-06' }, 'authorization: expired'],
    ['a spending limit below the estimate', { max_usd: 0.1 }, 'authorization: the reservation estimate of the batch is above max_usd'],
  ])('refuses %s', (_, change, problem) => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    expect(problems(plan(authorize(change)))).toContain(problem)
  })

  it.each<[string, Record<string, unknown>]>([
    ['processing not permitted', { processing: { external_ai_processing: false, output_retention: true, person_sources: ['owner'] } }],
    ['retention not permitted', { processing: { external_ai_processing: true, output_retention: false, person_sources: ['owner'] } }],
    ['the spend guard not confirmed', { spend_guard_confirmed: false }],
    ['a spending limit above the cap', { max_usd: 50 }],
    ['an unsupported model', { model_for_estimate: 'gpt-5' }],
    ['an unknown field', { approved_by: 'someone' }],
  ])('refuses an authorization with %s', (_, change) => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    const result = plan(authorize(change))
    expect(result.ok).toBe(false)
    expect(problems(result).every((problem) => problem.startsWith('authorization: '))).toBe(true)
  })

  it('refuses an output directory that does not exist or lies in the tracked part of the repository', () => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    expect(problems(plan(authorize({ output_dir: path.join(space.output, 'missing') })))).toEqual(['authorization: the output directory does not exist (create it first; the runner does not create it)'])
    expect(problems(plan(authorize({ output_dir: space.images })))).toEqual(['authorization: the output directory is inside the repository but not in a git-ignored results folder'])
  })

  it('refuses when the manifest or an image changes after it was authorized', () => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    const live = authorize()
    expect(plan(live).ok).toBe(true)

    const image = path.join(space.images, 'person.jpg')
    writeFileSync(image, Buffer.concat([readFileSync(image), Buffer.from([0])]))
    expect(problems(plan(live))).toEqual([expect.stringContaining('image_set_sha256 does not match')])

    space.writeManifest({ ...manifestJson({ defaults: { source: OWNER } }), description: 'edited after approval' })
    expect(problems(plan(live))).toEqual(expect.arrayContaining([expect.stringContaining('manifest_sha256 does not match')]))
  })

  it('is owner-only: another person\'s photograph is refused whatever the authorization says', () => {
    // A manifest that truthfully says the photo is another person's is refused even with a valid owner authorization.
    space = workspace(manifestJson({ defaults: { source: { person: 'consented_participant', garments: 'ai_generated' } } }))
    expect(problems(plan(authorize()))).toEqual(['case-001', 'case-002', 'case-003'].map((id) => `${id}: only the owner's own photograph is processed in a live run (the pilot is owner-only)`))
    space.cleanup()

    // And an authorization cannot widen that: any person source other than exactly ["owner"] is not a valid authorization.
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    for (const sources of [['consented_participant'], ['owner', 'consented_participant'], ['synthetic'], []]) {
      const refused = problems(plan(authorize({ processing: { external_ai_processing: true, output_retention: true, person_sources: sources } })))
      expect(refused.length).toBeGreaterThan(0)
      expect(refused.every((problem) => problem.startsWith('authorization: processing.person_sources'))).toBe(true)
    }
  })

  it('rechecks, before a submission, that the batch is still authorized as planned', () => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    const live = authorize()
    const env = { BROWSER_EVAL_RUN_ID: RUN_ID, BROWSER_EVAL_MANIFEST: 'manifest.json', ...live }
    const planned = plan(live)
    if (!planned.ok) throw new Error(planned.problems.join('; '))
    const recheck = (today = TODAY) => liveAuthorizationProblem(planned, env, { repoRoot: space.root, today })

    expect(recheck()).toBeNull()
    // The authorization expires while the batch is running: the last valid day passes, the next one does not.
    expect(recheck('2026-12-31')).toBeNull()
    expect(recheck('2027-01-01')).toBe('authorization_no_longer_valid')

    // The authorization file is edited during the run, even to something that would be valid on its own.
    authorize({ max_usd: 1 })
    expect(recheck()).toBe('authorization_changed_during_the_run')
    authorize({ target_url: 'https://other.example' })
    expect(recheck()).toBe('authorization_changed_during_the_run')
    authorize()
    expect(recheck()).toBeNull()

    // An image or the manifest changes during the run, or the authorization file is removed.
    const image = path.join(space.images, 'garment-shirt.webp')
    const original = readFileSync(image)
    writeFileSync(image, Buffer.concat([original, Buffer.from([0])]))
    expect(recheck()).toBe('authorization_no_longer_valid')
    writeFileSync(image, original)
    expect(recheck()).toBeNull()
    rmSync(path.join(space.root, 'authorization.json'))
    expect(recheck()).toBe('authorization_no_longer_valid')
  })

  it('never treats a mock plan as authorized for a submission recheck', () => {
    space = workspace()
    const mock = plan({})
    if (!mock.ok) throw new Error(mock.problems.join('; '))
    expect(liveAuthorizationProblem(mock, { BROWSER_EVAL_RUN_ID: RUN_ID, BROWSER_EVAL_MANIFEST: 'manifest.json' }, { repoRoot: space.root, today: TODAY })).toBe('not_a_live_plan')
  })

  it('takes the output directory and the server from the authorization only', () => {
    space = workspace(manifestJson({ defaults: { source: OWNER } }))
    const live = authorize()
    expect(problems(plan({ ...live, BROWSER_EVAL_OUTPUT_DIR: space.output }))).toEqual(['a live run takes its output directory from the authorization file, not from --output'])
    expect(problems(plan({ ...live, BROWSER_EVAL_PORT: '3210' }))).toEqual(['a live run starts no server: --port is only used with a mock run'])
  })
})

describe('helpers', () => {
  it('accepts only a plain origin as a target', () => {
    expect(targetOrigin('https://verdictai-fawn.vercel.app')).toBe('https://verdictai-fawn.vercel.app')
    expect(targetOrigin('https://verdictai-fawn.vercel.app/')).toBe('https://verdictai-fawn.vercel.app')
    for (const value of ['verdictai-fawn.vercel.app', 'ftp://example.com', 'https://user:secret@example.com', 'https://example.com/?a=1', 'https://example.com/api/analyze', 'file:///C:/x']) expect(targetOrigin(value)).toBeNull()
  })

  it('requires https for every target that is not this machine', () => {
    for (const value of ['http://verdictai-fawn.vercel.app', 'http://example.com', 'http://192.168.1.20:3000', 'http://10.0.0.5', 'http://localhost.example.com', 'http://my-pc:3000']) expect(targetOrigin(value)).toBeNull()
    expect(targetOrigin('http://localhost:3220')).toBe('http://localhost:3220')
    expect(targetOrigin('http://127.0.0.1:3220')).toBe('http://127.0.0.1:3220')
    expect(targetOrigin('http://[::1]:3220')).toBe('http://[::1]:3220')
    expect(targetOrigin('https://192.168.1.20')).toBe('https://192.168.1.20')
  })

  it('keeps results out of the tracked parts of the repository', () => {
    space = workspace()
    mkdirSync(path.join(space.root, 'benchmark', 'results'), { recursive: true })
    mkdirSync(path.join(space.root, 'browser-eval', 'results'), { recursive: true })
    expect(outputDirProblem(space.root, space.output)).toBeNull()
    expect(outputDirProblem(space.root, path.join(space.root, 'benchmark', 'results'))).toBeNull()
    expect(outputDirProblem(space.root, path.join(space.root, 'browser-eval', 'results'))).toMatch(/inside the repository/)
    expect(outputDirProblem(space.root, path.join(space.root, 'browser-eval', 'results'), [path.join('browser-eval', 'results')])).toBeNull()
    expect(outputDirProblem(space.root, space.root)).toMatch(/inside the repository/)
    expect(outputDirProblem(space.root, 'relative/folder')).toBe('the output directory must be an absolute path')
  })

  it('estimates with the bounds the spend guard reserves, per model', () => {
    const parsed = parseManifest(manifestJson())
    if (!parsed.ok) throw new Error('manifest')
    expect(estimateBatch(parsed.manifest, 'gpt-4.1')).toEqual({ model: 'gpt-4.1', perCaseMicroUsd: [33_780, 36_670, 39_560], totalMicroUsd: 110_010 })
    expect(estimateBatch(parsed.manifest, 'gpt-5')).toBeNull()
  })

  it('makes run ids that sort by time and differ between runs', () => {
    expect(newRunId(new Date('2026-12-07T10:15:00.123Z'), () => 0.5)).toBe('20261207T101500Z-8000')
    expect(newRunId()).toMatch(/^\d{8}T\d{6}Z-[0-9a-f]{4}$/)
  })
})
