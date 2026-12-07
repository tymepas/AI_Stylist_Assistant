#!/usr/bin/env node
/**
 * Starts the browser evaluation runner (browser-eval/README.md) with options
 * given as flags, so the same commands work in PowerShell, cmd and POSIX
 * shells (no shell-specific `VAR=value`).
 *
 *   node scripts/evaluation/browser-eval.cjs
 *       The non-billable demonstration: synthetic images, the application's mock mode.
 *
 *   node scripts/evaluation/browser-eval.cjs --manifest <file> [--asset-root <dir>] [--output <dir>] [--port <n>]
 *       A mock run of another manifest whose person photos are synthetic.
 *
 *   node scripts/evaluation/browser-eval.cjs --preflight --mode live --manifest <file> [--authorization <file>] [--model-for-estimate <model>]
 *       Checks a live batch without opening a browser or sending anything.
 *
 *   node scripts/evaluation/browser-eval.cjs --mode live --live I_ACCEPT_OPENAI_CHARGES --manifest <file> --authorization <file>
 *       A live batch. Billable. Needs the owner's authorization file.
 *
 * It only translates flags into environment variables for
 * playwright.browser-eval.config.ts and starts Playwright with that
 * configuration. It never supplies the live opt-in itself, reads no
 * credential, and removes any BROWSER_EVAL_* variable already present in the
 * environment, so a run is decided by the flags of its own command line and
 * nothing else.
 */

const { spawnSync } = require('node:child_process')
const path = require('node:path')

const FLAGS = {
  '--manifest': 'BROWSER_EVAL_MANIFEST',
  '--asset-root': 'BROWSER_EVAL_ASSET_ROOT',
  '--mode': 'BROWSER_EVAL_MODE',
  '--live': 'BROWSER_EVAL_LIVE',
  '--authorization': 'BROWSER_EVAL_AUTHORIZATION',
  '--output': 'BROWSER_EVAL_OUTPUT_DIR',
  '--port': 'BROWSER_EVAL_PORT',
  '--model-for-estimate': 'BROWSER_EVAL_MODEL_FOR_ESTIMATE',
}
const SWITCHES = {
  '--preflight': 'BROWSER_EVAL_PREFLIGHT',
  '--server-logs': 'BROWSER_EVAL_SERVER_LOGS',
}

function parse(argv) {
  const env = {}
  for (let i = 0; i < argv.length; i += 1) {
    const separator = argv[i].indexOf('=')
    const flag = separator === -1 ? argv[i] : argv[i].slice(0, separator)
    const inline = separator === -1 ? undefined : argv[i].slice(separator + 1)
    if (Object.prototype.hasOwnProperty.call(SWITCHES, flag)) {
      if (inline !== undefined) throw new Error(`${flag} takes no value`)
      env[SWITCHES[flag]] = '1'
      continue
    }
    if (!Object.prototype.hasOwnProperty.call(FLAGS, flag)) throw new Error(`Unknown option: ${flag}`)
    const value = inline !== undefined ? inline : argv[++i]
    if (value === undefined || value === '' || value.startsWith('--')) throw new Error(`${flag} needs a value`)
    if (Object.prototype.hasOwnProperty.call(env, FLAGS[flag])) throw new Error(`${flag} was given twice`)
    env[FLAGS[flag]] = value
  }
  return env
}

function main() {
  let options
  try {
    options = parse(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`${error.message}\n`)
    return 2
  }
  const root = path.resolve(__dirname, '..', '..')
  // Only this command line decides the run: nothing is inherited from the shell.
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('BROWSER_EVAL_')))
  const playwright = require.resolve('@playwright/test/cli', { paths: [root] })
  const outcome = spawnSync(process.execPath, [playwright, 'test', '--config', 'playwright.browser-eval.config.ts'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...inherited, ...options },
  })
  return outcome.status === null ? 1 : outcome.status
}

if (require.main === module) process.exit(main())

module.exports = { parse, FLAGS, SWITCHES }
