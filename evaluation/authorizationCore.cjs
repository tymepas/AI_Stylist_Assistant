/**
 * Consented evaluation: the one shared authorization check (engineering backlog H1-A3).
 *
 * A case whose manifest `source` is `consented_evaluation` uses images that are
 * not published under a public licence: a consenting adult's photo, a garment
 * photographed for the dataset, or an image used under private written
 * permission. Such a case may be loaded, reviewed, sent to an external model,
 * recorded, replayed or summarised only when a private authorization ledger
 * (git-ignored, kept by the dataset keeper) authorizes that specific action for
 * that specific case and the exact image files. Everything else fails closed.
 *
 * The ledger is a human-verified record kept by the dataset keeper. This code
 * checks that the record is complete, current, unrevoked, covers the action and
 * matches the files. It does not and cannot verify that consent was genuinely
 * given: that is the keeper's verification, recorded in `keeper_verification`.
 *
 * Every other source class is untouched: `synthetic` and `public_license` keep
 * their rules, and ordinary `owned` and `approved_volunteer` cases stay
 * non-recordable whatever a ledger says. A ledger entry for a case of any other
 * source is refused as an attempted relabelling.
 *
 * Plain CommonJS with no dependency, so that the TypeScript evaluation code and
 * the review scripts (`scripts/evaluation/*.cjs`) apply exactly the same rules.
 * Diagnostics are fixed codes plus a case id; they never contain model output,
 * record file names, participant identifiers or image hashes.
 */

const { createHash } = require('node:crypto')
const { accessSync, constants: fsConstants, existsSync, lstatSync, readFileSync, realpathSync, statSync } = require('node:fs')
const path = require('node:path')

const CONSENTED_SOURCE = 'consented_evaluation'
const LEDGER_FORMAT = 'verdict-authorization-ledger/1'
/** The purpose an external-processing authorization must name. */
const EVALUATION_PURPOSE = 'verdict-golden-dataset-evaluation'
/** The only external provider the application calls. */
const PROVIDERS = ['openai']

/** What a participant and the copyright holder can authorize, each separately. */
const SCOPES = ['local_storage', 'human_review', 'external_ai_processing', 'output_retention', 'replay_evaluation', 'aggregate_sharing']

/** The scopes each action needs. Processing never implies retention, and local evaluation never implies sharing. */
const ACTION_SCOPES = {
  load: ['local_storage'],
  human_review: ['local_storage', 'human_review'],
  external_request: ['local_storage', 'external_ai_processing'],
  record_output: ['local_storage', 'output_retention'],
  replay: ['local_storage', 'output_retention', 'replay_evaluation'],
  aggregate_export: ['local_storage', 'output_retention', 'replay_evaluation', 'aggregate_sharing'],
}
const ACTIONS = Object.keys(ACTION_SCOPES)

/** Where an image's rights come from. Every image of a consented case needs a copyright record; a person in it needs consent too. */
const BASES = ['participant_consent', 'original_photograph', 'cc0_1_0', 'cc_by_4_0', 'institutional_cc0', 'written_permission', 'ai_generated']

/**
 * Hybrid evaluation (H1-A4): `ai_generated` is a garment rendering made for the evaluation by an image generator. It is
 * accepted only in a dataset listed here, only for an image with no identifiable person, and never for a case's
 * personal photo. Its `copyright_record` names the generation-provenance and output-rights record, which must exist in
 * `permissions/` like any other record. The code cannot tell whether a generated image depicts a real person: that
 * stays the keeper's verification. Golden-v1 and every other dataset are unchanged: there the basis is refused.
 */
const HYBRID_DATASETS = Object.freeze(['hybrid-golden-v1-pilot'])
const GENERATED_BASIS = 'ai_generated'

/** Folders under the repository root that are git-ignored and may hold private artifacts. */
const PRIVATE_ROOTS = [path.join('benchmark', 'data'), path.join('benchmark', 'results')]

