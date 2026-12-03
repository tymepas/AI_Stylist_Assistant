#!/usr/bin/env node
/**
 * Verifies that both runtime system prompts are packaged with the API route in
 * the production build output. Run it after `npm run build`:
 *
 *   node scripts/verification/verify-prompt-packaging.cjs
 *
 * Why
 * ---
 * lib/services/openai/openAIAnalysisService.ts and openAIProfileService.ts read
 * memory/SYSTEM_PROMPT.md and memory/STYLE_PROFILE_SYSTEM_PROMPT.md from disk at
 * request time, as path.join(process.cwd(), 'memory', <file>). A prompt that is
 * missing from the packaged server fails live requests with a configuration
 * error. Unit tests read the prompts from the repository, so they cannot see a
 * packaging gap. This script checks the build output itself.
 *
 * What it checks
 * --------------
 * 1. Source: both prompts exist in memory/, are readable and are not empty.
 * 2. API route trace (.next/server/app/api/[[...path]]/route.js.nft.json):
 *    the manifest exists, is valid JSON with a well-formed `files` list, and at
 *    least one entry, resolved relative to the manifest's own directory,
 *    resolves to each source prompt. Paths are compared after resolution, not
 *    by filename, so a different file with the same name does not count.
 *    Duplicate entries for the same file are accepted.
 * 3. Standalone output (.next/standalone, the server root that server.js
 *    changes directory to): memory/<file> exists for both prompts and is
 *    byte-identical to its source. A packaged file is never substituted by the
 *    source file.
 *
 * It exits 0 only when every check passes, and 1 otherwise. It makes no network
 * request, starts no server, needs no credentials and prints no prompt text.
 *
 * What it cannot show
 * -------------------
 * It checks the Next.js build output on the machine that ran the build. It does
 * not inspect the function bundle a hosting platform assembles from that output.
 *
 * Options (for testing the script itself):
 *   --root <dir>   the project root to check. Defaults to the repository root.
 */

'use strict'

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const PROMPTS = [
  { label: 'analysis prompt', file: 'SYSTEM_PROMPT.md' },
  { label: 'Style DNA prompt', file: 'STYLE_PROFILE_SYSTEM_PROMPT.md' },
]
const ROUTE_TRACE = ['.next', 'server', 'app', 'api', '[[...path]]', 'route.js.nft.json']
const STANDALONE = ['.next', 'standalone']

function parseRoot(argv) {
  const i = argv.indexOf('--root')
  if (i === -1) return path.resolve(__dirname, '..', '..')
  const value = argv[i + 1]
  if (!value || value.startsWith('--')) {
    console.error('verify-prompt-packaging: --root needs a directory')
    process.exit(2)
  }
  return path.resolve(value)
}

const root = parseRoot(process.argv.slice(2))
const failures = []
const rel = (p) => path.relative(root, p).split(path.sep).join('/')
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const fail = (message) => failures.push(message)
const pass = (message) => console.log(`ok    ${message}`)

/** Path identity for comparison: resolved, and case-insensitive where the file system usually is. */
function samePath(a, b) {
  const norm = (p) => (process.platform === 'win32' || process.platform === 'darwin' ? path.resolve(p).toLowerCase() : path.resolve(p))
  return norm(a) === norm(b)
}

/** Reads a file. Returns its bytes, or a short reason it could not be read. */
function readBytes(file) {
  let stat
  try {
    stat = fs.statSync(file)
  } catch (error) {
    return { reason: error.code === 'ENOENT' ? 'does not exist' : `cannot be read (${error.code})` }
  }
  if (!stat.isFile()) return { reason: 'is not a file' }
  try {
    return { bytes: fs.readFileSync(file) }
  } catch (error) {
    return { reason: `cannot be read (${error.code})` }
  }
}

// 1. Source prompts --------------------------------------------------------

