import type { WorldBookEntryCreateDTO, WorldBookEntryUpdateDTO } from 'lumiverse-spindle-types'

import {
  isRecord,
  isRevision,
  parseWorkspaceBook,
  parseWorkspaceEntry,
  type WorkspaceBook,
  type WorkspaceEntry,
} from './model'
import { createWorldBookRest, WorldBookRestError, type WorldBookRest } from './rest'

/**
 * Host access for the suite lorebook renderer. Every host value arrives as `unknown`
 * and is narrowed with a guard before use.
 *
 * Reads go through the host's frontend `worldBooks` surface. Its real shape differs
 * from the published typings: `list()` resolves to the book array, and `entries(bookId)`
 * is a function that resolves to the entry array. A `{ data, total }` page with
 * `entries.list` is accepted too. Writes go through core's REST routes (see rest.ts),
 * because the frontend surface has no entry create, update or delete.
 */

const PAGE_SIZE = 200
const MAX_PAGES = 1000

interface HostWorldBooks {
  readonly list: () => unknown
  readonly entries?: unknown
}

function isHostWorldBooks(value: unknown): value is HostWorldBooks {
  return isRecord(value) && typeof value.list === 'function'
}

type EntriesFn = (bookId: string) => unknown

function isEntriesFn(value: unknown): value is EntriesFn {
  return typeof value === 'function'
}

interface PagedEntryList {
  readonly list: (bookId: string, options: { readonly limit: number; readonly offset: number }) => unknown
}

function isPagedEntryList(value: unknown): value is PagedEntryList {
  return isRecord(value) && typeof value.list === 'function'
}

interface TokenCounter {
  readonly countText: (text: string, options: { readonly modelSource: 'main' }) => unknown
}

function isTokenCounter(value: unknown): value is TokenCounter {
  return isRecord(value) && typeof value.countText === 'function'
}

interface RowPage {
  readonly rows: readonly unknown[]
  readonly total: number | undefined
}

/** A bare array, or the `{ data, total }` page shape some hosts return. */
function readRowPage(payload: unknown): RowPage | null {
  if (Array.isArray(payload)) return { rows: payload, total: undefined }
  if (isRecord(payload) && Array.isArray(payload.data)) {
    return { rows: payload.data, total: typeof payload.total === 'number' ? payload.total : undefined }
  }
  return null
}

function unexpected(what: string): Error {
  return new Error(`The host returned an unexpected ${what}.`)
}

function parseEntryRows(rows: readonly unknown[]): WorkspaceEntry[] {
  const entries: WorkspaceEntry[] = []
  for (const row of rows) {
    const entry = parseWorkspaceEntry(row)
    if (entry) entries.push(entry)
  }
  return entries
}

function requireEntry(payload: unknown): WorkspaceEntry {
  const entry = parseWorkspaceEntry(payload)
  if (!entry) throw unexpected('entry')
  return entry
}

export interface WorkspaceApiSource {
  /** The host `worldBooks` surface. Read as `unknown` and narrowed before use. */
  readonly worldBooks?: unknown
  /** The host `tokens` surface. Read as `unknown` and narrowed before use. */
  readonly tokens?: unknown
  /** REST client for entry writes. Defaults to core's routes; tests inject a double. */
  readonly rest?: WorldBookRest
}

export interface WorkspaceApi {
  readonly available: boolean
  listBooks(): Promise<WorkspaceBook[]>
  listEntries(bookId: string): Promise<WorkspaceEntry[]>
  createEntry(bookId: string, input: WorldBookEntryCreateDTO): Promise<WorkspaceEntry>
  /** Sends `expected_revision` when the entry carries a revision, so stale writes are refused. */
  updateEntry(entry: WorkspaceEntry, patch: WorldBookEntryUpdateDTO): Promise<WorkspaceEntry>
  /** Resolves true when the entry is gone afterwards, including when it was already gone. */
  deleteEntry(entry: WorkspaceEntry): Promise<boolean>
  countTokens(text: string): Promise<number>
}

export function createWorkspaceApi(source: WorkspaceApiSource): WorkspaceApi {
  const hostBooks: unknown = source.worldBooks
  const worldBooks = isHostWorldBooks(hostBooks) ? hostBooks : undefined
  const hostTokens: unknown = source.tokens
  const tokens = isTokenCounter(hostTokens) ? hostTokens : undefined
  const rest = source.rest ?? createWorldBookRest()

  const requireWorldBooks = (): HostWorldBooks => {
    if (!worldBooks) throw new Error('World books are not available in this host.')
    return worldBooks
  }

  const listBooks = async (): Promise<WorkspaceBook[]> => {
    const page = readRowPage(await requireWorldBooks().list())
    if (!page) throw unexpected('world book list')
    const books: WorkspaceBook[] = []
    for (const row of page.rows) {
      const book = parseWorkspaceBook(row)
      if (book) books.push(book)
    }
    return books
  }

  const listEntries = async (bookId: string): Promise<WorkspaceEntry[]> => {
    const host = requireWorldBooks()
    const entries = host.entries
    if (isEntriesFn(entries)) {
      const page = readRowPage(await entries.call(host, bookId))
      if (!page) throw unexpected('entry list')
      return parseEntryRows(page.rows)
    }
    if (isPagedEntryList(entries)) {
      const result: WorkspaceEntry[] = []
      let offset = 0
      for (let pageIndex = 0; pageIndex < MAX_PAGES; pageIndex += 1) {
        const page = readRowPage(await entries.list(bookId, { limit: PAGE_SIZE, offset }))
        if (!page) throw unexpected('entry list')
        result.push(...parseEntryRows(page.rows))
        offset += page.rows.length
        if (page.rows.length === 0) break
        if (page.total !== undefined && offset >= page.total) break
      }
      return result
    }
    throw new Error('Entries are not available in this host.')
  }

  return {
    available: worldBooks !== undefined,

    listBooks,

    listEntries,

    async createEntry(bookId, input) {
      return requireEntry(await rest.createEntry(bookId, input))
    },

    async updateEntry(entry, patch) {
      const input: WorldBookEntryUpdateDTO & { expected_revision?: number } = { ...patch }
      if (isRevision(entry.revision)) input.expected_revision = entry.revision
      return requireEntry(await rest.updateEntry(entry.world_book_id, entry.id, input))
    },

    async deleteEntry(entry) {
      try {
        await rest.deleteEntry(entry.world_book_id, entry.id)
        return true
      } catch (error) {
        // A 404 means the entry is already gone, which is the outcome a delete asks for.
        if (error instanceof WorldBookRestError && error.status === 404) return true
        throw error
      }
    },

    async countTokens(text) {
      if (!tokens) throw new Error('Token counting is not available in this host.')
      const result = await tokens.countText(text, { modelSource: 'main' })
      // The live host answers `{ token_count, char_count }`; the published types say `{ total_tokens }`.
      const count = isRecord(result) ? result.total_tokens ?? result.token_count : undefined
      if (typeof count !== 'number' || !Number.isFinite(count)) {
        throw unexpected('token count')
      }
      return count
    },
  }
}