const ID = /^AUTH-[A-Z0-9][A-Z0-9-]{0,30}$/
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/
const KEEPER = /^[a-z0-9][a-z0-9-]{0,11}$/
const CASE_ID = /^[a-z0-9_-]{1,40}$/
const RECORD_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/
const SHA256 = /^[0-9a-f]{64}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

class AuthorizationError extends Error {
  /** @param {Array<{ case_id: string | null, code: string }>} problems */
  constructor(problems) {
    super(`Consented evaluation refused: ${problems.map((problem) => `${problem.case_id ?? 'dataset'}: ${problem.code}`).join('; ')}`)
    this.name = 'AuthorizationError'
    this.code = 'authorization_refused'
    this.problems = problems
  }
}

function isDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10)
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Keys outside `allowed` are refused, so nothing unexpected (a name, a signature) can sit in a ledger entry. */
function strictKeys(value, allowed, at, problems) {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) problems.push(`${at}: unexpected field "${key}"`)
}

/**
 * Structural validation of a ledger. Returns a list of problems (fixed text, no
 * values from the ledger except positions and ids). An empty list means the
 * ledger is well formed; it does not mean any case is authorized.
 */
function ledgerProblems(ledger) {
  const problems = []
  if (!isPlainObject(ledger)) return ['the ledger is not a JSON object']
  strictKeys(ledger, ['format', 'dataset', 'retention_expires_on', 'provider_review', 'authorizations'], 'ledger', problems)
  if (ledger.format !== LEDGER_FORMAT) problems.push(`ledger: format must be ${LEDGER_FORMAT}`)
  if (typeof ledger.dataset !== 'string' || !SLUG.test(ledger.dataset)) problems.push('ledger: dataset must be a short slug')
  if (!isDate(ledger.retention_expires_on)) problems.push('ledger: retention_expires_on must be a date (YYYY-MM-DD)')
  if (ledger.provider_review !== undefined) {
    const review = ledger.provider_review
    if (!isPlainObject(review)) problems.push('ledger: provider_review must be an object')
    else {
      strictKeys(review, ['provider', 'reviewed_on', 'record', 'approved_by', 'approved_on'], 'provider_review', problems)
      if (!PROVIDERS.includes(review.provider)) problems.push('provider_review: unknown provider')
      if (!isDate(review.reviewed_on) || !isDate(review.approved_on)) problems.push('provider_review: reviewed_on and approved_on must be dates')
      else if (review.approved_on < review.reviewed_on) problems.push('provider_review: approved_on is before reviewed_on')
      if (typeof review.record !== 'string' || !RECORD_FILE.test(review.record)) problems.push('provider_review: record must be a file name')
      if (typeof review.approved_by !== 'string' || !KEEPER.test(review.approved_by)) problems.push('provider_review: approved_by must be a short identifier')
    }
  }
  if (!Array.isArray(ledger.authorizations)) {
    problems.push('ledger: authorizations must be a list')
    return problems
  }
  const ids = new Set()
  ledger.authorizations.forEach((entry, index) => {
    const at = `authorizations[${index}]`
    if (!isPlainObject(entry)) { problems.push(`${at}: not an object`); return }
    strictKeys(entry, ['id', 'case_id', 'scopes', 'authorized_on', 'review_by', 'revoked', 'revoked_on', 'external_processing', 'keeper_verification', 'images'], at, problems)
    if (typeof entry.id !== 'string' || !ID.test(entry.id)) problems.push(`${at}: id must look like AUTH-0001`)
    else if (ids.has(entry.id)) problems.push(`${at}: id ${entry.id} is used twice`)
    else ids.add(entry.id)
    if (typeof entry.case_id !== 'string' || !CASE_ID.test(entry.case_id)) problems.push(`${at}: case_id is not a case id`)
    if (!Array.isArray(entry.scopes) || entry.scopes.length === 0 || entry.scopes.some((scope) => !SCOPES.includes(scope)) || new Set(entry.scopes).size !== entry.scopes.length) problems.push(`${at}: scopes must be distinct values from ${SCOPES.join(', ')}`)
    if (!isDate(entry.authorized_on) || !isDate(entry.review_by)) problems.push(`${at}: authorized_on and review_by must be dates`)
    else if (entry.review_by < entry.authorized_on) problems.push(`${at}: review_by is before authorized_on`)
    if (typeof entry.revoked !== 'boolean') problems.push(`${at}: revoked must be true or false`)
    if (entry.revoked === true && !isDate(entry.revoked_on)) problems.push(`${at}: a revoked authorization needs revoked_on`)
    if (entry.revoked !== true && entry.revoked_on !== undefined) problems.push(`${at}: revoked_on is set but revoked is false`)
    if (entry.external_processing !== undefined) {
      const ext = entry.external_processing
      if (!isPlainObject(ext)) problems.push(`${at}: external_processing must be an object`)
      else {
        strictKeys(ext, ['provider', 'purpose'], `${at}.external_processing`, problems)
        if (!PROVIDERS.includes(ext.provider)) problems.push(`${at}: external_processing.provider is unknown`)
        if (ext.purpose !== EVALUATION_PURPOSE) problems.push(`${at}: external_processing.purpose must be ${EVALUATION_PURPOSE}`)
      }
    }
    if (Array.isArray(entry.scopes) && entry.scopes.includes('external_ai_processing') && entry.external_processing === undefined) problems.push(`${at}: external_ai_processing needs external_processing (provider and purpose)`)
    const keeper = entry.keeper_verification
    if (!isPlainObject(keeper) || typeof keeper.verified_by !== 'string' || !KEEPER.test(keeper.verified_by) || !isDate(keeper.verified_on)) problems.push(`${at}: keeper_verification needs verified_by and verified_on`)
    else strictKeys(keeper, ['verified_by', 'verified_on'], `${at}.keeper_verification`, problems)
    if (!Array.isArray(entry.images) || entry.images.length === 0 || entry.images.length > 4) { problems.push(`${at}: images must list 1 to 4 images`); return }
    const paths = new Set()
    entry.images.forEach((image, imageIndex) => {
      const imageAt = `${at}.images[${imageIndex}]`
      if (!isPlainObject(image)) { problems.push(`${imageAt}: not an object`); return }
      strictKeys(image, ['path', 'sha256', 'basis', 'identifiable_person', 'copyright_record', 'subject_consent_record'], imageAt, problems)
      if (typeof image.path !== 'string' || image.path.length === 0 || image.path.length > 200 || image.path.includes('..') || path.isAbsolute(image.path)) problems.push(`${imageAt}: path must be relative to the image folder`)
      else if (paths.has(image.path)) problems.push(`${imageAt}: path is listed twice`)
      else paths.add(image.path)
      if (typeof image.sha256 !== 'string' || !SHA256.test(image.sha256)) problems.push(`${imageAt}: sha256 must be 64 lower-case hex characters`)
      if (!BASES.includes(image.basis)) problems.push(`${imageAt}: basis must be one of ${BASES.join(', ')}`)
      if (typeof image.identifiable_person !== 'boolean') problems.push(`${imageAt}: identifiable_person must be true or false`)
      if (typeof image.copyright_record !== 'string' || !RECORD_FILE.test(image.copyright_record)) problems.push(`${imageAt}: copyright_record must be a file name`)
      if (image.identifiable_person === true && (typeof image.subject_consent_record !== 'string' || !RECORD_FILE.test(image.subject_consent_record))) problems.push(`${imageAt}: an identifiable person needs subject_consent_record`)
      if (image.identifiable_person !== true && image.subject_consent_record !== undefined) problems.push(`${imageAt}: subject_consent_record is set but no identifiable person is declared`)
      if (image.basis === 'participant_consent' && image.identifiable_person !== true) problems.push(`${imageAt}: basis participant_consent declares an identifiable person`)
      if (image.basis === GENERATED_BASIS && image.identifiable_person !== false) problems.push(`${imageAt}: basis ai_generated requires identifiable_person false`)
      if (image.basis === GENERATED_BASIS && !HYBRID_DATASETS.includes(ledger.dataset)) problems.push(`${imageAt}: basis ai_generated is allowed only in an approved hybrid evaluation dataset`)
    })
  })
  return problems
}

