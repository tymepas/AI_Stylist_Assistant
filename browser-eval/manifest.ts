/**
 * The manifest of a browser evaluation batch: which cases to run, with which
 * images and which choices on the analysis form.
 *
 * Pure logic with no browser and no network, so it is unit tested with Jest
 * (tests/browser-eval). The runner (run.browser-eval.ts) only executes a
 * manifest that passed every check here, and it checks every case before the
 * first request of a batch.
 *
 * Nothing is inferred, substituted or chosen at random. A label the
 * application does not offer, a missing file or a wrong image count is a
 * refusal, never a fallback.
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { GARMENT_MODES, garmentCountProblem, type GarmentMode } from '@/lib/constants/garmentModes'
import { COLOR_OPTIONS, OCCASION_OPTIONS, STYLE_OPTIONS } from '@/lib/constants/options'
import { MAX_SOURCE_BYTES, sniffImageFormat } from '@/lib/images/prepareImageForUpload'
import { canonicalPath, isContained } from '@/evaluation/authorization'

export const MANIFEST_FORMAT = 'verdict-browser-eval-manifest/1'
/** A batch is run one case at a time; this bounds a typing mistake, not a design limit. */
export const MAX_CASES = 60

export const VERDICT_BANDS = ['Highly Recommended', 'Recommended', 'Consider Alternatives', 'Not Recommended'] as const

/**
 * Where the images of a case come from. It is stated by the person who wrote
 * the manifest and is never guessed from a file.
 *
 * - person `synthetic`: a drawing or rendering that shows no real person.
 * - person `owner`: the product owner's own photograph.
 * - person `consented_participant`: another adult's photograph. It can be stated, so that a manifest is truthful,
 *   but no run processes it: the pilot is owner-only (authorization.ts).
 * - garments `synthetic`: drawings (the committed test fixtures).
 * - garments `ai_generated`: renderings made by an image generator for this evaluation.
 * - garments `photographed`: photographs of real garments.
 *
 * A person photo that is not `synthetic` is only ever processed in a live run
 * with an authorization that names its source class (authorization.ts).
 */
export const PERSON_SOURCES = ['synthetic', 'owner', 'consented_participant'] as const
export const GARMENT_SOURCES = ['synthetic', 'ai_generated', 'photographed'] as const
export type PersonSource = (typeof PERSON_SOURCES)[number]
export type GarmentSource = (typeof GARMENT_SOURCES)[number]

const COLOR_NAMES = COLOR_OPTIONS.map((color) => color.name)

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'must be a short lower-case slug (letters, digits, hyphens)')
const caseId = z.string().regex(/^[a-z0-9_-]{1,40}$/, 'must be 1 to 40 characters: lower-case letters, digits, hyphen, underscore')

/** The same rule as the benchmark manifest: a path below the asset root, to an image format the application accepts. */
const relativeImagePath = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => !value.startsWith('/') && !value.startsWith('\\') && !/^[A-Za-z]:/.test(value) && !value.split(/[\\/]/).includes('..'), 'image paths must be relative to the asset root and must not contain ".."')
  .refine((value) => /\.(jpe?g|png|webp)$/i.test(value), 'images must be .jpg, .jpeg, .png or .webp')

const uniqueList = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z.array(item).max(max).refine((values) => new Set(values).size === values.length, 'must not repeat a value')

const sourceSchema = z.object({ person: z.enum(PERSON_SOURCES), garments: z.enum(GARMENT_SOURCES) }).strict()

const stylePreferencesSchema = uniqueList(z.enum(STYLE_OPTIONS as [string, ...string[]], { error: `must be one of the styles the application offers: ${STYLE_OPTIONS.join(', ')}` }), STYLE_OPTIONS.length)
const favoriteColorsSchema = uniqueList(z.enum(COLOR_NAMES as [string, ...string[]], { error: `must be one of the colours the application offers: ${COLOR_NAMES.join(', ')}` }), COLOR_NAMES.length)

