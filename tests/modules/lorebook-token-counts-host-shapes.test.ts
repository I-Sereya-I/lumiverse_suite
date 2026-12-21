import { describe, expect, test } from 'bun:test'
import { createWorldBookEntryReader } from '../../src/modules/lorebook_token_counts/host-shapes'

/*
 * Fakes mirror the live core, copied from frontend/src/lib/spindle/frontend-domain-api.ts
 * and loader.ts (worldBooks.entries -> runtimeWorldBooksApi.listAllEntries):
 *   worldBooks.list()          -> WorldBook[]
 *   worldBooks.entries(bookId) -> WorldBookEntry[]   (a function, not an object)
 * The published typings (`entries.list(bookId, page)` -> `{ data, total }`) are the legacy shape.
 */

const ENTRY = {
  id: 'entry-1',
  uid: 'entry-1',
  world_book_id: 'book-1',
  content: 'lore text',
  revision: 1,
  updated_at: 1,
}

describe('lorebook token counts worldBooks entry reader', () => {
  test('live core: entries(bookId) is one call that resolves to the complete entry array', async () => {
    const calls: unknown[][] = []
    const read = createWorldBookEntryReader({
      async list() {
        return [{ id: 'book-1', name: 'Book' }]
      },
      async entries(...args: unknown[]) {
        calls.push(args)
        return [ENTRY]
      },
    })

    expect(await read?.('book-1')).toEqual([ENTRY])
    expect(calls).toEqual([['book-1']])
  })

  test('legacy typed surface: entries.list pages { data, total } until total rows are collected', async () => {
    const rows = Array.from({ length: 205 }, (_, index) => ({ ...ENTRY, id: `entry-${index}` }))
    const requests: Array<{ limit: number; offset: number }> = []
    const read = createWorldBookEntryReader({
      entries: {
        async list(_bookId: string, options: { limit: number; offset: number }) {
          requests.push(options)
          return { data: rows.slice(options.offset, options.offset + options.limit), total: rows.length }
        },
      },
    })

    expect(await read?.('book-1')).toHaveLength(205)
    expect(requests).toEqual([{ limit: 200, offset: 0 }, { limit: 200, offset: 200 }])
  })

  test('returns no reader when worldBooks or both entry shapes are missing', () => {
    expect(createWorldBookEntryReader(undefined)).toBeUndefined()
    expect(createWorldBookEntryReader(null)).toBeUndefined()
    expect(createWorldBookEntryReader([])).toBeUndefined()
    expect(createWorldBookEntryReader({ list: async () => [] })).toBeUndefined()
    expect(createWorldBookEntryReader({ entries: { get: async () => null } })).toBeUndefined()
  })

  test('rows in neither recognized form reject rather than resolving as an empty book', async () => {
    const read = createWorldBookEntryReader({ async entries() { return 'not rows' } })
    if (!read) throw new Error('expected a reader for a live entries function')

    await expect(read('book-1')).rejects.toThrow('LOREBOOK_TOKEN_COUNTS_ENTRY_ROWS_UNRECOGNIZED')
  })
})