/**
 * Reads a ledger from disk. A missing or malformed ledger is never treated as
 * "nothing authorized but carry on": it refuses every consented case.
 */
function readLedger(ledgerPath) {
  if (!ledgerPath) return { ledger: null, problem: 'ledger_missing' }
  if (!existsSync(ledgerPath)) return { ledger: null, problem: 'ledger_missing' }
  let ledger
  try {
    ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
  } catch {
    return { ledger: null, problem: 'ledger_invalid' }
  }
  return ledgerProblems(ledger).length === 0 ? { ledger, problem: null } : { ledger: null, problem: 'ledger_invalid' }
}

/**
 * The canonical location of `target`: symbolic links and Windows junctions in the part of the path that exists are
 * resolved (realpath), and the rest is appended. Used so that a link inside a private folder cannot point a file
 * outside it. A path that cannot be resolved yields null, which every caller treats as "not contained".
 */
function canonicalPath(target) {
  let existing = path.resolve(target)
  const rest = []
  while (!existsSync(existing)) {
    // A link or junction whose target is missing would be followed when a file is created through it: never contained.
    if (isLink(existing)) return null
    const parent = path.dirname(existing)
    if (parent === existing) return null
    rest.unshift(path.basename(existing))
    existing = parent
  }
  try {
    return path.join(realpathSync.native(existing), ...rest)
  } catch {
    return null
  }
}

