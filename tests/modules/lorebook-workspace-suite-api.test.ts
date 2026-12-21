import { describe, expect, test } from 'bun:test'

import { createWorkspaceApi } from '../../src/modules/lorebook_workspace/suite/api'
import { classifyMutationError, type WorkspaceEntry } from '../../src/modules/lorebook_workspace/suite/model'
import { WorldBookRestError, type WorldBookRest } from '../../src/modules/lorebook_workspace/suite/rest'

function rawEntry(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    world_book_id: 'book-1',
    comment: id.toUpperCase(),
    key: ['alpha'],
    content: 'body',
    order_value: 100,
    depth: 4,
    priority: 10,
    position: 0,
    constant: false,
    vectorized: false,
    disabled: false,
    revision: 3,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  }
}

function entryFixture(overrides: Partial<WorkspaceEntry> = {}): WorkspaceEntry {
  return {
    id: 'a',
    world_book_id: 'book-1',
    comment: 'A',
    key: [],
    keysecondary: [],
    content: '',
    position: 0,
    depth: 4,
    role: 'system',
    order_value: 100,
    priority: 10,
    probability: 100,
    selective: false,
    selective_logic: 0,
    constant: false,
    vectorized: false,
    disabled: false,
    case_sensitive: false,
    match_whole_words: false,
    use_regex: false,
    prevent_recursion: false,
    exclude_recursion: false,
    created_at: 1,
    updated_at: 1,
    revision: 3,
    ...overrides,
  }
}

interface RestCall {
  readonly op: 'create' | 'update' | 'delete'
  readonly bookId: string
  readonly entryId?: string
  readonly input?: Record<string, unknown>
}

/** A REST double that records each write and can be told to fail. */
function restDouble(failure?: unknown) {
  const calls: RestCall[] = []
  const rest: WorldBookRest = {
    async createEntry(bookId, input) {
      calls.push({ op: 'create', bookId, input: { ...input } })
      if (failure) throw failure
      return rawEntry('new-1', { world_book_id: bookId, comment: input.comment ?? '' })
    },
    async updateEntry(bookId, entryId, input) {
      calls.push({ op: 'update', bookId, entryId, input: { ...input } })
      if (failure) throw failure
      return rawEntry(entryId, { ...input, revision: 4 })
    },
    async deleteEntry(bookId, entryId) {
      calls.push({ op: 'delete', bookId, entryId })
      if (failure) throw failure
    },
  }
  return { rest, calls }
}

describe('lorebook workspace host reads', () => {
  test('reads the real host shapes: list() is an array and entries(bookId) is a function', async () => {
    const host = {
      list: async () => [{ id: 'book-1', name: 'Book One' }, { id: 'book-2' }, { name: 'no id' }],
      async entries(bookId: string) {
        return [rawEntry('a', { world_book_id: bookId }), 'junk', { comment: 'no id' }]
      },
    }
    const api = createWorkspaceApi({ worldBooks: host, rest: restDouble().rest })

    expect(api.available).toBe(true)
    expect(await api.listBooks()).toEqual([
      { id: 'book-1', name: 'Book One' },
      { id: 'book-2', name: 'book-2' },
    ])
    const entries = await api.listEntries('book-1')
    expect(entries.map(entry => entry.id)).toEqual(['a'])
    expect(entries[0]?.world_book_id).toBe('book-1')
    expect(entries[0]?.revision).toBe(3)
  })

  test('calls entries(bookId) with the host as this', async () => {
    const host = {
      prefix: 'host',
      async list() { return [] },
      async entries(this: { prefix: string }, bookId: string) {
        return [rawEntry(`${this.prefix}-${bookId}`)]
      },
    }
    const api = createWorkspaceApi({ worldBooks: host, rest: restDouble().rest })

    expect((await api.listEntries('book-9')).map(entry => entry.id)).toEqual(['host-book-9'])
  })

  test('accepts a { data, total } book page', async () => {
    const api = createWorkspaceApi({
      worldBooks: {
        list: async () => ({ data: [{ id: 'book-1', name: 'One' }], total: 1 }),
        entries: async () => [],
      },
      rest: restDouble().rest,
    })

    expect(await api.listBooks()).toEqual([{ id: 'book-1', name: 'One' }])
  })

  test('falls back to the paged entries.list shape and stops at the reported total', async () => {
    const offsets: number[] = []
    const api = createWorkspaceApi({
      worldBooks: {
        list: async () => [],
        entries: {
          list: async (_bookId: string, options: { readonly limit: number; readonly offset: number }) => {
            offsets.push(options.offset)
            return { data: [rawEntry(`row-${options.offset}`)], total: 2 }
          },
        },
      },
      rest: restDouble().rest,
    })

    const entries = await api.listEntries('book-1')

    expect(entries.map(entry => entry.id)).toEqual(['row-0', 'row-1'])
    expect(offsets).toEqual([0, 1])
  })

  test('refuses unexpected payloads with a readable error instead of trusting them', async () => {
    const api = createWorkspaceApi({
      worldBooks: {
        list: async () => 'not a list',
        entries: async () => ({ unexpected: true }),
      },
      rest: restDouble().rest,
    })

    await expect(api.listBooks()).rejects.toThrow('The host returned an unexpected world book list.')
    await expect(api.listEntries('book-1')).rejects.toThrow('The host returned an unexpected entry list.')
  })

  test('reports the host as unavailable when worldBooks is missing or not a host surface', async () => {
    const missing = createWorkspaceApi({ worldBooks: undefined, rest: restDouble().rest })
    expect(missing.available).toBe(false)
    await expect(missing.listBooks()).rejects.toThrow('World books are not available in this host.')

    const notASurface = createWorkspaceApi({ worldBooks: { list: 'nope' }, rest: restDouble().rest })
    expect(notASurface.available).toBe(false)
    await expect(notASurface.listEntries('book-1')).rejects.toThrow('World books are not available in this host.')
  })

  test('counts tokens through tokens.countText and refuses a malformed count', async () => {
    const good = createWorkspaceApi({
      worldBooks: { list: async () => [], entries: async () => [] },
      tokens: { countText: async (text: string) => ({ total_tokens: text.length + 1 }) },
      rest: restDouble().rest,
    })
    expect(await good.countTokens('abc')).toBe(4)

    const bad = createWorkspaceApi({
      worldBooks: { list: async () => [], entries: async () => [] },
      tokens: { countText: async () => ({ total_tokens: 'many' }) },
      rest: restDouble().rest,
    })
    await expect(bad.countTokens('abc')).rejects.toThrow('The host returned an unexpected token count.')
  })

  test('accepts the live host token shape { token_count, char_count }', async () => {
    const live = createWorkspaceApi({
      worldBooks: { list: async () => [], entries: async () => [] },
      tokens: { countText: async () => ({ token_count: 103, char_count: 539 }) },
      rest: restDouble().rest,
    })
    expect(await live.countTokens('abc')).toBe(103)
  })
})

