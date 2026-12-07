/**
 * Browser evaluation runner: the manifest and its image checks.
 * A manifest is refused, never repaired: no fallback label, no substituted file.
 */

import { afterEach, describe, expect, it } from '@jest/globals'
import { createHash } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { checkAssets, comparisonGroups, loadVerifiedImages, parseManifest, resolveAssetRoot } from '@/browser-eval/manifest'
import { manifestJson, REPO_ROOT, workspace, type Workspace } from '@/tests/helpers/browserEval'

function problemsOf(json: unknown): string[] {
  const parsed = parseManifest(json)
  return parsed.ok ? [] : parsed.problems
}

function withCase(index: number, change: Record<string, unknown>): Record<string, unknown> {
  const json = manifestJson()
  const list = json.cases as Array<Record<string, unknown>>
  list[index] = { ...list[index], ...change }
  return json
}

describe('manifest content', () => {
  it('accepts the three pilot cases, keeps their order and fills in the defaults', () => {
    const parsed = parseManifest(manifestJson())
    if (!parsed.ok) throw new Error(parsed.problems.join('; '))
    expect(parsed.manifest.cases.map((entry) => [entry.order, entry.id, entry.mode, entry.garments.length])).toEqual([
      [1, 'case-001', 'single', 1],
      [2, 'case-002', 'same_garment_views', 2],
      [3, 'case-003', 'outfit_items', 3],
    ])
    expect(parsed.manifest.cases[0]).toMatchObject({ stylePreferences: ['Classic'], favoriteColors: ['Navy', 'Black', 'Beige'], styleDna: false, acceptedVerdictBands: null, source: { person: 'synthetic', garments: 'synthetic' } })
    expect(comparisonGroups(parsed.manifest.cases)).toEqual([{ group: 'pair', caseIds: ['case-001', 'case-002'] }])
  })

  it.each([
    ['browser-eval/fixtures/manifest.mock.json', 'synthetic'],
    ['browser-eval/fixtures/manifest.pilot.example.json', 'owner'],
  ])('the tracked manifest %s is valid and names no absolute path', (file, personSource) => {
    const text = readFileSync(path.join(REPO_ROOT, file), 'utf8')
    const parsed = parseManifest(JSON.parse(text))
    if (!parsed.ok) throw new Error(parsed.problems.join('; '))
    expect(parsed.manifest.cases.map((entry) => entry.id)).toEqual(['browser-pilot-001', 'browser-pilot-002', 'browser-pilot-003'])
    expect(parsed.manifest.cases.every((entry) => entry.source.person === personSource)).toBe(true)
    // The pilot as decided: one person photo for all three cases, Classic alone, and the three approved colours.
    expect(new Set(parsed.manifest.cases.map((entry) => entry.person)).size).toBe(1)
    expect(parsed.manifest.cases.map((entry) => [entry.stylePreferences, entry.favoriteColors])).toEqual(Array(3).fill([['Classic'], ['Navy', 'Black', 'Beige']]))
    expect(parsed.manifest.cases.map((entry) => entry.occasion)).toEqual(['Corporate Interview', 'Corporate Interview', 'Client Meeting'])
    expect(text).not.toMatch(/[A-Za-z]:\\|\/Users\/|\/home\//)
  })

  it('refuses a duplicate case id', () => {
    expect(problemsOf(withCase(1, { id: 'case-001' }))).toEqual(['case-001: duplicate case id'])
  })

  it('refuses a mode the application does not have', () => {
    expect(problemsOf(withCase(0, { mode: 'two_garments' }))).toEqual(['case-001: mode: must be one of single, same_garment_views, outfit_items'])
  })

  it.each([
    ['single', ['a.png', 'b.png'], 'case-001: 2 garment image(s) do not fit mode single (exactly 1 expected)'],
    ['same_garment_views', ['a.png'], 'case-001: 1 garment image(s) do not fit mode same_garment_views (2 or 3 expected)'],
    ['outfit_items', ['a.png'], 'case-001: 1 garment image(s) do not fit mode outfit_items (2 or 3 expected)'],
  ])('refuses %s with the wrong number of garment images', (mode, garments, problem) => {
    expect(problemsOf(withCase(0, { mode, garments }))).toEqual([problem])
  })

  it('refuses more than three garment images and none at all', () => {
    expect(problemsOf(withCase(2, { garments: ['a.png', 'b.png', 'c.png', 'd.png'] }))).toHaveLength(1)
    expect(problemsOf(withCase(2, { garments: [] }))).toHaveLength(1)
  })

  it.each(['photo.gif', 'photo.heic', 'photo', 'photo.jpg.exe'])('refuses the unsupported image format of %s', (file) => {
    expect(problemsOf(withCase(0, { person: file }))).toEqual(['case-001: person: images must be .jpg, .jpeg, .png or .webp'])
  })

  it.each(['../people/photo.jpg', 'people/../../photo.jpg', '/people/photo.jpg', 'C:\\people\\photo.jpg', '\\\\server\\share\\photo.jpg'])('refuses the path %s, which is not below the asset root', (file) => {
    expect(problemsOf(withCase(0, { garments: [file] }))).toEqual(['case-001: garments.0: image paths must be relative to the asset root and must not contain ".."'])
  })

  it('refuses a style, a colour or an occasion the application does not offer, and never replaces it', () => {
    expect(problemsOf(withCase(0, { stylePreferences: ['Classic', 'Elegant'] }))[0]).toMatch(/^case-001: stylePreferences\.1: must be one of the styles the application offers: Casual, Classic,/)
    expect(problemsOf(withCase(0, { favoriteColors: ['Teal'] }))[0]).toMatch(/^case-001: favoriteColors\.0: must be one of the colours the application offers/)
    expect(problemsOf(withCase(0, { occasion: 'corporate interview' }))).toEqual(['case-001: occasion: must be exactly one of the occasions the application offers'])
  })

  it('refuses the same file twice in a case, Style DNA, an unknown field and a missing source', () => {
    expect(problemsOf(withCase(1, { garments: ['garment-jacket.png', 'GARMENT-JACKET.png'] }))).toEqual(['case-002: the same image file is named more than once (the application refuses a repeated garment photo)'])
    expect(problemsOf(withCase(0, { styleDna: true }))).toEqual(['case-001: styleDna: only false is supported: the runner has no Style DNA to send'])
    expect(problemsOf(withCase(0, { expectedRating: 'Excellent' }))).toHaveLength(1)
    const noSource = manifestJson({ defaults: {} })
    expect(problemsOf(noSource)).toEqual(['case-001', 'case-002', 'case-003'].map((id) => `${id}: source is missing (state it on the case or in defaults.source)`))
  })

  it('refuses a wrong format, no cases, and accepted bands that are not bands', () => {
    expect(problemsOf(manifestJson({ format: 'verdict-browser-eval-manifest/2' }))).toEqual(['format: must be verdict-browser-eval-manifest/1'])
    expect(problemsOf(manifestJson({ cases: [] }))).toEqual(['cases: a manifest needs at least one case'])
    expect(problemsOf(withCase(0, { acceptedVerdictBands: ['Good'] }))).toHaveLength(1)
    expect(problemsOf(withCase(0, { acceptedVerdictBands: [] }))).toHaveLength(1)
    expect(problemsOf(withCase(0, { acceptedVerdictBands: ['Recommended', 'Highly Recommended'] }))).toEqual([])
  })
})

describe('image files', () => {
  let space: Workspace
  afterEach(() => space?.cleanup())

  function check(json: Record<string, unknown> = manifestJson()) {
    space = workspace(json)
    const parsed = parseManifest(json)
    if (!parsed.ok) throw new Error(parsed.problems.join('; '))
    return { manifest: parsed.manifest, run: () => checkAssets(parsed.manifest, resolveAssetRoot(space.manifestFile, parsed.manifest)) }
  }

  it('resolves every case: four distinct files in nine slots', () => {
    const result = check().run()
    expect(result.problems).toEqual([])
    expect(result.cases.map((entry) => [entry.case.id, entry.person.slot, entry.garments.map((garment) => garment.slot)])).toEqual([
      ['case-001', 'person', ['garment 1']],
      ['case-002', 'person', ['garment 1', 'garment 2']],
      ['case-003', 'person', ['garment 1', 'garment 2', 'garment 3']],
    ])
    expect([result.distinctFiles, result.imageSlots]).toEqual([4, 9])
    expect(result.imageSetSha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('refuses a missing image, naming the case and the slot but not the path', () => {
    const { run } = check()
    rmSync(path.join(space.images, 'garment-shirt.webp'))
    const result = run()
    expect(result.problems).toEqual(['case-002: garment 2: image file is missing', 'case-003: garment 1: image file failed its check (see the first case that uses it)'])
    // Only the case whose every image passed is runnable; nothing is substituted for the missing file.
    expect(result.cases.map((entry) => entry.case.id)).toEqual(['case-001'])
  })

  it('refuses a file whose content is not the format its name says, and an empty file', () => {
    const { run } = check()
    writeFileSync(path.join(space.images, 'garment-jacket.png'), 'This is text, not a PNG.')
    writeFileSync(path.join(space.images, 'person.jpg'), '')
    expect(run().problems.slice(0, 2)).toEqual(['case-001: person: image file is empty', 'case-001: garment 1: unsupported image format: the file content is not PNG'])
  })

  it('refuses an asset root that does not exist, without looking for any image', () => {
    const { manifest } = check()
    expect(checkAssets(manifest, path.join(space.root, 'no-such-folder'))).toMatchObject({ problems: ['the asset root does not exist or is not a directory'], cases: [], imageSetSha256: '' })
  })

  it('gives a different image-set digest when one image changes', () => {
    const { run } = check()
    const before = run().imageSetSha256
    const file = path.join(space.images, 'garment-trousers.jpg')
    writeFileSync(file, Buffer.concat([readFileSync(file), Buffer.from([0])]))
    const after = run()
    expect(after.problems).toEqual([])
    expect(after.imageSetSha256).not.toBe(before)
  })

  it('hands the browser the very bytes whose hash was checked, under generic names, not a path to read again', () => {
    const { run } = check()
    const [, , outfit] = run().cases
    const loaded = loadVerifiedImages(outfit)
    if (!loaded.ok) throw new Error('expected verified images')
    const sha256 = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex')
    // The buffer that will be uploaded hashes to the digest that was checked (and, in a live run, authorized).
    expect(sha256(loaded.person.buffer)).toBe(outfit.person.sha256)
    expect(loaded.garments.map((upload) => sha256(upload.buffer))).toEqual(outfit.garments.map((image) => image.sha256))
    expect([loaded.person, ...loaded.garments].map((upload) => [upload.name, upload.mimeType])).toEqual([
      ['person.jpg', 'image/jpeg'],
      ['garment-1.webp', 'image/webp'],
      ['garment-2.jpg', 'image/jpeg'],
      ['garment-3.png', 'image/png'],
    ])

    // The file is replaced on disk after it was loaded: what is uploaded is still the verified buffer.
    const person = path.join(space.images, 'person.jpg')
    writeFileSync(person, readFileSync(path.join(space.images, 'garment-trousers.jpg')))
    expect(sha256(loaded.person.buffer)).toBe(outfit.person.sha256)
    expect(sha256(readFileSync(person))).not.toBe(outfit.person.sha256)
  })

  it('refuses the whole case when an image changed or disappeared after the batch was checked: nothing is partly uploaded', () => {
    const { run } = check()
    const [single, , outfit] = run().cases
    expect(loadVerifiedImages(single).ok).toBe(true)
    const jacket = path.join(space.images, 'garment-jacket.png')
    writeFileSync(jacket, Buffer.concat([readFileSync(jacket), Buffer.from([0])]))
    expect(loadVerifiedImages(single)).toEqual({ ok: false, slots: ['garment 1'] })
    rmSync(path.join(space.images, 'person.jpg'))
    expect(loadVerifiedImages(outfit)).toEqual({ ok: false, slots: ['person', 'garment 3'] })
  })

  it('takes the asset root from --asset-root when one is given', () => {
    const { manifest } = check()
    expect(resolveAssetRoot(space.manifestFile, manifest)).toBe(space.images)
    expect(resolveAssetRoot(space.manifestFile, manifest, space.output)).toBe(space.output)
  })
})
