import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_TRIGGER_SCAN_DEPTH,
  inferLoreTrigger,
  keyMatchesText,
  resolveUnknownTriggers,
  scanWindow,
  triggerFactsFromEntry,
  type LoreTriggerEntryFacts,
} from '../../src/modules/lore_indicator/trigger-inference'
import { createLoreTriggerLookup, loadRecentChatMessages } from '../../src/modules/lore_indicator/trigger-source'
import { bookIconSvg, triggerIconSvg } from '../../src/modules/lore_indicator/icons'
import type { LoreActivationSummary } from '../../src/modules/lore_indicator/models'

function facts(overrides: Partial<LoreTriggerEntryFacts> = {}): LoreTriggerEntryFacts {
  return {
    constant: false,
    sticky: 0,
    key: [],
    keysecondary: [],
    selective: false,
    selective_logic: 0,
    case_sensitive: false,
    match_whole_words: false,
    use_regex: false,
    scan_depth: null,
    ...overrides,
  }
}

const ROW: LoreActivationSummary = {
  id: 'entry-1',
  label: 'Moon lore',
  bookId: 'book-a',
  activationOrder: 0,
  firstTriggeredForBook: true,
  provenance: { origin: 'unknown' },
}

const MOON_MESSAGE = 'The moon rose over the hills.'

