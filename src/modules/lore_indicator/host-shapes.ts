/**
 * Runtime readers for the host shapes the lore indicator consumes. The published
 * Spindle typings and the live frontend disagree on several members: the live
 * `worldBooks.list()` returns a plain array while the typings say `{ data, total }`,
 * `worldBooks.entries` is a function live but an object with `list()` in the typings,
 * and `messages.getRecent(limit)` exists live where the typings offer `list(chatId)`.
 * Host values therefore enter as `unknown` and are narrowed here before any use.
 */

export type LoreRecord = Readonly<Record<string, unknown>>
export type LoreHostCall = (...args: unknown[]) => unknown

export function isLoreRecord(value: unknown): value is LoreRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isLoreHostCall(value: unknown): value is LoreHostCall {
  return typeof value === 'function'
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value)
}

/** Rows from one list-style host result: a complete array, or one page of `{ data, total }`. */
export interface LoreRowPage {
  readonly rows: readonly unknown[]
  /** Total row count when the host reported one; null for a complete array. */
  readonly total: number | null
}

export function readRowPage(value: unknown): LoreRowPage | undefined {
  if (isUnknownArray(value)) return { rows: value, total: null }
  if (isLoreRecord(value) && isUnknownArray(value.data)) {
    return { rows: value.data, total: typeof value.total === 'number' ? value.total : null }
  }
  return undefined
}

const PAGE_SIZE = 200
const MAX_PAGES = 50

/**
 * Reads every row of a list-style host call. A complete array (live core) is read in
 * one call; a paged `{ data, total }` envelope (typed Spindle surface) is walked until
 * `total` rows are collected.
 */
export async function readAllRows(
  fetchPage: (options: { limit: number; offset: number }) => Promise<unknown>,
): Promise<unknown[]> {
  const rows: unknown[] = []
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = readRowPage(await fetchPage({ limit: PAGE_SIZE, offset: rows.length }))
    if (!result) throw new Error('LORE_HOST_ROWS_UNRECOGNIZED')
    rows.push(...result.rows)
    if (result.total === null || result.rows.length === 0 || rows.length >= result.total) break
  }
  return rows
}

/** Activation rows from the host state selector `worldInfo.activated`, or undefined when the state API is missing, throws, or returns a non-array. */
export function readHostActivatedRows(state: unknown): readonly unknown[] | undefined {
  if (!isLoreRecord(state)) return undefined
  const get: unknown = state.get
  if (!isLoreHostCall(get)) return undefined
  try {
    const rows: unknown = get.call(state, 'worldInfo.activated')
    return isUnknownArray(rows) ? rows : undefined
  } catch {
    return undefined
  }
}