const caseSchema = z
  .object({
    id: caseId,
    person: relativeImagePath,
    garments: z.array(relativeImagePath).min(1).max(3),
    mode: z.enum(GARMENT_MODES, { error: `must be one of ${GARMENT_MODES.join(', ')}` }),
    occasion: z.string().refine((value) => OCCASION_OPTIONS.includes(value), 'must be exactly one of the occasions the application offers'),
    stylePreferences: stylePreferencesSchema.optional(),
    favoriteColors: favoriteColorsSchema.optional(),
    /** Only `false` is supported: the runner confirms that no Style DNA is stored before it submits. */
    styleDna: z.literal(false, { error: 'only false is supported: the runner has no Style DNA to send' }).optional(),
    comparisonGroup: slug.optional(),
    /** What a human reviewer should look for. Shown in the report; never scored by the runner. */
    expectedBehavior: z.array(z.string().min(1).max(300)).max(12).optional(),
    /** Bands a human accepted for this case beforehand. Compared with the result; never invented by the runner. */
    acceptedVerdictBands: uniqueList(z.enum(VERDICT_BANDS), VERDICT_BANDS.length).refine((values) => values.length > 0, 'must name at least one band').optional(),
    reviewNotes: z.string().max(600).optional(),
    source: sourceSchema.optional(),
  })
  .strict()

const manifestSchema = z
  .object({
    format: z.literal(MANIFEST_FORMAT, { error: `must be ${MANIFEST_FORMAT}` }),
    batch: slug,
    description: z.string().max(600).optional(),
    /** A directory: absolute, or relative to the manifest file. `--asset-root` replaces it. */
    assetRoot: z.string().min(1).max(400),
    /** Values a case inherits when it does not state its own. */
    defaults: z
      .object({
        stylePreferences: stylePreferencesSchema.optional(),
        favoriteColors: favoriteColorsSchema.optional(),
        source: sourceSchema.optional(),
      })
      .strict()
      .optional(),
    cases: z.array(caseSchema).min(1, 'a manifest needs at least one case').max(MAX_CASES),
  })
  .strict()

/** One case with every inherited value filled in. The order of `cases` is the order of the manifest. */
export interface EvalCase {
  id: string
  /** 1-based position in the manifest. */
  order: number
  person: string
  garments: string[]
  mode: GarmentMode
  occasion: string
  stylePreferences: string[]
  favoriteColors: string[]
  styleDna: false
  comparisonGroup: string | null
  expectedBehavior: string[]
  acceptedVerdictBands: Array<(typeof VERDICT_BANDS)[number]> | null
  reviewNotes: string | null
  source: { person: PersonSource; garments: GarmentSource }
}

export interface EvalManifest {
  format: typeof MANIFEST_FORMAT
  batch: string
  description: string | null
  assetRoot: string
  cases: EvalCase[]
}

export type ManifestParse = { ok: true; manifest: EvalManifest } | { ok: false; problems: string[] }

function describeIssue(issue: z.core.$ZodIssue, raw: unknown): string {
  const [first, second, ...rest] = issue.path
  if (first === 'cases' && typeof second === 'number') {
    const cases = (raw as { cases?: unknown })?.cases
    const id = Array.isArray(cases) ? (cases[second] as { id?: unknown } | undefined)?.id : undefined
    const label = typeof id === 'string' && /^[a-z0-9_-]{1,40}$/.test(id) ? id : `case ${second + 1}`
    return `${label}: ${rest.length > 0 ? `${rest.join('.')}: ` : ''}${issue.message}`
  }
  return `${issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''}${issue.message}`
}

/**
 * Checks the content of a manifest. No file is read. Problems name a case by
 * its id (or its position) and never quote an image path.
 */
