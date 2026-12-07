/**
 * Browser evaluation runner: it runs only when asked for by name.
 *
 * `npm test`, `npm run test:e2e`, the build and CI must never start it, and
 * its command-line wrapper must never supply the live opt-in on its own.
 */

import { describe, expect, it } from '@jest/globals'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import jestConfig from '@/jest.config'
import { REPO_ROOT } from '@/tests/helpers/browserEval'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const cli = require('@/scripts/evaluation/browser-eval.cjs') as { parse: (argv: string[]) => Record<string, string>; FLAGS: Record<string, string>; SWITCHES: Record<string, string> }

const read = (file: string) => readFileSync(path.join(REPO_ROOT, file), 'utf8')
const SPEC = 'browser-eval/run.browser-eval.ts'

describe('isolation from the other test commands', () => {
  it('the end-to-end configuration looks only in e2e/ for *.spec.ts, which the runner is not', () => {
    const config = read('playwright.config.ts')
    expect(config).toContain("testDir: './e2e'")
    expect(config).toContain("testMatch: '**/*.spec.ts'")
    expect(config).not.toContain('browser-eval')
    expect(readdirSync(path.join(REPO_ROOT, 'browser-eval'), { recursive: true }).filter((name) => String(name).endsWith('.spec.ts'))).toEqual([])
    expect(readdirSync(path.join(REPO_ROOT, 'e2e')).filter((name) => name.includes('browser-eval'))).toEqual([])
  })

  it('Jest runs only tests/**/*.test.ts(x), which the runner is not', () => {
    expect(jestConfig.testMatch).toEqual(['<rootDir>/tests/**/*.test.ts', '<rootDir>/tests/**/*.test.tsx'])
    expect(SPEC.startsWith('tests/')).toBe(false)
    for (const config of ['jest.benchmark.config.ts', 'jest.evaluation.config.ts']) expect(read(config)).not.toContain('browser-eval')
  })

  it('only the eval:browser script starts the runner; test, build, dev and start do not', () => {
    const scripts = JSON.parse(read('package.json')).scripts as Record<string, string>
    const starters = Object.entries(scripts).filter(([, command]) => /browser-eval/.test(command)).map(([name]) => name)
    expect(starters).toEqual(['eval:browser'])
    expect(scripts['eval:browser']).toBe('node scripts/evaluation/browser-eval.cjs')
    expect(scripts).toMatchObject({ test: 'jest --config jest.config.ts', 'test:e2e': 'playwright test', build: 'next build', start: 'next start' })
    for (const hook of ['preinstall', 'install', 'postinstall', 'prepare', 'prebuild', 'postbuild', 'pretest', 'posttest']) expect(scripts[hook]).toBeUndefined()
  })

  it('no CI workflow mentions the runner', () => {
    const directory = path.join(REPO_ROOT, '.github', 'workflows')
    for (const name of readdirSync(directory)) expect(readFileSync(path.join(directory, name), 'utf8')).not.toMatch(/browser-eval|eval:browser|BROWSER_EVAL/)
  })

  it('its configuration records nothing and never retries or runs in parallel', () => {
    const config = read('playwright.browser-eval.config.ts')
    for (const setting of ["testMatch: '**/*.browser-eval.ts'", 'workers: 1', 'retries: 0', 'fullyParallel: false', "trace: 'off'", "video: 'off'", "screenshot: 'off'", 'reuseExistingServer: false', "reporter: [['list']]"]) expect(config).toContain(setting)
    expect(config).not.toMatch(/recordHar|recordVideo|storageState|launchPersistentContext/)
    expect(read(SPEC)).not.toMatch(/recordHar|recordVideo|storageState|launchPersistentContext|fullPage|\.retry|request\.post|fetch\(/)
  })

  it('uploads verified bytes held in memory, never a file path, and submits a live case only after rechecking its authorization', () => {
    const spec = read(SPEC)
    // No path is ever given to the upload helper: the browser cannot read a file again after it was verified.
    expect(spec).not.toMatch(/addPhoto\([^)]*(absolutePath|relativePath)/)
    // Both uploads (the personal photo and the garment loop) pass a verified buffer, and there is no third call.
    expect(spec.match(/await addPhoto\(/g)).toHaveLength(2)
    expect(spec.match(/await addPhoto\(.*, images\.(person|garments\[index\])\)$/gm)).toHaveLength(2)
    expect(spec).toContain('const images = loadVerifiedImages(resolved)')
    // The recheck sits between the confirmed inputs and the one click that submits.
    const recheck = spec.indexOf('liveAuthorizationProblem(ready, process.env')
    const click = spec.indexOf('await analyzeButton(page).click()')
    expect(recheck).toBeGreaterThan(spec.indexOf("throw new Error('inputs_not_confirmed')"))
    expect(click).toBeGreaterThan(recheck)
    expect(spec.match(/analyzeButton\(page\)\.click\(\)/g)).toHaveLength(1)
    // Every case goes through the gate, and a live batch also ends at Playwright's first failed test.
    expect(spec).toContain('await executeCase({')
    expect(read('playwright.browser-eval.config.ts')).toContain("maxFailures: plan.ok && plan.mode === 'live' ? 1 : 0")
  })

  it('results and local manifests are git-ignored', () => {
    const ignored = read('.gitignore').split(/\r?\n/)
    expect(ignored).toEqual(expect.arrayContaining(['browser-eval/results/', 'browser-eval/local/']))
  })
})

describe('the command-line wrapper', () => {
  it('turns flags into the runner\'s settings', () => {
    expect(cli.parse(['--manifest', 'a.json', '--asset-root=C:\\images', '--preflight', '--mode', 'live', '--authorization', 'b.json'])).toEqual({
      BROWSER_EVAL_MANIFEST: 'a.json',
      BROWSER_EVAL_ASSET_ROOT: 'C:\\images',
      BROWSER_EVAL_PREFLIGHT: '1',
      BROWSER_EVAL_MODE: 'live',
      BROWSER_EVAL_AUTHORIZATION: 'b.json',
    })
  })

  it('sets nothing by default: no mode, no opt-in, no authorization', () => {
    expect(cli.parse([])).toEqual({})
    expect(cli.parse(['--preflight'])).toEqual({ BROWSER_EVAL_PREFLIGHT: '1' })
  })

  it('refuses an unknown option, a repeated option and an option without its value', () => {
    expect(() => cli.parse(['--target', 'https://example.com'])).toThrow('Unknown option: --target')
    expect(() => cli.parse(['--base-url=https://example.com'])).toThrow('Unknown option: --base-url')
    expect(() => cli.parse(['--mode', 'mock', '--mode', 'live'])).toThrow('--mode was given twice')
    expect(() => cli.parse(['--live'])).toThrow('--live needs a value')
    expect(() => cli.parse(['--manifest', '--preflight'])).toThrow('--manifest needs a value')
    expect(() => cli.parse(['--preflight=1'])).toThrow('--preflight takes no value')
  })

  it('never contains the live opt-in phrase and drops any BROWSER_EVAL_ variable of the shell', () => {
    const source = read('scripts/evaluation/browser-eval.cjs')
    expect(source.match(/I_ACCEPT_OPENAI_CHARGES/g)).toHaveLength(1) // the usage line in its header comment
    expect(source).toContain("!name.startsWith('BROWSER_EVAL_')")
    expect(source).not.toMatch(/OPENAI_API_KEY|dotenv|\.env\.local/)
  })
})
