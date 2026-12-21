import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { JSDOM } from 'jsdom'

import { createLoreIndicatorModule } from '../../src/modules/lore_indicator'
import { LORE_INDICATOR_RENDERER_KEY, LORE_INDICATOR_SETTINGS_KEY } from '../../src/modules/lore_indicator/settings-model'
import type { SuiteModuleContext } from '../../src/suite'

type Listener = (value: unknown) => void

let dom: JSDOM
const GLOBAL_DOM_NAMES = ['HTMLElement', 'Element', 'Node'] as const
const savedGlobals = new Map<string, unknown>()

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body><div data-spindle-mount="chat_bottom_dock"><span data-foreign="true"></span></div></body></html>')
  // The Suite checks `instanceof HTMLElement` when it receives host mounts; expose the JSDOM constructors for that check.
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

const BOOK_A_ENTRIES = [
  { id: 'c1', uid: 'c1', world_book_id: 'book-a', key: [], keysecondary: [], constant: true, selective: false, selective_logic: 0, sticky: 0, scan_depth: null, case_sensitive: false, match_whole_words: false, use_regex: false },
  { id: 'k1', uid: 'k1', world_book_id: 'book-a', key: ['moon'], keysecondary: [], constant: false, selective: false, selective_logic: 0, sticky: 0, scan_depth: null, case_sensitive: false, match_whole_words: false, use_regex: false },
]

function harness(options: { renderer?: unknown; variant?: string; failOverlay?: boolean; failMessages?: boolean } = {}) {
  const values = new Map<string, unknown>([[LORE_INDICATOR_SETTINGS_KEY, { enabled: true, variant: options.variant ?? 'v2-compact' }]])
  if (options.renderer !== undefined) values.set(LORE_INDICATOR_RENDERER_KEY, options.renderer)
  const watchers = new Map<string, Set<Listener>>()
  const listeners = new Map<string, Set<Listener>>()
  const surfaces: Array<{ id: string; destroyed: boolean }> = []
  const overlays: HTMLElement[] = []
  const dock = dom.window.document.querySelector('[data-spindle-mount="chat_bottom_dock"]') as HTMLElement
  const messages = [{ id: 'm1', content: 'The moon rose over the hills.' }]

  const register = (map: Map<string, Set<Listener>>, key: string, listener: Listener) => {
    const set = map.get(key) ?? new Set<Listener>()
    set.add(listener)
    map.set(key, set)
    return () => { set.delete(listener) }
  }
  const emit = (map: Map<string, Set<Listener>>, key: string, value: unknown) => {
    for (const listener of [...(map.get(key) ?? [])]) listener(value)
  }

  const settings = {
    async get<T>(key: string) { return values.get(key) as T | undefined },
    async set<T>(key: string, value: T) {
      values.set(key, value)
      emit(watchers, key, value)
    },
    async remove(key: string) { values.delete(key) },
    watch: (key: string, listener: Listener) => register(watchers, key, listener),
    core: { get: () => undefined, watch: () => () => undefined, list: () => [] },
  }

  const ctx = {
    moduleId: 'lore_indicator',
    styles: { add: () => () => undefined, clear: () => undefined, dispose: () => undefined, disposed: false, size: 0 },
    settings,
    host: {
      extensionInstallationId: 'lore-suite-test',
      ui: {
        mount: () => dock,
        mountApp: () => {
          const root = dom.window.document.createElement('div')
          dom.window.document.body.append(root)
          overlays.push(root)
          if (options.failOverlay) throw new Error('overlay unavailable')
          return { root, destroy: () => root.remove() }
        },
      },
      components: {
        mountHostSurface: (_target: HTMLElement, id: string) => {
          const surface = { id, destroyed: false }
          surfaces.push(surface)
          return { update: () => undefined, destroy: () => { surface.destroyed = true }, on: () => () => undefined }
        },
      },
      events: {
        on: (name: string, listener: Listener) => register(listeners, name, listener),
      },
      worldBooks: {
        list: async () => ({ data: [{ id: 'book-a' }], total: 1 }),
        entries: {
          list: async (bookId: string) => {
            const rows = bookId === 'book-a' ? BOOK_A_ENTRIES : []
            return { data: rows, total: rows.length }
          },
        },
      },
      messages: {
        list: async () => {
          if (options.failMessages) throw new Error('messages unavailable')
          return messages
        },
      },
      getActiveChat: () => ({ chatId: 'chat-1', characterId: null }),
    },
  } as unknown as SuiteModuleContext

  return {
    ctx,
    dock,
    surfaces,
    overlays,
    watchers,
    listeners,
    setRenderer: (value: unknown) => emit(watchers, LORE_INDICATOR_RENDERER_KEY, value),
    activate: (payload: unknown) => emit(listeners, 'WORLD_INFO_ACTIVATED', payload),
  }
}

const trigger = (dock: HTMLElement) => dock.querySelector('.lumiverse-lore-indicator__trigger') as HTMLButtonElement | null

