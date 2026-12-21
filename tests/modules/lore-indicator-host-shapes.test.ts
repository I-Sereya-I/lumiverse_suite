import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { JSDOM } from 'jsdom'

import { createLoreIndicatorModule } from '../../src/modules/lore_indicator'
import { readHostActivatedRows } from '../../src/modules/lore_indicator/host-shapes'
import { LORE_INDICATOR_SETTINGS_KEY } from '../../src/modules/lore_indicator/settings-model'
import { resolveUnknownTriggers } from '../../src/modules/lore_indicator/trigger-inference'
import { createLoreTriggerLookup, loadRecentChatMessages } from '../../src/modules/lore_indicator/trigger-source'
import type { SuiteModuleContext } from '../../src/suite'

/*
 * Fakes below mirror the live core host, copied from
 * frontend/src/lib/spindle/frontend-domain-api.ts:
 *   worldBooks.list(options?)      -> WorldBook[]            (options only read for `fields`)
 *   worldBooks.entries(bookId)     -> WorldBookEntry[]       (a function, not an object)
 *   messages.getRecent(limit)      -> Message[]              (active chat store tail, oldest first, capped at 200)
 *   messages.getContent(id)        -> string | null
 *   state.get(selector)            -> value                  (worldInfo.activated is a flat projection array)
 *   events.on(name, handler)       -> unsubscribe
 * The typed Spindle surface (`list` -> { data, total }, `entries.list`, `messages.list(chatId)`) is covered by
 * the existing lore-indicator tests.
 */

type Listener = (value: unknown) => void

function worldBookEntry(overrides: Record<string, unknown>) {
  return {
    id: 'e',
    uid: 'e',
    world_book_id: 'book-a',
    key: [] as string[],
    keysecondary: [] as string[],
    content: 'lore text',
    comment: '',
    constant: false,
    disabled: false,
    selective: false,
    selective_logic: 0,
    sticky: 0,
    scan_depth: null,
    case_sensitive: false,
    match_whole_words: false,
    use_regex: false,
    ...overrides,
  }
}

const WORLD_BOOKS = [{ id: 'book-a', name: 'Atlas', description: '', folder: '' }]
const BOOK_A_ROWS = [
  worldBookEntry({ id: 'c1', uid: 'c1', constant: true, comment: 'Constant entry' }),
  worldBookEntry({ id: 'k1', uid: 'k1', key: ['moon'], comment: 'Moon entry' }),
]
const MOON_MESSAGE = {
  id: 'm1',
  chat_id: 'chat-1',
  index_in_chat: 0,
  is_user: false,
  name: 'Narrator',
  content: 'The moon rose over the hills.',
  send_date: 0,
  swipe_id: 0,
  swipes: [],
  swipe_dates: [],
  extra: {},
  parent_message_id: null,
  branch_id: null,
  created_at: 0,
}

function liveWorldBooks(counters: { entriesCalls: number; listCalls: number; entriesRows?: readonly Record<string, unknown>[] }) {
  return {
    async list(_options?: { fields?: readonly string[] }) {
      counters.listCalls += 1
      return WORLD_BOOKS
    },
    async entries(bookId: string) {
      counters.entriesCalls += 1
      if (bookId !== 'book-a') return []
      return counters.entriesRows ?? BOOK_A_ROWS
    },
  }
}

function liveMessages(recentLimits: number[], messages: ReadonlyArray<{ id: string; content: string } & Record<string, unknown>> = [MOON_MESSAGE]) {
  return {
    getContent(id: string): string | null {
      return messages.find(message => message.id === id)?.content ?? null
    },
    getRecent(limit: number) {
      recentLimits.push(limit)
      return messages.slice(Math.max(0, messages.length - limit))
    },
  }
}