describe('trigger inference', () => {
  test('a constant entry is inferred as constant regardless of chat text', () => {
    expect(inferLoreTrigger({ entry: facts({ constant: true, key: ['zebra'] }), recentMessages: [MOON_MESSAGE] })).toEqual({ origin: 'constant' })
  })

  test('a primary key found in recent chat infers keyword with the matched keys', () => {
    const provenance = inferLoreTrigger({ entry: facts({ key: ['moon', 'sun'] }), recentMessages: [MOON_MESSAGE] })
    expect(provenance).toEqual({ origin: 'keyword', activationPass: 0, matchedPrimaryKeys: ['moon'], matchedSecondaryKeys: [] })
  })

  test('keyword matching is case-insensitive unless the entry is case-sensitive', () => {
    const insensitive = inferLoreTrigger({ entry: facts({ key: ['MOON'] }), recentMessages: [MOON_MESSAGE] })
    const sensitive = inferLoreTrigger({ entry: facts({ key: ['MOON'], case_sensitive: true }), recentMessages: [MOON_MESSAGE] })
    expect(insensitive.origin).toBe('keyword')
    expect(sensitive).toEqual({ origin: 'keyword', activationPass: 0, matchedPrimaryKeys: [], matchedSecondaryKeys: [] })
  })

  test('whole-word matching rejects a key inside a longer word and accepts it at word edges', () => {
    const options = { caseSensitive: false, wholeWords: true, regex: false }
    expect(keyMatchesText('cat', 'a bobcat sat', options)).toBe(false)
    expect(keyMatchesText('cat', 'a cat sat', options)).toBe(true)
    expect(keyMatchesText('cat', 'a bobcat, a cat.', { ...options, wholeWords: false })).toBe(true)
  })

  test('regex keys match as regular expressions and invalid patterns never match', () => {
    const regex = { caseSensitive: false, wholeWords: false, regex: true }
    expect(keyMatchesText('mo+n', MOON_MESSAGE, regex)).toBe(true)
    expect(keyMatchesText('(unclosed', MOON_MESSAGE, regex)).toBe(false)
  })

  test('keys only count inside the entry scan depth', () => {
    const messages = ['old moon', 'new sky']
    const depthOne = inferLoreTrigger({ entry: facts({ key: ['moon'], scan_depth: 1, sticky: 1 }), recentMessages: messages })
    const depthTwo = inferLoreTrigger({ entry: facts({ key: ['moon'], scan_depth: 2, sticky: 1 }), recentMessages: messages })
    expect(depthOne).toEqual({ origin: 'sticky' })
    expect(depthTwo).toEqual({ origin: 'keyword', activationPass: 0, matchedPrimaryKeys: ['moon'], matchedSecondaryKeys: [] })
  })

  test('an entry without a scan depth scans the default window of recent messages', () => {
    const older = ['old moon', ...Array.from({ length: DEFAULT_TRIGGER_SCAN_DEPTH }, (_, index) => `filler ${index}`)]
    expect(scanWindow(older, null)).toHaveLength(DEFAULT_TRIGGER_SCAN_DEPTH)
    const entry = facts({ key: ['moon'], sticky: 1 })
    expect(inferLoreTrigger({ entry, recentMessages: older })).toEqual({ origin: 'sticky' })
    expect(inferLoreTrigger({ entry, recentMessages: ['old moon'] }).origin).toBe('keyword')
  })

  test('selective AND requires every secondary key to match', () => {
    const entry = facts({ key: ['moon'], keysecondary: ['sky', 'hills'], selective: true, selective_logic: 0, sticky: 1 })
    expect(inferLoreTrigger({ entry, recentMessages: ['moon over the sky'] })).toEqual({ origin: 'sticky' })
    expect(inferLoreTrigger({ entry, recentMessages: ['moon over the sky and hills'] })).toEqual({
      origin: 'keyword',
      activationPass: 0,
      matchedPrimaryKeys: ['moon'],
      matchedSecondaryKeys: ['sky', 'hills'],
    })
  })

  test('selective NOT, OR and NOT ALL follow the matcher semantics', () => {
    const notAny = facts({ key: ['moon'], keysecondary: ['sun'], selective: true, selective_logic: 1, sticky: 1 })
    expect(inferLoreTrigger({ entry: notAny, recentMessages: ['moon and sun'] })).toEqual({ origin: 'sticky' })
    expect(inferLoreTrigger({ entry: notAny, recentMessages: ['moon alone'] }).origin).toBe('keyword')
    const orAny = facts({ key: ['moon'], keysecondary: ['sun', 'stars'], selective: true, selective_logic: 2, sticky: 1 })
    expect(inferLoreTrigger({ entry: orAny, recentMessages: ['moon and stars'] })).toMatchObject({ origin: 'keyword', matchedPrimaryKeys: ['moon'] })
    expect(inferLoreTrigger({ entry: orAny, recentMessages: ['moon alone'] })).toEqual({ origin: 'sticky' })
    const notAll = facts({ key: ['moon'], keysecondary: ['sun', 'stars'], selective: true, selective_logic: 3, sticky: 1 })
    expect(inferLoreTrigger({ entry: notAll, recentMessages: ['moon and sun and stars'] })).toEqual({ origin: 'sticky' })
    expect(inferLoreTrigger({ entry: notAll, recentMessages: ['moon and sun'] })).toMatchObject({ origin: 'keyword', matchedPrimaryKeys: ['moon'] })
  })

  test('without a keyword match, a sticky entry infers sticky', () => {
    expect(inferLoreTrigger({ entry: facts({ key: ['zebra'], sticky: 2 }), recentMessages: [MOON_MESSAGE] })).toEqual({ origin: 'sticky' })
  })

  test('without a keyword match and without sticky, the row falls back to keyword', () => {
    expect(inferLoreTrigger({ entry: facts({ key: ['zebra'] }), recentMessages: [MOON_MESSAGE] })).toEqual({
      origin: 'keyword',
      activationPass: 0,
      matchedPrimaryKeys: [],
      matchedSecondaryKeys: [],
    })
  })

  test('triggerFactsFromEntry reads only inference fields and rejects malformed keys', () => {
    expect(triggerFactsFromEntry({ key: ['moon'], constant: true, sticky: 3, scan_depth: 4, content: 'secret' })).toEqual({
      constant: true,
      sticky: 3,
      key: ['moon'],
      keysecondary: [],
      selective: false,
      selective_logic: 0,
      case_sensitive: false,
      match_whole_words: false,
      use_regex: false,
      scan_depth: 4,
    })
    expect(triggerFactsFromEntry({ key: 'moon' })).toBeNull()
    expect(triggerFactsFromEntry({ key: ['moon'], scan_depth: -1 })?.scan_depth).toBeNull()
  })
})

describe('resolveUnknownTriggers', () => {
  test('only unrecorded rows are looked up and replaced; recorded rows are untouched', async () => {
    const lookups: string[] = []
    const recorded: LoreActivationSummary = { ...ROW, id: 'recorded', provenance: { origin: 'vector' } }
    const resolved = await resolveUnknownTriggers(
      [recorded, ROW],
      async entry => {
        lookups.push(entry.id)
        return facts({ key: ['moon'] })
      },
      [MOON_MESSAGE],
    )
    expect(lookups).toEqual(['entry-1'])
    expect(resolved[0]).toBe(recorded)
    expect(resolved[1].provenance.origin).toBe('keyword')
  })

  test('a row whose entry cannot be found stays unknown, never vector', async () => {
    const [row] = await resolveUnknownTriggers([ROW], async () => undefined, [MOON_MESSAGE])
    expect(row.provenance).toEqual({ origin: 'unknown' })
  })

  test('a lookup that throws leaves the row unknown', async () => {
    const [row] = await resolveUnknownTriggers([ROW], async () => { throw new Error('offline') }, [MOON_MESSAGE])
    expect(row.provenance).toEqual({ origin: 'unknown' })
  })
})