describe('lore indicator Suite renderer', () => {
  test('renders the Suite-owned indicator in the dock by default, with Suite ownership attributes', async () => {
    const testHarness = harness()
    const module = createLoreIndicatorModule(testHarness.ctx)

    await module.start(testHarness.ctx)

    expect(testHarness.surfaces).toHaveLength(0)
    expect(trigger(testHarness.dock)?.textContent).toBe('0 lore')
    const root = testHarness.dock.querySelector('[data-lumiverse-module="lore_indicator"]') as HTMLElement
    expect(root.getAttribute('data-spindle-ext-id')).toBe('lumiverse_suite')
    expect(root.getAttribute('data-spindle-ext')).toBe('lore-suite-test')
    expect(root.getAttribute('data-spindle-extension-root')).toBe('lore-suite-test')

    await module.stop()
    expect(trigger(testHarness.dock)).toBeNull()
  })

  test('infers unrecorded triggers from worldBooks and chat text, and the popover counts follow them', async () => {
    const testHarness = harness()
    const module = createLoreIndicatorModule(testHarness.ctx)
    await module.start(testHarness.ctx)

    testHarness.activate({
      entries: [
        { id: 'c1', comment: 'Constant entry', bookId: 'book-a', bookName: 'Atlas', activationOrder: 0, firstTriggeredForBook: true },
        { id: 'k1', comment: 'Moon entry', bookId: 'book-a', bookName: 'Atlas', activationOrder: 1, firstTriggeredForBook: false },
        { id: 'missing', comment: 'Not in any book', bookId: 'book-a', bookName: 'Atlas', activationOrder: 2, firstTriggeredForBook: false },
      ],
      stats: { estimatedTokens: 12, recursionPassesUsed: 1, totalActivated: 3, keywordActivated: 0, vectorActivated: 0 },
    })
    await flush()

    expect(trigger(testHarness.dock)?.textContent).toBe('3 lore')
    trigger(testHarness.dock)?.click()
    const popover = testHarness.overlays[0]?.querySelector('.lumiverse-lore-indicator__popover') as HTMLElement
    expect(popover).toBeTruthy()
    expect(popover.querySelector('.lumiverse-lore-indicator__title')?.textContent).toBe('Lore 3')
    expect(popover.querySelector('[data-activation="constant"]')?.textContent).toBe('Constant 1')
    expect(popover.querySelector('[data-activation="keyword"]')?.textContent).toBe('Keyword 1')
    expect(popover.querySelector('[data-activation="vector"]')?.textContent).toBe('Vector 0')
    expect(popover.querySelectorAll('.lumiverse-lore-indicator__entry')).toHaveLength(3)
    expect(popover.querySelector('[data-entry-id="missing"]')?.getAttribute('title')).toContain('Trigger not recorded')

    await module.stop()
  })

  test('a Suite renderer that fails to start falls back to the core surface with a warning', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const testHarness = harness({ failOverlay: true })
      const module = createLoreIndicatorModule(testHarness.ctx)

      await module.start(testHarness.ctx)

      expect(warn).toHaveBeenCalled()
      expect(testHarness.surfaces.map(surface => surface.id)).toEqual(['activated_lore.indicator'])
      await module.stop()
      expect(testHarness.surfaces[0]?.destroyed).toBe(true)
    } finally {
      warn.mockRestore()
    }
  })

  test('a Suite renderer that fails at runtime is replaced by the core surface', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const testHarness = harness({ failMessages: true })
      const module = createLoreIndicatorModule(testHarness.ctx)
      await module.start(testHarness.ctx)
      expect(trigger(testHarness.dock)).not.toBeNull()

      testHarness.activate({ entries: [], stats: { estimatedTokens: 0, recursionPassesUsed: 0, totalActivated: 0, keywordActivated: 0, vectorActivated: 0 } })
      await flush()

      expect(warn).toHaveBeenCalled()
      expect(trigger(testHarness.dock)).toBeNull()
      expect(testHarness.surfaces.map(surface => surface.id)).toEqual(['activated_lore.indicator'])
      await module.stop()
    } finally {
      warn.mockRestore()
    }
  })

  test('an explicit core renderer mounts core\'s surface and no Suite nodes', async () => {
    const testHarness = harness({ renderer: 'core' })
    const module = createLoreIndicatorModule(testHarness.ctx)

    await module.start(testHarness.ctx)

    expect(testHarness.surfaces.map(surface => surface.id)).toEqual(['activated_lore.indicator'])
    expect(trigger(testHarness.dock)).toBeNull()
    await module.stop()
  })

  test('switching the renderer setting keeps exactly one renderer active', async () => {
    const testHarness = harness()
    const module = createLoreIndicatorModule(testHarness.ctx)
    await module.start(testHarness.ctx)
    expect(trigger(testHarness.dock)).not.toBeNull()
    expect(testHarness.surfaces).toHaveLength(0)

    testHarness.setRenderer('core')
    await flush()
    expect(trigger(testHarness.dock)).toBeNull()
    expect(testHarness.surfaces.filter(surface => !surface.destroyed).map(surface => surface.id)).toEqual(['activated_lore.indicator'])

    testHarness.setRenderer('suite')
    await flush()
    expect(trigger(testHarness.dock)).not.toBeNull()
    expect(testHarness.surfaces.filter(surface => !surface.destroyed)).toHaveLength(0)

    // Values that are not renderer ids are ignored rather than switching renderers.
    testHarness.setRenderer({ enabled: true })
    await flush()
    expect(trigger(testHarness.dock)).not.toBeNull()

    await module.stop()
  })

  test('stopping the module removes the Suite nodes and its activation listener', async () => {
    const testHarness = harness()
    const module = createLoreIndicatorModule(testHarness.ctx)
    await module.start(testHarness.ctx)
    expect(testHarness.listeners.get('WORLD_INFO_ACTIVATED')?.size).toBe(1)

    await module.stop()

    expect(trigger(testHarness.dock)).toBeNull()
    expect(testHarness.dock.querySelector('[data-foreign="true"]')).not.toBeNull()
    expect(testHarness.listeners.get('WORLD_INFO_ACTIVATED')?.size).toBe(0)
  })
})
