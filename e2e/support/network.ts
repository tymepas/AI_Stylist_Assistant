import type { BrowserContext, Request, Route } from '@playwright/test'

/**
 * Network policy for every browser test. It fails closed.
 *
 * - Pages, scripts and styles from the app's own origin load normally.
 * - A request to `/api/**` is answered only by a mock a test registered. With
 *   no mock it is aborted and recorded, and the test then fails. No browser
 *   test can reach the real API route, so none can start a model call.
 * - A request to any other host is aborted and recorded, with one exception:
 *   the decorative photos on the landing page are answered with a local
 *   one-pixel image, so no test depends on the internet.
 * - A WebSocket to any other host is closed and recorded. The app's own
 *   WebSocket (the dev server's hot-reload channel) is left alone.
 *
 * network-policy.spec.ts tests this policy itself.
 */

/** Hosts that only serve decorative images. They get a local placeholder instead of a real request. */
const STUBBED_IMAGE_HOSTS = new Set(['images.unsplash.com'])

/** A 1x1 transparent PNG. */
const PLACEHOLDER_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
)

export interface UploadedFilePart {
  /** The form field, for example `photo` or `garment`. */
  field: string
  filename: string
  contentType: string
  bytes: Buffer
}

/** One multipart request as the API would receive it. */
export interface CapturedUpload {
  fields: Record<string, string>
  files: UploadedFilePart[]
}

export type MockReply =
  | { status: number; json: unknown; headers?: Record<string, string> }
  | { status: number; text: string; contentType?: string }
  | { abort: true }

/** A registered mock for one API endpoint, with what the browser sent to it. */
export class EndpointMock {
  readonly uploads: CapturedUpload[] = []
  private gate: Promise<void> | null = null
  private openGate: (() => void) | null = null

  constructor(private readonly reply: MockReply, hold: boolean) {
    if (hold) this.gate = new Promise((resolve) => { this.openGate = resolve })
  }

  /** How many requests reached this endpoint. */
  get callCount(): number {
    return this.uploads.length
  }

  /** Sends the held response. Only for a mock created with `{ hold: true }`. */
  release(): void {
    this.openGate?.()
  }

  async handle(route: Route): Promise<void> {
    this.uploads.push(parseMultipart(route.request()))
    if (this.gate) await this.gate
    const reply = this.reply
    if ('abort' in reply) return route.abort('failed')
    if ('json' in reply) return route.fulfill({ status: reply.status, json: reply.json, headers: reply.headers })
    return route.fulfill({ status: reply.status, body: reply.text, contentType: reply.contentType ?? 'text/plain' })
  }
}

export class NetworkGuard {
  /** Requests that were blocked because nothing allowed them. Must be empty when a test ends. */
  readonly blocked: string[] = []
  private readonly mocks = new Map<string, EndpointMock>()
  private readonly appOrigin: string

  constructor(baseURL: string) {
    this.appOrigin = new URL(baseURL).origin
  }

  async install(context: BrowserContext): Promise<void> {
    await context.route('**/*', (route) => this.decide(route))
    // `route` does not see WebSockets, so they get their own rule.
    const appHost = new URL(this.appOrigin).host
    await context.routeWebSocket(
      (url) => url.host !== appHost,
      (socket) => {
        const url = new URL(socket.url())
        this.blocked.push(`WEBSOCKET ${url.origin}${url.pathname} (external host)`)
        void socket.close({ code: 1008, reason: 'Blocked by the end-to-end test network policy' })
      }
    )
  }

  /**
   * Answers `method path` (for example `POST /api/analyze`) with a fixed reply.
   * With `hold`, the response is kept back until `release()` is called, so a
   * test can look at the loading state without sleeping.
   */
  mock(method: 'GET' | 'POST', path: string, reply: MockReply, options: { hold?: boolean } = {}): EndpointMock {
    if (!path.startsWith('/api/')) throw new Error(`Only /api/ paths are mocked, got ${path}`)
    const mock = new EndpointMock(reply, options.hold === true)
    this.mocks.set(`${method} ${path}`, mock)
    return mock
  }

  private async decide(route: Route): Promise<void> {
    const request = route.request()
    const url = new URL(request.url())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return route.continue()

    if (url.origin !== this.appOrigin) {
      if (STUBBED_IMAGE_HOSTS.has(url.hostname) && request.resourceType() === 'image') {
        return route.fulfill({ status: 200, contentType: 'image/png', body: PLACEHOLDER_PNG })
      }
      this.blocked.push(`${request.method()} ${url.origin}${url.pathname} (external host)`)
      return route.abort('blockedbyclient')
    }

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const mock = this.mocks.get(`${request.method()} ${url.pathname}`)
      if (!mock) {
        this.blocked.push(`${request.method()} ${url.pathname} (no mock registered)`)
        return route.abort('blockedbyclient')
      }
      return mock.handle(route)
    }

    return route.continue()
  }
}

/**
 * Splits a multipart/form-data body into its text fields and files. Enough for
 * what the app sends (no nested parts, no encoded headers); not a general parser.
 */
export function parseMultipart(request: Request): CapturedUpload {
  const upload: CapturedUpload = { fields: {}, files: [] }
  const body = request.postDataBuffer()
  const boundary = /boundary=(.+)$/.exec(request.headers()['content-type'] ?? '')?.[1]
  if (!body || !boundary) return upload

  const delimiter = Buffer.from(`--${boundary}`)
  let start = body.indexOf(delimiter)
  while (start !== -1) {
    const end = body.indexOf(delimiter, start + delimiter.length)
    if (end === -1) break
    // Between two delimiters: CRLF, the part's headers, a blank line, the content, CRLF.
    const part = body.subarray(start + delimiter.length + 2, end - 2)
    const headerEnd = part.indexOf('\r\n\r\n')
    if (headerEnd !== -1) {
      const headers = part.subarray(0, headerEnd).toString('utf8')
      const content = part.subarray(headerEnd + 4)
      const field = /name="([^"]*)"/.exec(headers)?.[1]
      const filename = /filename="([^"]*)"/.exec(headers)?.[1]
      if (field !== undefined && filename !== undefined) {
        upload.files.push({ field, filename, contentType: /content-type:\s*(.+)/i.exec(headers)?.[1]?.trim() ?? '', bytes: Buffer.from(content) })
      } else if (field !== undefined) {
        upload.fields[field] = content.toString('utf8')
      }
    }
    start = end
  }
  return upload
}