export function parseManifest(raw: unknown): ManifestParse {
  const parsed = manifestSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, problems: parsed.error.issues.map((issue) => describeIssue(issue, raw)) }

  const problems: string[] = []
  const seen = new Set<string>()
  const cases: EvalCase[] = parsed.data.cases.map((entry, index) => {
    if (seen.has(entry.id)) problems.push(`${entry.id}: duplicate case id`)
    seen.add(entry.id)

    const countProblem = garmentCountProblem(entry.mode, entry.garments.length)
    if (countProblem) problems.push(`${entry.id}: ${entry.garments.length} garment image(s) do not fit mode ${entry.mode} (${entry.mode === 'single' ? 'exactly 1' : '2 or 3'} expected)`)

    const normalized = [entry.person, ...entry.garments].map((file) => file.replace(/\\/g, '/').toLowerCase())
    if (new Set(normalized).size !== normalized.length) problems.push(`${entry.id}: the same image file is named more than once (the application refuses a repeated garment photo)`)

    const source = entry.source ?? parsed.data.defaults?.source
    if (!source) problems.push(`${entry.id}: source is missing (state it on the case or in defaults.source)`)

    return {
      id: entry.id,
      order: index + 1,
      person: entry.person,
      garments: entry.garments,
      mode: entry.mode,
      occasion: entry.occasion,
      stylePreferences: entry.stylePreferences ?? parsed.data.defaults?.stylePreferences ?? [],
      favoriteColors: entry.favoriteColors ?? parsed.data.defaults?.favoriteColors ?? [],
      styleDna: false,
      comparisonGroup: entry.comparisonGroup ?? null,
      expectedBehavior: entry.expectedBehavior ?? [],
      acceptedVerdictBands: entry.acceptedVerdictBands ?? null,
      reviewNotes: entry.reviewNotes ?? null,
      source: source ?? { person: 'synthetic', garments: 'synthetic' },
    }
  })

  if (problems.length > 0) return { ok: false, problems }
  return { ok: true, manifest: { format: MANIFEST_FORMAT, batch: parsed.data.batch, description: parsed.data.description ?? null, assetRoot: parsed.data.assetRoot, cases } }
}

/** One image of a case, resolved to a file that was checked. */
export interface ResolvedImage {
  /** `person`, or `garment 1` to `garment 3`. Used in messages instead of a path. */
  slot: string
  relativePath: string
  absolutePath: string
  bytes: number
  sha256: string
}

export interface ResolvedCase {
  case: EvalCase
  person: ResolvedImage
  garments: ResolvedImage[]
}

export interface AssetCheck {
  problems: string[]
  cases: ResolvedCase[]
  distinctFiles: number
  imageSlots: number
  /** SHA-256 over the sorted list of `relative path` and `file SHA-256` of every distinct file. Binds an authorization to exact bytes. */
  imageSetSha256: string
}

const EXTENSION_FORMAT: Record<string, 'jpeg' | 'png' | 'webp'> = { '.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png', '.webp': 'webp' }

/**
 * Resolves the asset root: `override` (from `--asset-root`), else the manifest's
 * value, relative to the manifest file when it is not absolute.
 */
export function resolveAssetRoot(manifestFile: string, manifest: EvalManifest, override?: string): string {
  const stated = override && override.trim() !== '' ? override : manifest.assetRoot
  return path.isAbsolute(stated) ? path.normalize(stated) : path.resolve(path.dirname(manifestFile), stated)
}

/**
 * Checks every image file of every case, before anything is sent anywhere:
 * the file exists, is a regular non-empty file inside the asset root once
 * links and junctions are resolved, is not larger than the application
 * accepts as a source photo, and its leading bytes are the format its
 * extension says. Problems name the case and the slot, never the path.
 */
export function checkAssets(manifest: EvalManifest, assetRoot: string): AssetCheck {
  const problems: string[] = []
  const empty: AssetCheck = { problems, cases: [], distinctFiles: 0, imageSlots: 0, imageSetSha256: '' }

  if (!existsSync(assetRoot) || !statSync(assetRoot).isDirectory()) {
    problems.push('the asset root does not exist or is not a directory')
    return empty
  }
  if (canonicalPath(assetRoot) === null) {
    problems.push('the asset root cannot be resolved (a broken link or junction)')
    return empty
  }

  const checked = new Map<string, ResolvedImage | null>()
  const resolve = (caseIdValue: string, slot: string, relativePath: string): ResolvedImage | null => {
    const key = relativePath.replace(/\\/g, '/')
    const absolutePath = path.resolve(assetRoot, relativePath)
    const fail = (reason: string): null => {
      problems.push(`${caseIdValue}: ${slot}: ${reason}`)
      return null
    }
    if (checked.has(key)) {
      const known = checked.get(key) ?? null
      if (!known) return fail('image file failed its check (see the first case that uses it)')
      return { ...known, slot }
    }
    checked.set(key, null)
    if (!isContained(assetRoot, absolutePath)) return fail('image path leaves the asset root')
    if (!existsSync(absolutePath)) return fail('image file is missing')
    const stats = statSync(absolutePath)
    if (!stats.isFile()) return fail('image path is not a file')
    if (stats.size === 0) return fail('image file is empty')
    if (stats.size > MAX_SOURCE_BYTES) return fail('image file is larger than the 25 MB the application accepts')
    const content = readFileSync(absolutePath)
    const expected = EXTENSION_FORMAT[path.extname(absolutePath).toLowerCase()]
    const sniffed = sniffImageFormat(new Uint8Array(content.buffer, content.byteOffset, Math.min(content.byteLength, 64)))
    if (sniffed !== expected) return fail(`unsupported image format: the file content is not ${expected?.toUpperCase() ?? 'a supported image'}`)
    const image: ResolvedImage = { slot, relativePath: key, absolutePath, bytes: stats.size, sha256: createHash('sha256').update(content).digest('hex') }
    checked.set(key, image)
    return image
  }

  const cases: ResolvedCase[] = []
  let imageSlots = 0
  for (const entry of manifest.cases) {
    const person = resolve(entry.id, 'person', entry.person)
    const garments = entry.garments.map((file, index) => resolve(entry.id, `garment ${index + 1}`, file))
    imageSlots += 1 + entry.garments.length
    if (person && garments.every((garment): garment is ResolvedImage => garment !== null)) cases.push({ case: entry, person, garments })
  }

  const files = [...checked.entries()].filter((entry): entry is [string, ResolvedImage] => entry[1] !== null).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const digest = createHash('sha256')
  for (const [key, image] of files) digest.update(`${key}\n${image.sha256}\n`)

  return { problems, cases, distinctFiles: checked.size, imageSlots, imageSetSha256: digest.digest('hex') }
}