/** The typed Spindle worldBooks shape: `list` and `entries.list` return `{ data, total }` pages. */
function bookPort(books: Record<string, Array<Record<string, unknown>>>, counters: { entryCalls: number; listCalls: number }) {
  return {
    async list({ limit = 50, offset = 0 } = {}) {
      counters.listCalls += 1
      const ids = Object.keys(books)
      return { data: ids.slice(offset, offset + limit).map(id => ({ id })), total: ids.length }
    },
    entries: {
      async list(bookId: string, { limit = 50, offset = 0 }: { limit?: number; offset?: number } = {}) {
        counters.entryCalls += 1
        const rows = books[bookId] ?? []
        return { data: rows.slice(offset, offset + limit), total: rows.length }
      },
    },
  }
}

describe('createLoreTriggerLookup', () => {
  test('finds an entry by id or uid and caches each book until invalidated', async () => {
    const counters = { entryCalls: 0, listCalls: 0 }
    const port = bookPort({ 'book-a': [{ id: 'entry-1', uid: 'uid-1', key: ['moon'], sticky: 0 }] }, counters)
    const lookup = createLoreTriggerLookup(port)
    const found = await lookup.lookup({ ...ROW, id: 'uid-1' })
    expect(found?.key).toEqual(['moon'])
    await lookup.lookup(ROW)
    expect(counters.entryCalls).toBe(1)
    lookup.invalidate()
    await lookup.lookup(ROW)
    expect(counters.entryCalls).toBe(2)
  })

  test('pages through books with more entries than one page', async () => {
    const rows = Array.from({ length: 205 }, (_, index) => ({ id: `e-${index}`, key: ['k'] }))
    const counters = { entryCalls: 0, listCalls: 0 }
    const lookup = createLoreTriggerLookup(bookPort({ 'book-a': rows }, counters))
    expect(await lookup.lookup({ ...ROW, id: 'e-204' })).toBeDefined()
    expect(counters.entryCalls).toBe(2)
  })

  test('without a book id, searches every book; a missing entry resolves to undefined', async () => {
    const counters = { entryCalls: 0, listCalls: 0 }
    const lookup = createLoreTriggerLookup(bookPort({ 'book-a': [], 'book-b': [{ id: 'entry-1', key: ['moon'] }] }, counters))
    expect((await lookup.lookup({ ...ROW, bookId: undefined }))?.key).toEqual(['moon'])
    expect(await lookup.lookup({ ...ROW, id: 'missing' })).toBeUndefined()
  })

  test('no worldBooks API resolves to undefined', async () => {
    expect(await createLoreTriggerLookup(undefined).lookup(ROW)).toBeUndefined()
  })
})

describe('loadRecentChatMessages', () => {
  test('returns message contents in order and skips empty chats', async () => {
    const port = { async list(chatId?: string) { return chatId === 'chat-1' ? [{ content: 'one' }, { content: 2 }, { content: 'three' }] : [] } }
    expect(await loadRecentChatMessages(port, 'chat-1')).toEqual(['one', 'three'])
    expect(await loadRecentChatMessages(port, null)).toEqual([])
    expect(await loadRecentChatMessages(undefined, 'chat-1')).toEqual([])
  })
})

describe('trigger icons', () => {
  test('each trigger type has its own glyph and the unknown type is a neutral dot', () => {
    const glyphs = (['constant', 'sticky', 'keyword', 'vector', 'unknown'] as const).map(origin => triggerIconSvg(origin))
    expect(new Set(glyphs).size).toBe(5)
    for (const glyph of glyphs) expect(glyph.startsWith('<svg')).toBe(true)
    expect(triggerIconSvg('unknown')).toContain('<circle cx="12" cy="12" r="3"')
    expect(bookIconSvg()).toContain('<path')
  })
})
