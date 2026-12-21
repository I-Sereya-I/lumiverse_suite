import { describe, expect, test } from 'bun:test'

import { classifyMutationError } from '../../src/modules/lorebook_workspace/suite/model'
import {
  createWorldBookRest,
  WorldBookRestError,
  WORLD_BOOK_API_BASE,
  type WorldBookFetch,
} from '../../src/modules/lorebook_workspace/suite/rest'

interface SeenRequest {
  readonly url: string
  readonly init: RequestInit | undefined
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function recordingFetch(respond: () => Response | Promise<Response>): { fetch: WorldBookFetch; requests: SeenRequest[] } {
  const requests: SeenRequest[] = []
  const fetch: WorldBookFetch = async (url, init) => {
    requests.push({ url, init })
    return respond()
  }
  return { fetch, requests }
}

function bodyOf(request: SeenRequest | undefined): unknown {
  return typeof request?.init?.body === 'string' ? JSON.parse(request.init.body) : undefined
}

async function failureOf(promise: Promise<unknown>): Promise<WorldBookRestError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof WorldBookRestError) return error
    throw error
  }
  throw new Error('expected the write to fail')
}

describe('lorebook workspace REST writes', () => {
  test('update sends a PUT to the entry route with the revision in the JSON body', async () => {
    const { fetch, requests } = recordingFetch(() => jsonResponse(200, { id: 'e 1', revision: 4 }))
    const rest = createWorldBookRest({ fetch })

    const result = await rest.updateEntry('book 1', 'e 1', { comment: 'New', expected_revision: 3 })

    expect(result).toEqual({ id: 'e 1', revision: 4 })
    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toBe(`${WORLD_BOOK_API_BASE}/world-books/book%201/entries/e%201`)
    expect(requests[0]?.init?.method).toBe('PUT')
    expect(requests[0]?.init?.credentials).toBe('include')
    expect(requests[0]?.init?.headers).toEqual({ Accept: 'application/json', 'Content-Type': 'application/json' })
    expect(bodyOf(requests[0])).toEqual({ comment: 'New', expected_revision: 3 })
  })

  test('create sends a POST to the book entries route and returns the created entry', async () => {
    const { fetch, requests } = recordingFetch(() => jsonResponse(201, { id: 'new-1', comment: 'Fresh' }))
    const rest = createWorldBookRest({ fetch })

    const result = await rest.createEntry('book-1', { comment: 'Fresh' })

    expect(result).toEqual({ id: 'new-1', comment: 'Fresh' })
    expect(requests[0]?.url).toBe(`${WORLD_BOOK_API_BASE}/world-books/book-1/entries`)
    expect(requests[0]?.init?.method).toBe('POST')
    expect(bodyOf(requests[0])).toEqual({ comment: 'Fresh' })
  })

  test('delete sends a DELETE without a body and resolves when the server answers', async () => {
    const { fetch, requests } = recordingFetch(() => jsonResponse(200, { success: true }))
    const rest = createWorldBookRest({ fetch })

    await rest.deleteEntry('book-1', 'e-1')

    expect(requests[0]?.url).toBe(`${WORLD_BOOK_API_BASE}/world-books/book-1/entries/e-1`)
    expect(requests[0]?.init?.method).toBe('DELETE')
    expect(requests[0]?.init?.body).toBeUndefined()
  })

  test('a 409 conflict surfaces the conflict code and classifies as a conflict', async () => {
    const { fetch } = recordingFetch(() => jsonResponse(409, {
      error: 'world_book_entry_conflict',
      code: 'WORLD_BOOK_ENTRY_CONFLICT',
      conflicts: [{ field: 'depth' }],
    }))
    const rest = createWorldBookRest({ fetch })

    const failure = await failureOf(rest.updateEntry('book-1', 'e-1', { depth: 2, expected_revision: 1 }))

    expect(failure.status).toBe(409)
    expect(failure.code).toBe('WORLD_BOOK_ENTRY_CONFLICT')
    expect(classifyMutationError(failure).kind).toBe('conflict')
  })

  test('a 428 malformed revision classifies as a precondition failure', async () => {
    const { fetch } = recordingFetch(() => jsonResponse(428, { error: 'bad revision', code: 'WORLD_BOOK_ENTRY_REVISION_INVALID' }))
    const rest = createWorldBookRest({ fetch })

    const failure = await failureOf(rest.updateEntry('book-1', 'e-1', { depth: 2, expected_revision: 0 }))

    expect(failure.status).toBe(428)
    expect(classifyMutationError(failure).kind).toBe('precondition')
  })

  test('a 404 reports that the entry is gone', async () => {
    const { fetch } = recordingFetch(() => jsonResponse(404, { error: 'Entry not found' }))
    const rest = createWorldBookRest({ fetch })

    const failure = await failureOf(rest.deleteEntry('book-1', 'missing'))

    expect(failure.status).toBe(404)
    expect(failure.message).toBe('That entry no longer exists.')
  })

  test('a 400 with a server message keeps that message', async () => {
    const { fetch } = recordingFetch(() => jsonResponse(400, { error: 'Comment is too long' }))
    const rest = createWorldBookRest({ fetch })

    const failure = await failureOf(rest.createEntry('book-1', {}))

    expect(failure.code).toBeUndefined()
    expect(classifyMutationError(failure)).toEqual({ kind: 'failed', message: 'Comment is too long' })
  })

  test('a non-JSON error body falls back to the HTTP status', async () => {
    const { fetch } = recordingFetch(() => new Response('<html>oops</html>', { status: 500 }))
    const rest = createWorldBookRest({ fetch })

    const failure = await failureOf(rest.createEntry('book-1', {}))

    expect(failure.status).toBe(500)
    expect(failure.message).toBe('The server refused the change (HTTP 500).')
  })

  test('a network failure reports status 0 with a reachability message', async () => {
    const rest = createWorldBookRest({
      fetch: async () => {
        throw new TypeError('Failed to fetch')
      },
    })

    const failure = await failureOf(rest.deleteEntry('book-1', 'e-1'))

    expect(failure.status).toBe(0)
    expect(failure.message).toBe('The server could not be reached.')
  })

  test('the default client reads globalThis.fetch at call time', async () => {
    const seen: string[] = []
    const original = globalThis.fetch
    globalThis.fetch = Object.assign(
      async (input: RequestInfo | URL) => {
        seen.push(String(input))
        return new Response(null, { status: 204 })
      },
      { preconnect: () => undefined },
    )
    try {
      await createWorldBookRest().deleteEntry('book-1', 'e-1')
    } finally {
      globalThis.fetch = original
    }

    expect(seen).toEqual([`${WORLD_BOOK_API_BASE}/world-books/book-1/entries/e-1`])
  })
})