describe('lorebook workspace writes', () => {
  test('update sends only the patch plus expected_revision when the entry has a revision', async () => {
    const { rest, calls } = restDouble()
    const api = createWorkspaceApi({ worldBooks: undefined, rest })

    const updated = await api.updateEntry(entryFixture({ revision: 3 }), { comment: 'Renamed' })

    expect(calls).toEqual([{ op: 'update', bookId: 'book-1', entryId: 'a', input: { comment: 'Renamed', expected_revision: 3 } }])
    expect(updated.revision).toBe(4)
  })

  test('update omits expected_revision when the host did not report a revision', async () => {
    const { rest, calls } = restDouble()
    const api = createWorkspaceApi({ worldBooks: undefined, rest })

    await api.updateEntry(entryFixture({ revision: undefined }), { disabled: true })

    expect(calls[0]?.input).toEqual({ disabled: true })
  })

  test('a conflict from the server reaches the caller as a conflict', async () => {
    const { rest } = restDouble(new WorldBookRestError(409, 'WORLD_BOOK_ENTRY_CONFLICT', undefined))
    const api = createWorkspaceApi({ worldBooks: undefined, rest })

    let kind: string | undefined
    try {
      await api.updateEntry(entryFixture(), { depth: 2 })
    } catch (error) {
      kind = classifyMutationError(error).kind
    }

    expect(kind).toBe('conflict')
  })

  test('create posts the input and returns the parsed entry', async () => {
    const { rest, calls } = restDouble()
    const api = createWorkspaceApi({ worldBooks: undefined, rest })

    const created = await api.createEntry('book-1', { comment: 'Fresh' })

    expect(calls).toEqual([{ op: 'create', bookId: 'book-1', input: { comment: 'Fresh' } }])
    expect(created.id).toBe('new-1')
    expect(created.comment).toBe('Fresh')
  })

  test('create refuses a response that is not an entry', async () => {
    const rest: WorldBookRest = {
      createEntry: async () => ({ nope: true }),
      updateEntry: async () => ({}),
      deleteEntry: async () => undefined,
    }
    const api = createWorkspaceApi({ worldBooks: undefined, rest })

    await expect(api.createEntry('book-1', {})).rejects.toThrow('The host returned an unexpected entry.')
  })

  test('delete reports true when the entry is removed', async () => {
    const { rest, calls } = restDouble()
    const api = createWorkspaceApi({ worldBooks: undefined, rest })

    expect(await api.deleteEntry(entryFixture({ id: 'a' }))).toBe(true)
    expect(calls).toEqual([{ op: 'delete', bookId: 'book-1', entryId: 'a' }])
  })

  test('delete treats a 404 as already gone', async () => {
    const { rest } = restDouble(new WorldBookRestError(404, undefined, undefined))
    const api = createWorkspaceApi({ worldBooks: undefined, rest })

    expect(await api.deleteEntry(entryFixture())).toBe(true)
  })

  test('delete rethrows other failures', async () => {
    const { rest } = restDouble(new WorldBookRestError(500, undefined, undefined))
    const api = createWorkspaceApi({ worldBooks: undefined, rest })

    await expect(api.deleteEntry(entryFixture())).rejects.toThrow('The server refused the change (HTTP 500).')
  })
})
