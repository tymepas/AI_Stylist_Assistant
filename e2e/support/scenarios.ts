import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { GarmentMode } from '@/lib/constants/garmentModes'
import type { CompleteAnalysisResult, StyleProfile, UnableToAnalyzeResult } from '@/types/schema'

/**
 * A scenario is one file in e2e/fixtures/analysis-responses: what the user
 * submitted, and what `POST /api/analyze` answers for it. The tests fill in
 * the form from `request` and answer the request with `status` and `body`, so
 * the two always belong together.
 *
 * `fixture-contract.spec.ts` checks every successful body against the
 * application's own validation and assembly code. A fixture that no longer
 * matches the real response contract fails there.
 */
export interface ScenarioRequest {
  occasion: string
  garmentMode: GarmentMode
  /** How many garment photos are added: one for `single`, two or three otherwise. */
  garmentCount: number
  /** Whether a Style DNA profile is stored in the browser before the analysis. */
  styleDna: boolean
  /** The style preferences picked on the preferences step. */
  stylePreferences: StyleProfile
}

/** Which response contract a body follows. Older formats are kept to check that they still render. */
export type ScenarioFormat = 'analysis-output/4' | 'analysis-output/3' | 'analysis-output/1' | 'error'

export interface Scenario<Body = unknown> {
  name: string
  description: string
  format: ScenarioFormat
  request: ScenarioRequest
  status: number
  body: Body
}

const DIRECTORY = path.join(__dirname, '..', 'fixtures', 'analysis-responses')

function load<Body>(name: string): Scenario<Body> {
  return { name, ...JSON.parse(readFileSync(path.join(DIRECTORY, `${name}.json`), 'utf8')) }
}

/** Successful analyses (HTTP 200, status `complete`). */
export const COMPLETE_SCENARIOS = [
  'single-garment-full',
  'single-garment-clean',
  'single-garment-limited-flagged',
  'single-garment-evidence-warnings',
  'garment-views-differences',
  'garment-views-different-items',
  'outfit-items-contributions',
  'outfit-items-optional-blocks-unavailable',
  'legacy-analysis-output-3',
  'legacy-analysis-output-1',
] as const
export type CompleteScenarioName = (typeof COMPLETE_SCENARIOS)[number]

/** Error responses of the API (HTTP 4xx and 5xx). */
export const ERROR_SCENARIOS = [
  'error-missing-image',
  'error-invalid-occasion',
  'error-rate-limited',
  'error-service-unavailable',
  'error-model-invalid-response',
  'error-timeout',
  'error-internal',
] as const
export type ErrorScenarioName = (typeof ERROR_SCENARIOS)[number]

export function completeScenario(name: CompleteScenarioName): Scenario<CompleteAnalysisResult> {
  return load(name)
}

export function errorScenario(name: ErrorScenarioName): Scenario<{ error: string; message?: string }> {
  return load(name)
}

export function unableToAnalyzeScenario(): Scenario<UnableToAnalyzeResult> {
  return load('unable-to-analyze')
}
