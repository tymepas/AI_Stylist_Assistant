/**
 * A request refused by the runtime text check, through the real API route and
 * the in-memory spend store (same semantics as the Lua scripts).
 *
 * The largest client input the route accepts stays within the bound (the
 * budget tests measure it), so the system prompt read from disk is enlarged
 * here to simulate an oversized prompt. Nothing is sent; fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'

jest.mock('server-only', () => ({}), { virtual: true })

const OVERSIZE = 'x'.repeat(4_000)
jest.mock('node:fs/promises', () => {
  const actual = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises')
  return {
    ...actual,
    readFile: (file: unknown, ...rest: unknown[]) => {
      const read = (actual.readFile as (...args: unknown[]) => Promise<string>)(file, ...rest)
      return String(file).endsWith('SYSTEM_PROMPT.md') ? read.then((text) => text + OVERSIZE) : read
    },
  }
})

import { POST } from '@/app/api/[[...path]]/route'
import { setSpendStoreForTesting } from '@/lib/spend/spendGuard'
import { estimateMaxCostMicroUsd, resolveModelConfig } from '@/lib/services/openai/modelConfig'
import { makePng } from '../helpers/fixtures'
import { installMemorySpendStore } from '../helpers/memorySpendStore'

const originalEnv = { ...process.env }

function analyze(garments = 1) {
  const form = new FormData()
  form.append('occasion', 'Office Work')
  form.append('photo', makePng())
  // Each garment image is a different file: the route refuses a repeated one before any reservation.
  for (let index = 0; index < garments; index += 1) form.append('garment', makePng(800, 800, `garment-${index + 1}.png`, 60 + index * 40))
  if (garments > 1) form.append('garmentMode', 'outfit_items')
  form.append('styleProfile', JSON.stringify({ preferredStyles: ['PRIVATE-ROUTE-MARKER'], favoriteColors: [], occasionPreferences: [] }))
  return POST(new Request('http://localhost/api/analyze', { method: 'POST', body: form }), { params: Promise.resolve({ path: ['analyze'] }) })
}

const logged = () => (['info', 'warn', 'error', 'debug', 'log'] as const).flatMap((method) => jest.mocked(console[method]).mock.calls.map((call) => String(call[0])))

beforeEach(() => {
  process.env = { ...originalEnv, NODE_ENV: 'production', ANALYSIS_MODE: 'openai', OPENAI_API_KEY: 'sk-test-fake-bound-route-0000', OPENAI_MODEL: 'gpt-6.1-terra' }
  for (const method of ['info', 'warn', 'error', 'debug', 'log'] as const) jest.spyOn(console, method).mockImplementation(() => undefined)
})

afterEach(() => {
  setSpendStoreForTesting(undefined)
  process.env = { ...originalEnv }
  jest.restoreAllMocks()
})

describe('a request over the text bound, through the route', () => {
  it('is refused before any call, and leaves no spend, no reservation and no concurrency lease behind', async () => {
    const store = await installMemorySpendStore()
    const fetchMock = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'))

    const response = await analyze()
    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({ error: 'server_error', message: 'The analysis service is not configured. Please try again later.' })
    expect(fetchMock).not.toHaveBeenCalled()

    // The reservation was made, then settled at zero: nothing was sent, so nothing can be billed.
    expect(store.reserveCalls).toHaveLength(1)
    expect(store.reserveCalls[0].amountMicroUsd).toBe(estimateMaxCostMicroUsd(resolveModelConfig('gpt-6.1-terra')!, 'analysis', 2))
    expect(store.settleCalls).toEqual([{ leaseId: store.reserveCalls[0].leaseId, actual: 0 }])
    expect(store.leases.size).toBe(0)
    expect(store.spentTotal()).toBe(0)
    expect(store.spentToday()).toBe(0)

    // Only the issue is logged: never the prompt or the user's input.
    const text = logged().join('\n')
    expect(text).toContain('"config_issue":"prompt_text_over_bound"')
    expect(text).not.toContain('PRIVATE-ROUTE-MARKER')
    expect(text).not.toContain(OVERSIZE.slice(0, 100))
    expect(text).not.toContain('Verdict AI')
    expect(text).not.toContain('sk-test-fake-bound-route-0000')
    expect(text).toContain('"event":"spend_settled"')
  })

  it('settles the larger reservation of a three-item outfit at zero as well', async () => {
    const store = await installMemorySpendStore()
    const fetchMock = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'))

    const response = await analyze(3)
    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({ error: 'server_error', message: 'The analysis service is not configured. Please try again later.' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(store.reserveCalls).toHaveLength(1)
    expect(store.reserveCalls[0].amountMicroUsd).toBe(estimateMaxCostMicroUsd(resolveModelConfig('gpt-6.1-terra')!, 'analysis', 4))
    expect(store.settleCalls).toEqual([{ leaseId: store.reserveCalls[0].leaseId, actual: 0 }])
    expect(store.leases.size).toBe(0)
    expect(store.spentTotal()).toBe(0)
    expect(store.spentToday()).toBe(0)
  })

  it('leaves the concurrency slots free, so the refused requests never block the next one', async () => {
    const store = await installMemorySpendStore()
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'))
    for (let attempt = 0; attempt < 3; attempt += 1) expect((await analyze()).status).toBe(500)
    expect(store.leases.size).toBe(0)
    expect(store.settleCalls.map((call) => call.actual)).toEqual([0, 0, 0])
  })
})