describe('live worldBooks shape for trigger lookup', () => {
  test('reads book ids from a plain array and entries from entries(bookId) in one call each', async () => {
    const counters = { entriesCalls: 0, listCalls: 0, entriesRows: Array.from({ length: 205 }, (_, index) => worldBookEntry({ id: `e-${index}`, uid: `u-${index}`, key: ['k'] })) }
    const lookup = createLoreTriggerLookup(liveWorldBooks(counters))

    expect((await lookup.lookup({ ...ROW, bookId: undefined, id: 'e-204' }))?.key).toEqual(['k'])
    expect(counters.listCalls).toBe(1)
    expect(counters.entriesCalls).toBe(1)
  })

  test('finds an entry by id or uid and caches the book until invalidated', async () => {
    const counters = { entriesCalls: 0, listCalls: 0 }
    const lookup = createLoreTriggerLookup(liveWorldBooks(counters))

    expect((await lookup.lookup({ ...ROW, id: 'k1' }))?.key).toEqual(['moon'])
    expect((await lookup.lookup({ ...ROW, id: 'k1' }))?.key).toEqual(['moon'])
    expect(counters.entriesCalls).toBe(1)
    lookup.invalidate()
    await lookup.lookup({ ...ROW, id: 'k1' })
    expect(counters.entriesCalls).toBe(2)
  })

  test('an unrecognized list result leaves the row unknown and is not cached, so the next activation retries', async () => {
    let calls = 0
    const broken = {
      async list() {
        calls += 1
        return 'unavailable'
      },
      async entries() {
        return BOOK_A_ROWS
      },
    }
    const lookup = createLoreTriggerLookup(broken)
    const [row] = await resolveUnknownTriggers([{ ...ROW, bookId: undefined, id: 'k1' }], lookup.lookup, [MOON_MESSAGE.content])
    expect(row?.provenance).toEqual({ origin: 'unknown' })
    await resolveUnknownTriggers([{ ...ROW, bookId: undefined, id: 'k1' }], lookup.lookup, [MOON_MESSAGE.content])
    expect(calls).toBe(2)
  })

  test('a host with neither list nor entries resolves to undefined', async () => {
    expect(await createLoreTriggerLookup({}).lookup(ROW)).toBeUndefined()
    expect(await createLoreTriggerLookup(null).lookup(ROW)).toBeUndefined()
  })
})

describe('live messages shape for the trigger scan', () => {
  test('reads the recent window through getRecent(200), oldest first, and never calls a list method', async () => {
    const recentLimits: number[] = []
    const messages = { ...liveMessages(recentLimits), list: () => { throw new Error('list must not be used when getRecent exists') } }

    expect(await loadRecentChatMessages(messages, 'chat-1')).toEqual(['The moon rose over the hills.'])
    expect(recentLimits).toEqual([200])
  })

  test('accepts a getRecent that resolves asynchronously and skips rows without text', async () => {
    const messages = {
      async getRecent() {
        return [{ content: 'one' }, { content: 2 }, { content: '' }, { content: 'three' }]
      },
    }
    expect(await loadRecentChatMessages(messages, 'chat-1')).toEqual(['one', 'three'])
  })

  test('without a chat id or messages API the scan is empty and getRecent is not called', async () => {
    const recentLimits: number[] = []
    expect(await loadRecentChatMessages(liveMessages(recentLimits), null)).toEqual([])
    expect(await loadRecentChatMessages({}, 'chat-1')).toEqual([])
    expect(await loadRecentChatMessages(undefined, 'chat-1')).toEqual([])
    expect(recentLimits).toEqual([])
  })

  test('a getRecent that throws rejects, so the renderer keeps its runtime-failure fallback', async () => {
    const messages = { getRecent() { throw new Error('store unavailable') } }
    await expect(loadRecentChatMessages(messages, 'chat-1')).rejects.toThrow('store unavailable')
  })
})

