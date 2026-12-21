import { describe, expect, test } from 'bun:test'

import {
  HomepageApiError,
  buildHomepageQuery,
  createHomepageLibraryApi,
  homepageChatName,
  isHomepageAbortError,
} from '../../src/modules/homepage_library/api'
import type { HomepageSummaryParams } from '../../src/modules/homepage_library/suite-model'

interface RecordedCall {
  readonly url: string
  readonly init: RequestInit
}

function recordingFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: RecordedCall[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const recorded = { url, init: init ?? {} }
    calls.push(recorded)
    return respond(url, recorded.init)
  }) as unknown as typeof fetch
  return { calls, fetch: fetchImpl }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** Rejects with the signal's own reason when aborted, the way a real fetch does. */
const abortableFetch = ((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
  init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
})) as unknown as typeof fetch

describe('homepage library REST helpers', () => {
  test('lists summaries with the query string, the session cookie and a JSON accept header', async () => {
    const { calls, fetch } = recordingFetch(() => json({ data: [], total: 0, limit: 60, offset: 0 }))
    const api = createHomepageLibraryApi({ fetch })
    const params: HomepageSummaryParams = { limit: 60, offset: 0, search: 'ana', tags: undefined, filter: 'all' }

    await api.listSummaries(params)

    expect(calls[0]?.url).toBe('/api/v1/characters/summary?limit=60&offset=0&search=ana&filter=all')
    expect(calls[0]?.init.credentials).toBe('include')
    expect(calls[0]?.init.method).toBe('GET')
    const headers = calls[0]?.init.headers as Record<string, string>
    expect(headers.Accept).toBe('application/json')
    expect(headers['Content-Type']).toBeUndefined()
  })

  test('lists tags from the tags route', async () => {
    const { calls, fetch } = recordingFetch(() => json([{ tag: 'fantasy', count: 2 }]))
    const tags = await createHomepageLibraryApi({ fetch }).listTags()
    expect(calls[0]?.url).toBe('/api/v1/characters/tags')
    expect(tags).toEqual([{ tag: 'fantasy', count: 2 }])
  })

  test('encodes the character id in the preview route', async () => {
    const { calls, fetch } = recordingFetch(() => json({}))
    await createHomepageLibraryApi({ fetch }).getPreview('a/b c')
    expect(calls[0]?.url).toBe('/api/v1/characters/a%2Fb%20c/homepage-preview')
  })

  test('posts a chat with the trimmed name and falls back to the timestamped default', async () => {
    const now = () => new Date(2026, 9, 17, 12, 30, 0)
    const { calls, fetch } = recordingFetch(() => json({ id: 'chat-1' }))
    const api = createHomepageLibraryApi({ fetch, now })

    await api.createChat('c1', '  Named  ')
    expect(calls[0]?.url).toBe('/api/v1/chats')
    expect(calls[0]?.init.method).toBe('POST')
    expect((calls[0]?.init.headers as Record<string, string>)['Content-Type']).toBe('application/json')
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ character_id: 'c1', name: 'Named' })

    await api.createChat('c1', '   ')
    expect(JSON.parse(String(calls[1]?.init.body))).toEqual({ character_id: 'c1', name: homepageChatName(now()) })
  })

  test('turns an HTTP error into a HomepageApiError carrying the server message', async () => {
    const { fetch } = recordingFetch(() => json({ error: 'Character not found' }, 404))
    const error = await createHomepageLibraryApi({ fetch }).getPreview('missing').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(HomepageApiError)
    expect((error as HomepageApiError).status).toBe(404)
    expect((error as HomepageApiError).message).toBe('Character not found')
  })

  test('falls back to the status line when the error body is not JSON', async () => {
    const { fetch } = recordingFetch(() => new Response('<html>oops</html>', { status: 500 }))
    const error = await createHomepageLibraryApi({ fetch }).listTags().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(HomepageApiError)
    expect((error as HomepageApiError).status).toBe(500)
    expect((error as HomepageApiError).message).toMatch(/^500/)
  })

  test('treats a 204 response as an empty result', async () => {
    const { fetch } = recordingFetch(() => new Response(null, { status: 204 }))
    expect(await createHomepageLibraryApi({ fetch }).listTags()).toBeUndefined()
  })

  test('times out a hung request as a status 0 HomepageApiError', async () => {
    const api = createHomepageLibraryApi({ fetch: abortableFetch, timeoutMs: 5 })
    const error = await api.listTags().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(HomepageApiError)
    expect((error as HomepageApiError).status).toBe(0)
    expect((error as HomepageApiError).message).toMatch(/timed out/)
  })

  test('rethrows a caller abort as an abort error rather than an API error', async () => {
    const controller = new AbortController()
    const api = createHomepageLibraryApi({ fetch: abortableFetch, timeoutMs: 0 })
    const pending = api.listSummaries({}, controller.signal).catch((caught: unknown) => caught)
    controller.abort()
    const error = await pending
    expect(isHomepageAbortError(error)).toBe(true)
    expect(error).not.toBeInstanceOf(HomepageApiError)
  })

  test('buildHomepageQuery skips undefined and null and encodes the rest', () => {
    expect(buildHomepageQuery({ a: 1, b: undefined, c: null, d: 'x y', e: false })).toBe('?a=1&d=x+y&e=false')
    expect(buildHomepageQuery({})).toBe('')
  })

  test('homepageChatName produces a non-empty timestamp', () => {
    expect(homepageChatName(new Date(2026, 9, 17, 12, 30))).toMatch(/2026/)
  })
})
