/**
 * Runtime reader for the worldBooks entry shapes this module consumes. The live core
 * exposes `worldBooks.entries(bookId)` as a function resolving to WorldBookEntry[]; the
 * published Spindle typings describe `worldBooks.entries.list(bookId, { limit, offset })`
 * resolving to `{ data, total }`. Host values enter as `unknown` and are narrowed here
 * before any use, so no host value is cast.
 */

type HostRecord = Readonly<Record<string, unknown>>
type HostCall = (...args: unknown[]) => unknown

const PAGE_SIZE = 200
const MAX_PAGES = 50

function isHostRecord(value: unknown): value is HostRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isHostCall(value: unknown): value is HostCall {
  return typeof value === 'function'
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value)
}

interface RowPage {
  readonly rows: readonly unknown[]
  /** Total row count when the host reported one; null for a complete array. */
  readonly total: number | null
}

/** Rows from one host result: a complete array (live core) or one page of `{ data, total }` (typed surface). */
function readRowPage(value: unknown): RowPage | undefined {
  if (isUnknownArray(value)) return { rows: value, total: null }
  if (isHostRecord(value) && isUnknownArray(value.data)) {
    return { rows: value.data, total: typeof value.total === 'number' ? value.total : null }
  }
  return undefined
}

async function readPagedRows(
  fetchPage: (options: { limit: number; offset: number }) => unknown,
): Promise<unknown[]> {
  const rows: unknown[] = []
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = readRowPage(await fetchPage({ limit: PAGE_SIZE, offset: rows.length }))
    if (!result) throw new Error('LOREBOOK_TOKEN_COUNTS_ENTRY_ROWS_UNRECOGNIZED')
    rows.push(...result.rows)
    if (result.total === null || result.rows.length === 0 || rows.length >= result.total) break
  }
  return rows
}

export type WorldBookEntryReader = (bookId: string) => Promise<readonly unknown[]>

/**
 * Entry reader for the host `worldBooks` value, or undefined when neither shape is present:
 * - live core: `entries(bookId)` is one call resolving to a complete entry array;
 * - typed Spindle surface: `entries.list(bookId, { limit, offset })` is walked page by page.
 * Rejects when the host answers with rows in neither recognized form.
 */
export function createWorldBookEntryReader(worldBooks: unknown): WorldBookEntryReader | undefined {
  if (!isHostRecord(worldBooks)) return undefined
  const entries: unknown = worldBooks.entries

  const liveEntries = isHostCall(entries) ? entries : undefined
  if (liveEntries) {
    return async bookId => {
      const page = readRowPage(await liveEntries.call(worldBooks, bookId))
      if (!page) throw new Error('LOREBOOK_TOKEN_COUNTS_ENTRY_ROWS_UNRECOGNIZED')
      return page.rows
    }
  }

  const typedEntries = isHostRecord(entries) ? entries : undefined
  const typedList = typedEntries && isHostCall(typedEntries.list) ? typedEntries.list : undefined
  if (typedEntries && typedList) {
    return bookId => readPagedRows(options => typedList.call(typedEntries, bookId, options))
  }

  return undefined
}