describe('live worldInfo.activated selector', () => {
  const PROJECTION = [
    { id: 'c1', comment: 'Constant entry', keys: [], source: 'keyword', bookId: 'book-a', bookName: 'Atlas' },
  ]

  test('returns the projection array for the activated-lore selector', () => {
    const selectors = { get: (selector: string) => (selector === 'worldInfo.activated' ? PROJECTION : undefined) }
    expect(readHostActivatedRows(selectors)).toEqual(PROJECTION)
  })

  test('a missing state API, a throwing get, or a non-array value reads as undefined', () => {
    expect(readHostActivatedRows(undefined)).toBeUndefined()
    expect(readHostActivatedRows({})).toBeUndefined()
    expect(readHostActivatedRows({ get: () => { throw new Error('permission denied') } })).toBeUndefined()
    expect(readHostActivatedRows({ get: () => ({ activated: [] }) })).toBeUndefined()
  })
})

const ROW = {
  id: 'entry-1',
  label: 'Entry',
  activationOrder: 0,
  firstTriggeredForBook: false,
  provenance: { origin: 'unknown' as const },
  bookId: 'book-a',
}

let dom: JSDOM
const GLOBAL_DOM_NAMES = ['HTMLElement', 'Element', 'Node'] as const
const savedGlobals = new Map<string, unknown>()

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body><div data-spindle-mount="chat_bottom_dock"></div></body></html>')
  for (const name of GLOBAL_DOM_NAMES) {
    savedGlobals.set(name, (globalThis as Record<string, unknown>)[name])
    ;(globalThis as Record<string, unknown>)[name] = (dom.window as unknown as Record<string, unknown>)[name]
  }
})

afterEach(() => {
  for (const name of GLOBAL_DOM_NAMES) {
    ;(globalThis as Record<string, unknown>)[name] = savedGlobals.get(name)
  }
  savedGlobals.clear()
  dom.window.close()
})

const flush = async () => {
  await new Promise(resolve => setTimeout(resolve, 0))
  await new Promise(resolve => setTimeout(resolve, 0))
}

/** A Suite module context whose host has the live core shapes. */
function liveHarness(options: { state?: unknown; omitState?: boolean } = {}) {
  const values = new Map<string, unknown>([[LORE_INDICATOR_SETTINGS_KEY, { enabled: true, variant: 'v2-compact' }]])
  const listeners = new Map<string, Set<Listener>>()
  const overlays: HTMLElement[] = []
  const dock = dom.window.document.querySelector('[data-spindle-mount="chat_bottom_dock"]') as HTMLElement
  const recentLimits: number[] = []
  const counters = { entriesCalls: 0, listCalls: 0 }

  const settings = {
    async get<T>(key: string) { return values.get(key) as T | undefined },
    async set<T>(key: string, value: T) { values.set(key, value) },
    async remove(key: string) { values.delete(key) },
    watch: () => () => undefined,
    core: { get: () => undefined, watch: () => () => undefined, list: () => [] },
  }

  const host = {
    extensionInstallationId: 'lore-suite-test',
    ui: {
      mount: () => dock,
      mountApp: () => {
        const root = dom.window.document.createElement('div')
        dom.window.document.body.append(root)
        overlays.push(root)
        return { root, destroy: () => root.remove() }
      },
    },
    components: {
      mountHostSurface: () => ({ update: () => undefined, destroy: () => undefined, on: () => () => undefined }),
    },
    events: {
      on: (name: string, listener: Listener) => {
        const set = listeners.get(name) ?? new Set<Listener>()
        set.add(listener)
        listeners.set(name, set)
        return () => { set.delete(listener) }
      },
    },
    worldBooks: liveWorldBooks(counters),
    messages: liveMessages(recentLimits),
    ...(options.omitState ? {} : { state: options.state ?? { get: () => [] } }),
    getActiveChat: () => ({ chatId: 'chat-1', characterId: 'char-1' }),
  }

  const ctx = {
    moduleId: 'lore_indicator',
    styles: { add: () => () => undefined, clear: () => undefined, dispose: () => undefined, disposed: false, size: 0 },
    settings,
    host,
  } as unknown as SuiteModuleContext

  return { ctx, dock, overlays, listeners, recentLimits, counters }
}

