import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { CapturedExchange } from '@/browser-eval/checks'
import { MANIFEST_FORMAT, parseManifest, type EvalCase } from '@/browser-eval/manifest'

/**
 * Helpers for the browser evaluation runner's unit tests. Everything is
 * synthetic: the images are the end-to-end tests' drawings and the responses
 * are the end-to-end tests' fixtures, which `e2e/fixture-contract.spec.ts`
 * keeps equal to what the real server code builds.
 */

export const REPO_ROOT = process.cwd()
const E2E_IMAGES = path.join(REPO_ROOT, 'e2e', 'fixtures', 'images')
const E2E_RESPONSES = path.join(REPO_ROOT, 'e2e', 'fixtures', 'analysis-responses')

export const SYNTHETIC = { person: 'synthetic', garments: 'synthetic' } as const

/** A manifest of the three pilot cases over the synthetic drawings, as plain JSON that a test can change. */
export function manifestJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: MANIFEST_FORMAT,
    batch: 'unit-batch',
    assetRoot: 'images',
    defaults: { stylePreferences: ['Classic'], favoriteColors: ['Navy', 'Black', 'Beige'], source: { ...SYNTHETIC } },
    cases: [
      { id: 'case-001', person: 'person.jpg', garments: ['garment-jacket.png'], mode: 'single', occasion: 'Corporate Interview', comparisonGroup: 'pair' },
      { id: 'case-002', person: 'person.jpg', garments: ['garment-jacket.png', 'garment-shirt.webp'], mode: 'same_garment_views', occasion: 'Corporate Interview', comparisonGroup: 'pair' },
      { id: 'case-003', person: 'person.jpg', garments: ['garment-shirt.webp', 'garment-trousers.jpg', 'garment-jacket.png'], mode: 'outfit_items', occasion: 'Client Meeting' },
    ],
    ...overrides,
  }
}

/** The cases of `manifestJson`, parsed. Throws when the JSON is not a valid manifest. */
export function cases(overrides: Record<string, unknown> = {}): EvalCase[] {
  const parsed = parseManifest(manifestJson(overrides))
  if (!parsed.ok) throw new Error(parsed.problems.join('; '))
  return parsed.manifest.cases
}

export interface Workspace {
  /** Stands in for the repository root: holds `manifest.json` and `images/`. */
  root: string
  manifestFile: string
  images: string
  /** A directory outside `root`, for results. */
  output: string
  writeManifest: (json: Record<string, unknown>) => void
  cleanup: () => void
}

/** A temporary folder with the synthetic drawings and a manifest, removed by `cleanup`. */
export function workspace(json: Record<string, unknown> = manifestJson()): Workspace {
  const base = mkdtempSync(path.join(os.tmpdir(), 'verdict-browser-eval-test-'))
  const root = path.join(base, 'repo')
  const images = path.join(root, 'images')
  const output = path.join(base, 'output')
  mkdirSync(images, { recursive: true })
  mkdirSync(output)
  for (const name of ['person.jpg', 'garment-jacket.png', 'garment-shirt.webp', 'garment-trousers.jpg']) copyFileSync(path.join(E2E_IMAGES, name), path.join(images, name))
  const manifestFile = path.join(root, 'manifest.json')
  const writeManifest = (value: Record<string, unknown>) => writeFileSync(manifestFile, JSON.stringify(value, null, 2))
  writeManifest(json)
  return { root, manifestFile, images, output, writeManifest, cleanup: () => rmSync(base, { recursive: true, force: true }) }
}

export interface ResponseFixture {
  request: { occasion: string; garmentMode: EvalCase['mode']; garmentCount: number }
  status: number
  body: Record<string, unknown>
}

export function responseFixture(name: string): ResponseFixture {
  return JSON.parse(readFileSync(path.join(E2E_RESPONSES, `${name}.json`), 'utf8')) as ResponseFixture
}

/** What the runner captures when the browser sends exactly the case and the API answers with `body`. */
export function exchangeFor(entry: EvalCase, body: unknown, options: { status?: number; analysisMode?: string | null; scoringVersion?: string | null } = {}): CapturedExchange {
  return {
    analyzeRequests: 1,
    blockedAnalyzeRequests: 0,
    blockedApiRequests: [],
    blockedExternalRequests: 0,
    request: {
      fields: {
        occasion: entry.occasion,
        garmentMode: entry.mode,
        styleProfile: JSON.stringify({ preferredStyles: entry.stylePreferences, favoriteColors: entry.favoriteColors, occasionPreferences: [] }),
      },
      files: [{ field: 'photo', bytes: 1000 }, ...entry.garments.map(() => ({ field: 'garment', bytes: 1000 }))],
    },
    response: {
      status: options.status ?? 200,
      analysisMode: options.analysisMode === undefined ? 'mock' : options.analysisMode,
      scoringVersion: options.scoringVersion === undefined ? 'verdict-score/2' : options.scoringVersion,
      requestId: 'test-request-id',
      body,
    },
  }
}
