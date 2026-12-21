import type { WorldBookEntryCreateDTO, WorldBookEntryUpdateDTO } from 'lumiverse-spindle-types'

/**
 * Module-local REST client for the entry writes the host's frontend API does not
 * expose. The frontend `worldBooks` surface is read-only for entries, so writes go
 * to core's own routes. This mirrors core's `frontend/src/api/world-books.ts` and
 * `frontend/src/api/client.ts`: the same `/api/v1` base, `credentials: 'include'`
 * and JSON bodies.
 *   POST   /world-books/:bookId/entries            create, 201 with the entry
 *   PUT    /world-books/:bookId/entries/:entryId   partial update; `expected_revision` in the body
 *   DELETE /world-books/:bookId/entries/:entryId   delete, `{ success: true }`
 * A stale update is refused with 409 `WORLD_BOOK_ENTRY_CONFLICT`, and a malformed
 * revision with 428 `WORLD_BOOK_ENTRY_REVISION_INVALID`.
 */

export const WORLD_BOOK_API_BASE = '/api/v1'
const REQUEST_TIMEOUT_MS = 30_000
const MAX_DETAIL_LENGTH = 160

export type WorldBookFetch = (input: string, init?: RequestInit) => Promise<Response>

/** A failed write. `status` is 0 when no HTTP response arrived (network failure or timeout). */
export class WorldBookRestError extends Error {
  readonly status: number
  readonly code: string | undefined
  readonly detail: string | undefined

  constructor(status: number, code: string | undefined, detail: string | undefined) {
    super(restMessage(status, code, detail))
    this.name = 'WorldBookRestError'
    this.status = status
    this.code = code
    this.detail = detail
  }
}

function restMessage(status: number, code: string | undefined, detail: string | undefined): string {
  if (code === 'WORLD_BOOK_ENTRY_CONFLICT') return 'WORLD_BOOK_ENTRY_CONFLICT: the entry changed since it was read.'
  if (code === 'WORLD_BOOK_ENTRY_REVISION_INVALID') return 'WORLD_BOOK_ENTRY_REVISION_INVALID: the entry revision is malformed.'
  if (status === 0) return 'The server could not be reached.'
  if (status === 404) return 'That entry no longer exists.'
  if (detail) return detail
  return `The server refused the change (HTTP ${status}).`
}

export interface WorldBookRest {
  /** Resolves with the raw payload. The caller parses it, so host-shaped data is checked in one place. */
  createEntry(bookId: string, input: WorldBookEntryCreateDTO): Promise<unknown>
  updateEntry(
    bookId: string,
    entryId: string,
    input: WorldBookEntryUpdateDTO & { readonly expected_revision?: number },
  ): Promise<unknown>
  deleteEntry(bookId: string, entryId: string): Promise<void>
}

export interface WorldBookRestOptions {
  /** Replaces `globalThis.fetch`. Read at call time, so a host or test can swap it after import. */
  readonly fetch?: WorldBookFetch
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorInfo(payload: unknown): { code: string | undefined; detail: string | undefined } {
  if (!isRecord(payload)) return { code: undefined, detail: undefined }
  const code = typeof payload.code === 'string'
    ? payload.code
    : payload.error === 'world_book_entry_conflict' ? 'WORLD_BOOK_ENTRY_CONFLICT' : undefined
  const text = typeof payload.error === 'string' ? payload.error.trim() : ''
  const detail = text && text !== code ? text.slice(0, MAX_DETAIL_LENGTH) : undefined
  return { code, detail }
}

async function readPayload(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return undefined
  }
}

async function send(
  fetchImpl: WorldBookFetch,
  method: 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetchImpl(`${WORLD_BOOK_API_BASE}${path}`, {
      method,
      headers: body === undefined
        ? { Accept: 'application/json' }
        : { Accept: 'application/json', 'Content-Type': 'application/json' },
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
    const payload = await readPayload(response)
    if (!response.ok) {
      const info = errorInfo(payload)
      throw new WorldBookRestError(response.status, info.code, info.detail)
    }
    return payload
  } catch (error) {
    if (error instanceof WorldBookRestError) throw error
    throw new WorldBookRestError(0, undefined, undefined)
  } finally {
    clearTimeout(timer)
  }
}

function bookPath(bookId: string): string {
  return `/world-books/${encodeURIComponent(bookId)}/entries`
}

export function createWorldBookRest(options: WorldBookRestOptions = {}): WorldBookRest {
  const fetchImpl: WorldBookFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
  return {
    createEntry(bookId, input) {
      return send(fetchImpl, 'POST', bookPath(bookId), input)
    },
    updateEntry(bookId, entryId, input) {
      return send(fetchImpl, 'PUT', `${bookPath(bookId)}/${encodeURIComponent(entryId)}`, input)
    },
    async deleteEntry(bookId, entryId) {
      await send(fetchImpl, 'DELETE', `${bookPath(bookId)}/${encodeURIComponent(entryId)}`)
    },
  }
}