function isLink(target) {
  try {
    return lstatSync(target).isSymbolicLink()
  } catch {
    return false
  }
}

/** True when `target`, canonically, is strictly inside `directory`, canonically. */
function isContained(directory, target) {
  const base = canonicalPath(directory)
  const resolved = canonicalPath(target)
  if (!base || !resolved) return false
  const rel = path.relative(base, resolved)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/**
 * A permission record is an existing, regular, readable file inside the permissions folder. A directory with the
 * record's name, a missing file, an unreadable one, or a link leading outside the folder does not count.
 */
function recordPresent(permissionsDir, name) {
  const file = path.join(permissionsDir, name)
  try {
    if (!statSync(file).isFile()) return false
    accessSync(file, fsConstants.R_OK)
  } catch {
    return false
  }
  return isContained(permissionsDir, file)
}

/** Bases whose permission can be withdrawn. A public licence (CC0, CC BY) cannot be, so it never blocks a shared file. */
const WITHDRAWABLE_BASES = ['participant_consent', 'original_photograph', 'written_permission']

function caseImages(benchmarkCase) {
  return [benchmarkCase.photo, benchmarkCase.garment, ...(benchmarkCase.extra_garments || [])]
}

function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

/**
 * Whether `action` is authorized for one consented case. Pure apart from the
 * optional file checks (permission records exist; image files match their
 * authorized hashes) when the directories are given.
 *
 * @returns {{ ok: true, authorization_id: string } | { ok: false, code: string }}
 */
function verifyCase(input) {
  const { benchmarkCase, ledger, manifestDataset, action, today = todayUtc(), imageDir, permissionsDir, provider, requireImages = false, suppliedHashes } = input
  if (!ACTIONS.includes(action)) return { ok: false, code: 'unknown_action' }
  if (!benchmarkCase || benchmarkCase.source !== CONSENTED_SOURCE) return { ok: false, code: 'not_consented_source' }
  if (!ledger) return { ok: false, code: 'ledger_missing' }
  if (!manifestDataset || ledger.dataset !== manifestDataset) return { ok: false, code: 'dataset_mismatch' }
  if (today > ledger.retention_expires_on) return { ok: false, code: 'retention_expired' }
  const matches = ledger.authorizations.filter((entry) => entry.case_id === benchmarkCase.id)
  if (matches.length === 0) return { ok: false, code: 'authorization_missing' }
  if (matches.length > 1) return { ok: false, code: 'authorization_ambiguous' }
  const entry = matches[0]
  if (entry.revoked) return { ok: false, code: 'revoked' }
  // A withdrawal covers the image, not only the entry that was revoked: a comparison pair shares one personal photo,
  // so every other authorization of the same file stops too, until the keeper records a new, unrevoked basis.
  const withdrawnFiles = new Set(ledger.authorizations
    .filter((other) => other !== entry && other.revoked)
    .flatMap((other) => other.images.filter((image) => image.identifiable_person || WITHDRAWABLE_BASES.includes(image.basis)).map((image) => image.sha256)))
  if (entry.images.some((image) => withdrawnFiles.has(image.sha256))) return { ok: false, code: 'shared_image_revoked' }
  if (today < entry.authorized_on) return { ok: false, code: 'not_yet_valid' }
  if (entry.keeper_verification.verified_on > today) return { ok: false, code: 'keeper_verification_future' }
  if (ledger.provider_review && (ledger.provider_review.reviewed_on > today || ledger.provider_review.approved_on > today)) return { ok: false, code: 'provider_review_future' }
  if (today > entry.review_by) return { ok: false, code: 'expired' }
  const missing = ACTION_SCOPES[action].filter((scope) => !entry.scopes.includes(scope))
  if (missing.length > 0) return { ok: false, code: 'scope_missing' }

  // Every image of the case, and only those, must be authorized: a case-level entry cannot cover an image it does not list.
  const authorized = new Map(entry.images.map((image) => [image.path, image]))
  const needed = caseImages(benchmarkCase)
  if (needed.some((relative) => !authorized.has(relative)) || authorized.size !== new Set(needed).size) return { ok: false, code: 'image_not_authorized' }
  // A generated rendering may stand in for a garment, never for the person: the personal photo keeps its own basis.
  if (authorized.get(benchmarkCase.photo).basis === GENERATED_BASIS) return { ok: false, code: 'generated_personal_photo' }

  if (action === 'external_request') {
    if (!entry.external_processing || !provider || entry.external_processing.provider !== provider || entry.external_processing.purpose !== EVALUATION_PURPOSE) return { ok: false, code: 'external_processing_not_authorized' }
    const review = ledger.provider_review
    if (!review || review.provider !== provider) return { ok: false, code: 'provider_review_missing' }
  }

  if (permissionsDir !== undefined) {
    // The permissions folder itself must stay beside its ledger: a link or junction may not move it elsewhere.
    if (input.ledgerPath && !isContained(path.dirname(input.ledgerPath), permissionsDir)) return { ok: false, code: 'permissions_folder_outside' }
    for (const relative of needed) {
      const image = authorized.get(relative)
      if (!recordPresent(permissionsDir, image.copyright_record)) return { ok: false, code: 'permission_record_missing' }
      if (image.identifiable_person && !recordPresent(permissionsDir, image.subject_consent_record)) return { ok: false, code: 'permission_record_missing' }
    }
    if (action === 'external_request' && !recordPresent(permissionsDir, ledger.provider_review.record)) return { ok: false, code: 'permission_record_missing' }
  } else if (requireImages) {
    return { ok: false, code: 'permission_record_missing' }
  }

  if (imageDir !== undefined) {
    for (const relative of needed) {
      const file = path.join(imageDir, relative)
      if (!existsSync(file) || !isContained(imageDir, file)) return { ok: false, code: 'image_missing' }
      if (sha256File(file) !== authorized.get(relative).sha256) return { ok: false, code: 'image_hash_mismatch' }
    }
  } else if (requireImages) {
    return { ok: false, code: 'image_missing' }
  }
  // The exact bytes that will be sent (hashed when they were read for preparation, in case-image order) must be the
  // authorized files. A file that changed after an earlier check, even if since restored on disk, is refused.
  if (suppliedHashes !== undefined) {
    if (!Array.isArray(suppliedHashes) || suppliedHashes.length !== needed.length) return { ok: false, code: 'image_hash_mismatch' }
    for (let index = 0; index < needed.length; index += 1) {
      if (suppliedHashes[index] !== authorized.get(needed[index]).sha256) return { ok: false, code: 'image_hash_mismatch' }
    }
  } else if (action === 'external_request' && requireImages && input.requireSuppliedHashes) {
    return { ok: false, code: 'image_hash_mismatch' }
  }
  return { ok: true, authorization_id: entry.id }
}

/**
 * Checks a whole manifest for one action. Cases of other sources need no ledger
 * and are untouched, but a ledger may never name them (an attempted relabelling)
 * and, when the images are available, may never authorize one of their files.
 *
 * @returns {{ ok: boolean, problems: Array<{ case_id: string | null, code: string }>, authorized: Set<string> }}
 */
function verifyManifest(input) {
  const { cases, manifestDataset, ledgerPath, imageDir } = input
  const consented = cases.filter((benchmarkCase) => benchmarkCase.source === CONSENTED_SOURCE)
  const problems = []
  const authorized = new Set()
  if (consented.length === 0 && !ledgerPath) return { ok: true, problems, authorized }

  const { ledger, problem } = readLedger(ledgerPath)
  if (consented.length > 0 && !manifestDataset) problems.push({ case_id: null, code: 'manifest_dataset_missing' })
  if (problem) {
    if (consented.length > 0 || ledgerPath) problems.push({ case_id: null, code: problem })
    return { ok: problems.length === 0, problems, authorized }
  }
  if (ledger.dataset !== manifestDataset && consented.length > 0) problems.push({ case_id: null, code: 'dataset_mismatch' })

  // A private authorization never applies to a case of another source, and never to one of its files.
  const byId = new Map(cases.map((benchmarkCase) => [benchmarkCase.id, benchmarkCase]))
  for (const entry of ledger.authorizations) {
    const target = byId.get(entry.case_id)
    if (target && target.source !== CONSENTED_SOURCE) problems.push({ case_id: target.id, code: 'source_relabelled' })
  }
  if (imageDir !== undefined) {
    const privateHashes = new Set(ledger.authorizations.flatMap((entry) => entry.images.map((image) => image.sha256)))
    for (const benchmarkCase of cases) {
      if (benchmarkCase.source === CONSENTED_SOURCE || benchmarkCase.source === 'synthetic') continue
      for (const relative of caseImages(benchmarkCase)) {
        const file = path.join(imageDir, relative)
        if (existsSync(file) && privateHashes.has(sha256File(file))) { problems.push({ case_id: benchmarkCase.id, code: 'source_relabelled' }); break }
      }
    }
  }

  for (const benchmarkCase of consented) {
    const result = verifyCase({ ...input, benchmarkCase, ledger })
    if (result.ok) authorized.add(benchmarkCase.id)
    else problems.push({ case_id: benchmarkCase.id, code: result.code })
  }
  return { ok: problems.length === 0, problems, authorized }
}

/** Throws an AuthorizationError listing every problem; returns the authorized case ids otherwise. */
function assertManifestAuthorized(input) {
  const result = verifyManifest(input)
  if (!result.ok) throw new AuthorizationError(result.problems)
  return result.authorized
}

/** Whether a manifest (parsed JSON or cases) contains a consented evaluation case. */
function hasConsentedCases(cases) {
  return Array.isArray(cases) && cases.some((benchmarkCase) => benchmarkCase && benchmarkCase.source === CONSENTED_SOURCE)
}

/**
 * True when `target` is inside one of the git-ignored private folders of the
 * repository at `root`. Consented artifacts (manifests, references, sheets,
 * recordings, reports) may only be written there.
 */
function isPrivatePath(root, target, options = {}) {
  const resolved = path.resolve(root, target)
  const canonicalRoot = canonicalPath(root)
  if (!canonicalRoot) return false
  // Lexically inside a private root, still inside it once links and junctions are resolved, and the private root
  // itself not redirected elsewhere (a benchmark/data that is a junction to another folder is not private).
  // `allowRoot` accepts the private folder itself, for creating it; files are always strictly inside.
  return PRIVATE_ROOTS.some((relative) => {
    const base = path.resolve(root, relative)
    const canonicalBase = canonicalPath(base)
    if (!canonicalBase || path.relative(path.join(canonicalRoot, relative), canonicalBase) !== '') return false
    const rel = path.relative(base, resolved)
    if (rel === '') return options.allowRoot === true
    return !rel.startsWith('..') && !path.isAbsolute(rel) && isContained(base, resolved)
  })
}

function assertPrivatePath(root, target, what, options = {}) {
  if (!isPrivatePath(root, target, options)) throw new AuthorizationError([{ case_id: null, code: `private_destination_required:${what}` }])
}

/**
 * Dry run of a withdrawal: which authorizations, cases, shared images and
 * recordings it touches. Deletes nothing and never prints a hash or a record
 * file name. Cases that share an image with a withdrawn authorization (the two
 * cases of a comparison pair share a personal photo) are affected too.
 */
function withdrawalImpact(input) {
  const { ledger, authorizationIds, recordings = [] } = input
  const withdrawn = ledger.authorizations.filter((entry) => authorizationIds.includes(entry.id))
  const unknown = authorizationIds.filter((id) => !withdrawn.some((entry) => entry.id === id))
  const hashes = new Set(withdrawn.flatMap((entry) => entry.images.map((image) => image.sha256)))
  const affectedEntries = ledger.authorizations.filter((entry) => entry.images.some((image) => hashes.has(image.sha256)))
  const affectedCases = [...new Set(affectedEntries.map((entry) => entry.case_id))].sort()
  const sharedOnly = affectedEntries.filter((entry) => !authorizationIds.includes(entry.id)).map((entry) => entry.id).sort()
  const imageFiles = [...new Set(affectedEntries.flatMap((entry) => entry.images.filter((image) => hashes.has(image.sha256)).map((image) => image.path)))].sort()
  const recordingsAffected = recordings
    .filter(({ recording }) => recording.private_dataset && recording.private_dataset.dataset === ledger.dataset && recording.entries.some((entry) => affectedCases.includes(entry.case_id)))
    .map(({ file }) => file)
    .sort()
  return {
    authorizations_withdrawn: withdrawn.map((entry) => entry.id).sort(),
    unknown_authorizations: unknown,
    also_affected_by_shared_images: sharedOnly,
    affected_cases: affectedCases,
    image_files_to_remove: imageFiles,
    recordings_to_rewrite_or_delete: recordingsAffected,
    references_to_remove: affectedCases,
    // Artifacts the keeper must also check by hand: they may hold derived personal information about these cases.
    also_check_by_hand: ['private evaluation reports and run records (benchmark/results/private-evaluation/)', 'benchmark results JSON and review CSV files of runs that included these cases', 'reviewer packets and second-review sheets', 'backups of any of the above'],
    deletes_nothing: true,
  }
}

module.exports = {
  ACTION_SCOPES,
  ACTIONS,
  AuthorizationError,
  BASES,
  CONSENTED_SOURCE,
  EVALUATION_PURPOSE,
  HYBRID_DATASETS,
  LEDGER_FORMAT,
  PRIVATE_ROOTS,
  PROVIDERS,
  SCOPES,
  assertManifestAuthorized,
  assertPrivatePath,
  canonicalPath,
  hasConsentedCases,
  isContained,
  isPrivatePath,
  ledgerProblems,
  readLedger,
  verifyCase,
  verifyManifest,
  withdrawalImpact,
}
