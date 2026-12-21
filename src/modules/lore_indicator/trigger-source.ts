import type { LoreActivationSummary } from './models'
import { isLoreHostCall, isLoreRecord, readAllRows, readRowPage, type LoreRecord } from './host-shapes'
import { triggerFactsFromEntry, type LoreTriggerEntryFacts, type LoreTriggerEntryLookup } from './trigger-inference'

/** Most recent messages read per activation. The live core caps `messages.getRecent` at this value. */
export const RECENT_MESSAGE_LIMIT = 200

/** Book and entry reads used by trigger inference, behind the host shape check. */
export interface LoreWorldBookReader {
  listBookIds(): Promise<string[]>
  readEntryRows(bookId: string): Promise<readonly unknown[]>
}

/**
 * Reads the host worldBooks API in either shape:
 * - live core: `list()` resolves to WorldBook[] and `entries(bookId)` to WorldBookEntry[];
 * - typed Spindle surface: `list()` resolves to `{ data, total }` and `entries.list(bookId)` pages.
 * Returns undefined when neither shape is present.
 */
export function createLoreWorldBookReader(value: unknown): LoreWorldBookReader | undefined {
  if (!isLoreRecord(value)) return undefined
  const list: unknown = value.list
  if (!isLoreHostCall(list)) return undefined

  const entries: unknown = value.entries
  const entriesCall = isLoreHostCall(entries) ? entries : undefined
  const entriesObject: LoreRecord | undefined = isLoreRecord(entries) ? entries : undefined
  const entriesPage = entriesObject && isLoreHostCall(entriesObject.list) ? entriesObject.list : undefined

  let readEntries: (bookId: string) => Promise<readonly unknown[]>
  if (entriesCall) {
    readEntries = async bookId => {
      const page = readRowPage(await entriesCall.call(value, bookId))
      if (!page) throw new Error('LORE_WORLD_BOOK_ROWS_UNRECOGNIZED')
      return page.rows
    }
  } else if (entriesObject && entriesPage) {
    readEntries = bookId => readAllRows(async options => entriesPage.call(entriesObject, bookId, options))
  } else {
    return undefined
  }

  return {
    async listBookIds() {
      const rows = await readAllRows(async options => list.call(value, options))
      return rows.flatMap(row => (isLoreRecord(row) && typeof row.id === 'string' && row.id.length > 0 ? [row.id] : []))
    },
    readEntryRows: readEntries,
  }
}

function indexEntries(rows: readonly unknown[]): Map<string, LoreTriggerEntryFacts> {
  const index = new Map<string, LoreTriggerEntryFacts>()
  for (const row of rows) {
    const facts = triggerFactsFromEntry(row)
    if (!facts || !isLoreRecord(row)) continue
    for (const key of [row.id, row.uid]) {
      if (typeof key === 'string' && key.length > 0 && !index.has(key)) index.set(key, facts)
    }
  }
  return index
}

/**
 * Looks up activated rows in the host worldBooks API. Results are cached per book
 * until `invalidate()` is called, which the renderer does on generation and lorebook
 * changes. A failed book load is not cached, so the next activation retries it.
 */
export function createLoreTriggerLookup(worldBooks: unknown): {
  readonly lookup: LoreTriggerEntryLookup
  invalidate(): void
} {
  const reader = createLoreWorldBookReader(worldBooks)
  let bookIds: Promise<string[]> | undefined
  const books = new Map<string, Promise<Map<string, LoreTriggerEntryFacts>>>()

  const loadBookIds = (): Promise<string[]> => {
    if (!reader) return Promise.resolve([])
    bookIds ??= reader.listBookIds().catch(error => {
      bookIds = undefined
      throw error
    })
    return bookIds
  }

  const loadBook = (bookId: string): Promise<Map<string, LoreTriggerEntryFacts>> => {
    let pending = books.get(bookId)
    if (!pending && reader) {
      pending = reader.readEntryRows(bookId)
        .then(indexEntries)
        .catch(error => {
          books.delete(bookId)
          throw error
        })
      books.set(bookId, pending)
    }
    return pending ?? Promise.resolve(new Map())
  }

  return {
    async lookup(entry: LoreActivationSummary) {
      const candidates = entry.bookId ? [entry.bookId] : await loadBookIds()
      for (const bookId of candidates) {
        const facts = (await loadBook(bookId)).get(entry.id)
        if (facts) return facts
      }
      return undefined
    },
    invalidate() {
      bookIds = undefined
      books.clear()
    },
  }
}

/**
 * Contents of the active chat's most recent messages, oldest first. The live core
 * exposes `messages.getRecent(limit)` (the active chat's store tail, no chat id), which
 * is preferred; the typed Spindle surface exposes `messages.list(chatId)`. Empty when
 * there is no chat or no messages API. A rejected read propagates to the caller.
 */
export async function loadRecentChatMessages(messages: unknown, chatId: string | null | undefined): Promise<string[]> {
  if (!chatId || !isLoreRecord(messages)) return []
  const getRecent: unknown = messages.getRecent
  const list: unknown = messages.list
  let rows: readonly unknown[] = []
  if (isLoreHostCall(getRecent)) {
    rows = readRowPage(await getRecent.call(messages, RECENT_MESSAGE_LIMIT))?.rows ?? []
  } else if (isLoreHostCall(list)) {
    rows = readRowPage(await list.call(messages, chatId))?.rows ?? []
  } else {
    return []
  }
  return rows
    .map(row => (isLoreRecord(row) && typeof row.content === 'string' ? row.content : ''))
    .filter(content => content.length > 0)
}