const trigger = (dock: HTMLElement) => dock.querySelector('.lumiverse-lore-indicator__trigger') as HTMLButtonElement | null

const SELECTOR_ROWS = [
  { id: 'c1', comment: 'Constant entry', keys: [], source: 'keyword', bookId: 'book-a', bookName: 'Atlas' },
  { id: 'k1', comment: 'Moon entry', keys: ['moon'], source: 'keyword', bookId: 'book-a', bookName: 'Atlas' },
]

describe('lore indicator renderer on the live host shapes', () => {
  test('seeds the indicator from worldInfo.activated on start, with triggers inferred from the live worldBooks and messages', async () => {
    const testHarness = liveHarness({ state: { get: (selector: string) => (selector === 'worldInfo.activated' ? SELECTOR_ROWS : undefined) } })
    const module = createLoreIndicatorModule(testHarness.ctx)

    await module.start(testHarness.ctx)
    await flush()

    expect(trigger(testHarness.dock)?.textContent).toBe('2 lore')
    expect(testHarness.recentLimits.length).toBeGreaterThan(0)
    trigger(testHarness.dock)?.click()
    const popover = testHarness.overlays[0]?.querySelector('.lumiverse-lore-indicator__popover') as HTMLElement
    expect(popover.querySelector('.lumiverse-lore-indicator__title')?.textContent).toBe('Lore 2')
    expect(popover.querySelector('[data-activation="constant"]')?.textContent).toBe('Constant 1')
    expect(popover.querySelector('[data-activation="keyword"]')?.textContent).toBe('Keyword 1')

    await module.stop()
  })

  test('a live WORLD_INFO_ACTIVATED payload replaces the seeded rows', async () => {
    const testHarness = liveHarness({ state: { get: () => SELECTOR_ROWS } })
    const module = createLoreIndicatorModule(testHarness.ctx)
    await module.start(testHarness.ctx)
    await flush()
    expect(trigger(testHarness.dock)?.textContent).toBe('2 lore')

    const listener = testHarness.listeners.get('WORLD_INFO_ACTIVATED')
    expect(listener?.size).toBe(1)
    for (const handler of listener ?? []) {
      handler({
        chatId: 'chat-1',
        entries: [{ id: 'k1', comment: 'Moon entry', keys: ['moon'], source: 'keyword', activationOrder: 0 }],
        stats: { estimatedTokens: 4, recursionPassesUsed: 1, totalActivated: 1, keywordActivated: 1, vectorActivated: 0 },
      })
    }
    await flush()

    expect(trigger(testHarness.dock)?.textContent).toBe('1 lore')
    await module.stop()
  })

  test('a throwing state selector starts the indicator empty instead of failing the renderer', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const testHarness = liveHarness({ state: { get: () => { throw new Error('permission denied') } } })
      const module = createLoreIndicatorModule(testHarness.ctx)

      await module.start(testHarness.ctx)
      await flush()

      expect(trigger(testHarness.dock)?.textContent).toBe('0 lore')
      await module.stop()
    } finally {
      warn.mockRestore()
    }
  })

  test('a host without a state API starts empty and stops cleanly, removing its activation listener', async () => {
    const testHarness = liveHarness({ omitState: true })
    const module = createLoreIndicatorModule(testHarness.ctx)

    await module.start(testHarness.ctx)
    await flush()
    expect(trigger(testHarness.dock)?.textContent).toBe('0 lore')
    expect(testHarness.listeners.get('WORLD_INFO_ACTIVATED')?.size).toBe(1)

    await module.stop()
    expect(trigger(testHarness.dock)).toBeNull()
    expect(testHarness.listeners.get('WORLD_INFO_ACTIVATED')?.size).toBe(0)
  })
})