const sources = []
for (const prompt of PROMPTS) {
  const file = path.join(root, 'memory', prompt.file)
  const read = readBytes(file)
  if (read.reason) {
    fail(`source ${prompt.label}: ${rel(file)} ${read.reason}`)
  } else if (read.bytes.length === 0) {
    fail(`source ${prompt.label}: ${rel(file)} is empty`)
  } else {
    sources.push({ ...prompt, sourcePath: file, bytes: read.bytes, hash: sha256(read.bytes) })
    pass(`source ${prompt.label}: ${rel(file)} (${read.bytes.length} bytes, sha256 ${sha256(read.bytes).slice(0, 12)})`)
  }
}

// 2. API route trace -------------------------------------------------------

function checkTrace() {
  const manifest = path.join(root, ...ROUTE_TRACE)
  const read = readBytes(manifest)
  if (read.reason) {
    fail(`API route trace: ${rel(manifest)} ${read.reason}. Run \`npm run build\` first.`)
    return
  }
  let parsed
  try {
    parsed = JSON.parse(read.bytes.toString('utf8'))
  } catch {
    fail(`API route trace: ${rel(manifest)} is not valid JSON`)
    return
  }
  const files = parsed && typeof parsed === 'object' ? parsed.files : undefined
  if (!Array.isArray(files) || files.length === 0) {
    fail(`API route trace: ${rel(manifest)} has no "files" list`)
    return
  }
  const bad = files.filter((entry) => typeof entry !== 'string' || entry.length === 0)
  if (bad.length > 0) {
    fail(`API route trace: ${rel(manifest)} has ${bad.length} entries that are not non-empty strings`)
    return
  }

  // Next.js writes entries relative to the manifest's directory. Entries added
  // by outputFileTracingIncludes on Windows use backslashes; normalise both.
  const manifestDir = path.dirname(manifest)
  const resolved = files.map((entry) => ({ entry, abs: path.resolve(manifestDir, entry.replace(/\\/g, '/')) }))

  for (const source of sources) {
    const matches = resolved.filter((r) => samePath(r.abs, source.sourcePath))
    if (matches.length > 0) {
      pass(`API route trace includes ${source.label} (${matches.length} ${matches.length === 1 ? 'entry' : 'entries'} resolving to ${rel(source.sourcePath)})`)
      continue
    }
    const sameName = resolved.filter((r) => path.basename(r.abs).toLowerCase() === source.file.toLowerCase())
    const hint = sameName.length > 0
      ? `; entries with the same filename resolve elsewhere: ${[...new Set(sameName.map((r) => rel(r.abs)))].join(', ')}`
      : ''
    fail(`API route trace: ${rel(manifest)} does not include ${source.label} ${rel(source.sourcePath)}${hint}. Check outputFileTracingIncludes in next.config.js.`)
  }
}

// 3. Standalone output -----------------------------------------------------

function checkStandalone() {
  const standaloneRoot = path.join(root, ...STANDALONE)
  const server = readBytes(path.join(standaloneRoot, 'server.js'))
  if (server.reason) {
    fail(`standalone output: ${rel(path.join(standaloneRoot, 'server.js'))} ${server.reason}. Build with output: 'standalone' (next.config.js) first.`)
    return
  }
  for (const source of sources) {
    // The standalone server changes directory to its own root, so the runtime
    // loaders resolve <standalone root>/memory/<file>.
    const packaged = path.join(standaloneRoot, 'memory', source.file)
    const read = readBytes(packaged)
    if (read.reason) {
      fail(`standalone ${source.label}: ${rel(packaged)} ${read.reason}`)
      continue
    }
    if (!read.bytes.equals(source.bytes)) {
      fail(`standalone ${source.label}: ${rel(packaged)} differs from ${rel(source.sourcePath)} (sha256 ${sha256(read.bytes).slice(0, 12)} vs ${source.hash.slice(0, 12)}, ${read.bytes.length} vs ${source.bytes.length} bytes)`)
      continue
    }
    pass(`standalone ${source.label}: ${rel(packaged)} is byte-identical to its source (sha256 ${source.hash.slice(0, 12)})`)
  }
}

if (sources.length === PROMPTS.length) {
  checkTrace()
  checkStandalone()
}

if (failures.length > 0) {
  for (const message of failures) console.error(`FAIL  ${message}`)
  console.error(`verify-prompt-packaging: ${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('verify-prompt-packaging: both runtime prompts are traced and packaged')