/** An image as it is handed to the browser: bytes held in memory, never a path the browser would read again. */
export interface VerifiedUpload {
  /** A generic name by slot (`person.jpg`, `garment-2.png`). The file's own name is not given to the page. */
  name: string
  mimeType: string
  buffer: Buffer
}

export type VerifiedImages = { ok: true; person: VerifiedUpload; garments: VerifiedUpload[] } | { ok: false; slots: string[] }

const EXTENSION_MIME: Record<string, { extension: string; mimeType: string }> = {
  '.jpg': { extension: 'jpg', mimeType: 'image/jpeg' },
  '.jpeg': { extension: 'jpg', mimeType: 'image/jpeg' },
  '.png': { extension: 'png', mimeType: 'image/png' },
  '.webp': { extension: 'webp', mimeType: 'image/webp' },
}

/**
 * Reads every image of a case into memory once and accepts it only if the
 * SHA-256 of those exact bytes is the one that was checked for the batch (in
 * a live run, the one covered by the authorization's image-set digest). The
 * runner uploads these buffers, so the bytes the browser receives are the
 * bytes that were hashed here: a file that is changed on disk afterwards
 * cannot reach the page, because the disk is not read again.
 *
 * `ok: false` names the slots whose file changed or cannot be read. Nothing
 * is returned for any slot in that case, so a case is never partly uploaded.
 */
export function loadVerifiedImages(resolved: ResolvedCase): VerifiedImages {
  const failed: string[] = []
  const load = (image: ResolvedImage, name: string): VerifiedUpload | null => {
    const kind = EXTENSION_MIME[path.extname(image.absolutePath).toLowerCase()]
    try {
      const buffer = readFileSync(image.absolutePath)
      if (kind && createHash('sha256').update(buffer).digest('hex') === image.sha256) return { name: `${name}.${kind.extension}`, mimeType: kind.mimeType, buffer }
    } catch {
      // Unreadable: reported with the slots that changed.
    }
    failed.push(image.slot)
    return null
  }
  const person = load(resolved.person, 'person')
  const garments = resolved.garments.map((image, index) => load(image, `garment-${index + 1}`))
  if (failed.length > 0 || !person || garments.some((garment) => garment === null)) return { ok: false, slots: failed }
  return { ok: true, person, garments: garments as VerifiedUpload[] }
}

/** SHA-256 of the manifest file exactly as it is on disk. An authorization names it, so an edited manifest is not approved. */
export function fileSha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

/** Cases of each comparison group, in manifest order. Only groups with at least two cases are compared. */
export function comparisonGroups(cases: readonly EvalCase[]): Array<{ group: string; caseIds: string[] }> {
  const groups = new Map<string, string[]>()
  for (const entry of cases) {
    if (!entry.comparisonGroup) continue
    groups.set(entry.comparisonGroup, [...(groups.get(entry.comparisonGroup) ?? []), entry.id])
  }
  return [...groups.entries()].filter(([, ids]) => ids.length >= 2).map(([group, caseIds]) => ({ group, caseIds }))
}
