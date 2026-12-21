import { describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'

import type { HomepageCharacterSummary, HomepageLibraryApi } from '../../src/modules/homepage_library/api'
import type { HomepageSummaryParams } from '../../src/modules/homepage_library/suite-model'
import {
  startHomepageSuiteRenderer,
  type HomepageSuiteRenderer,
  type StartHomepageSuiteRendererOptions,
} from '../../src/modules/homepage_library/suite-renderer'
import {
  HOMEPAGE_LIBRARY_PANEL_STATE_KEY,
  defaultHomepageLibrarySettings,
} from '../../src/modules/homepage_library/types'
import type { SuiteModuleContext } from '../../src/suite'

function character(id: string, name: string): HomepageCharacterSummary {
  return {
    id,
    name,
    preview_description: `${name} preview`,
    creator: 'Ana',
    tags: ['fantasy'],
    image_id: null,
    has_alternate_greetings: false,
  }
}

function universe(count: number, prefix = 'c'): HomepageCharacterSummary[] {
  return Array.from({ length: count }, (_, index) => character(`${prefix}${index}`, `Character ${index}`))
}

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0))

interface HarnessOptions {
  readonly rows?: HomepageCharacterSummary[]
  readonly chatId?: string | null
}

function createHarness(options: HarnessOptions = {}) {
  const rows = options.rows ?? [character('c0', 'Alpha'), character('c1', 'Beta'), character('c2', 'Gamma')]
  const chatId = options.chatId ?? null
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://lumiverse.test/' })
  const doc = dom.window.document
  const root = doc.createElement('section')
  doc.body.append(root)

  const log = {
    list: [] as HomepageSummaryParams[],
    tags: 0,
    previews: [] as string[],
    chats: [] as Array<{ characterId: string; name: string }>,
    invocations: [] as Array<{ ref: unknown; params: unknown }>,
    stored: [] as Array<{ key: string; value: unknown }>,
    styleAdds: 0,
    styleDisposals: 0,
    failLists: false,
  }

  const api: HomepageLibraryApi = {
    listSummaries(params) {
      log.list.push(params)
      if (log.failLists) throw new Error('boom')
      const offset = params.offset ?? 0
      const limit = params.limit ?? 60
      return Promise.resolve({ data: rows.slice(offset, offset + limit), total: rows.length, limit, offset })
    },
    async listTags() {
      log.tags += 1
      return [{ tag: 'fantasy', count: 3 }]
    },
    async getPreview(id) {
      log.previews.push(id)
      return {
        character: rows.find(item => item.id === id) ?? character(id, id),
        lorebooks: [],
        last_chat: null,
        open_chat_id: null,
      }
    },
    async createChat(characterId, name) {
      log.chats.push({ characterId, name })
      return { id: 'chat-new' }
    },
  }

  const host = {
    state: {
      get: (selector: string) => {
        if (selector === 'chat.active') return { chatId }
        if (selector === 'characters.favorites') return []
        return undefined
      },
      subscribe: () => () => undefined,
    },
    events: { on: () => () => undefined },
    getActiveChat: () => ({ chatId, characterId: null }),
    ui: { geometry: { layoutViewportSize: () => ({ width: 1200, height: 800 }) } },
    host: {
      surfaces: {
        invoke: async (ref: unknown, params?: unknown) => {
          log.invocations.push({ ref, params })
        },
      },
    },
  }

  const context = {
    moduleId: 'homepage_library',
    host,
    settings: {
      get: async () => undefined,
      set: async (key: string, value: unknown) => {
        log.stored.push({ key, value })
      },
      remove: async () => undefined,
      watch: () => () => undefined,
      core: { get: () => undefined, watch: () => () => undefined, list: () => [] },
    },
    styles: {
      add: () => {
        log.styleAdds += 1
        return () => {
          log.styleDisposals += 1
        }
      },
    },
    bus: {},
  } as unknown as SuiteModuleContext

  const start = (extra: Partial<StartHomepageSuiteRendererOptions> = {}): Promise<HomepageSuiteRenderer> =>
    startHomepageSuiteRenderer({
      context,
      root,
      settings: defaultHomepageLibrarySettings(),
      onFailure: () => undefined,
      api,
      view: dom.window as unknown as Window,
      debounceMs: 0,
      ...extra,
    })

  return { dom, doc, root, log, start }
}

function button(root: HTMLElement, label: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent === label)
}

function cards(root: HTMLElement): HTMLButtonElement[] {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('.hl-card'))
}

describe('homepage suite renderer (DOM)', () => {
  test('renders the library contract and loads the first page through the api', async () => {
    const harness = createHarness()
    const handle = await harness.start()
    await flush()

    const library = harness.root.querySelector<HTMLElement>('.hl-library')
    expect(library?.dataset.component).toBe('HomepageCharacterLibrary')
    expect(library?.dataset.renderer).toBe('suite')
    expect(harness.log.list[0]).toMatchObject({ limit: 60, offset: 0, filter: 'all', sort: 'recent', direction: 'desc' })
    expect(cards(harness.root).map(card => card.getAttribute('aria-label'))).toEqual([
      'Preview Alpha',
      'Preview Beta',
      'Preview Gamma',
    ])
    expect(harness.log.tags).toBe(1)
    expect(harness.log.styleAdds).toBe(1)

    handle.stop()
  })

  test('sends the trimmed search after the debounce', async () => {
    const harness = createHarness()
    const handle = await harness.start()
    await flush()

    const input = harness.root.querySelector<HTMLInputElement>('input.hl-search')
    expect(input).not.toBeNull()
    if (input) {
      input.value = '  ana '
      input.dispatchEvent(new harness.dom.window.Event('input'))
    }
    await flush()

    expect(harness.log.list.at(-1)).toMatchObject({ search: 'ana' })
    handle.stop()
  })

  test('the favourites filter updates aria-pressed and sends the favourites scope', async () => {
    const harness = createHarness()
    const handle = await harness.start()
    await flush()

    button(harness.root, 'Favorites')?.click()

    const favourites = button(harness.root, 'Favorites')
    expect(favourites?.getAttribute('aria-pressed')).toBe('true')
    expect(harness.log.list.at(-1)).toMatchObject({ filter: 'favorites', favorite_ids: '' })
    handle.stop()
  })

  test('This Chat without an active chat shows the empty state and sends no request', async () => {
    const harness = createHarness({ chatId: null })
    const handle = await harness.start()
    await flush()
    const requestsBefore = harness.log.list.length

    button(harness.root, 'This Chat')?.click()

    expect(harness.log.list).toHaveLength(requestsBefore)
    expect(harness.root.querySelector('.hl-status')?.textContent).toContain('No active chat is selected.')
    handle.stop()
  })

  test('selecting a card persists the last selection and loads its preview', async () => {
    const harness = createHarness()
    const handle = await harness.start()
    await flush()

    cards(harness.root)[1]?.click()
    await flush()

    expect(cards(harness.root)[1]?.dataset.selected).toBe('true')
    expect(harness.log.previews).toContain('c1')
    expect(harness.log.stored.at(-1)).toEqual({
      key: HOMEPAGE_LIBRARY_PANEL_STATE_KEY,
      value: { lastSelectedCharacterId: 'c1' },
    })
    handle.stop()
  })

  test('double-clicking a card opens its chat through the route surface', async () => {
    const harness = createHarness()
    const handle = await harness.start()
    await flush()

    cards(harness.root)[0]?.dispatchEvent(new harness.dom.window.Event('dblclick'))
    await flush()

    expect(harness.log.chats).toEqual([{ characterId: 'c0', name: '' }])
    expect(harness.log.invocations).toEqual([
      { ref: { kind: 'route', id: '/chat/:chatId' }, params: { chatId: 'chat-new' } },
    ])
    handle.stop()
  })

  test('pages through the load-more control when no intersection observer is available', async () => {
    const harness = createHarness({ rows: universe(120) })
    const handle = await harness.start()
    await flush()
    expect(cards(harness.root)).toHaveLength(60)

    button(harness.root, 'Load more characters')?.click()
    await flush()

    expect(harness.log.list.at(-1)).toMatchObject({ offset: 60 })
    expect(cards(harness.root)).toHaveLength(120)
    expect(button(harness.root, 'Load more characters')).toBeUndefined()
    handle.stop()
  })

  test('a failing request after start tears the library down and reports the failure once', async () => {
    const harness = createHarness()
    const failures: unknown[] = []
    const handle = await harness.start({ onFailure: error => failures.push(error) })
    await flush()

    harness.log.failLists = true
    button(harness.root, 'Favorites')?.click()

    expect(failures).toHaveLength(1)
    expect((failures[0] as Error).message).toBe('boom')
    expect(harness.root.querySelector('.hl-library')).toBeNull()
    expect(harness.log.styleDisposals).toBe(1)
    handle.stop()
  })

  test('stop removes the library, disposes the style, and makes later calls inert', async () => {
    const harness = createHarness()
    const handle = await harness.start()
    await flush()

    handle.stop()
    handle.stop()
    handle.update(defaultHomepageLibrarySettings())
    const requests = harness.log.list.length
    handle.loadMore()

    expect(harness.root.querySelector('.hl-library')).toBeNull()
    expect(harness.log.styleDisposals).toBe(1)
    expect(harness.log.list).toHaveLength(requests)
  })

  test('update applies display settings without rebuilding the library', async () => {
    const harness = createHarness()
    const handle = await harness.start()
    await flush()
    const library = harness.root.querySelector('.hl-library')

    handle.update({ ...defaultHomepageLibrarySettings(), viewMode: 'list' })

    expect(harness.root.querySelector<HTMLElement>('.hl-grid')?.dataset.viewMode).toBe('list')
    expect(harness.root.querySelector('.hl-library')).toBe(library)
    handle.stop()
  })

  test('the header puts the search icon before the input and the gear icon before the Settings label', async () => {
    const harness = createHarness()
    const handle = await harness.start()
    await flush()

    const searchIcon = harness.root.querySelector('.hl-search-field > svg')
    expect(searchIcon?.getAttribute('data-hl-icon')).toBe('search')
    expect(searchIcon?.getAttribute('aria-hidden')).toBe('true')
    expect(searchIcon?.nextElementSibling?.matches('input.hl-search')).toBe(true)
    expect(harness.root.querySelector('input.hl-search')?.getAttribute('aria-label')).toBe('Search characters')

    const settings = button(harness.root, 'Settings')
    expect(settings?.querySelector('svg')?.getAttribute('data-hl-icon')).toBe('settings')
    expect(settings?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect(settings?.title).toBe('Homepage character library settings')

    // Core's sort-direction button is text only.
    expect(button(harness.root, 'Descending')?.querySelector('svg')).toBeNull()
    handle.stop()
  })

  test('the preview header uses core icons, and the icon-only buttons keep their accessible names', async () => {
    const harness = createHarness()
    const handle = await harness.start()
    await flush()

    cards(harness.root)[0]?.click()
    await flush()

    const pin = harness.root.querySelector<HTMLButtonElement>('.hl-preview button[aria-label="Unpin preview"]')
    expect(pin?.title).toBe('Unpin preview')
    expect(pin?.textContent).toBe('')
    expect(pin?.querySelector('svg')?.getAttribute('data-hl-icon')).toBe('pin')

    const close = harness.root.querySelector<HTMLButtonElement>('.hl-preview button[aria-label="Close preview"]')
    expect(close?.title).toBe('Close preview')
    expect(close?.textContent).toBe('')
    expect(close?.querySelector('svg')?.getAttribute('data-hl-icon')).toBe('x')

    const edit = button(harness.root, 'Edit')
    expect(edit?.title).toBe('Edit character')
    expect(edit?.classList.contains('hl-edit-btn')).toBe(true)
    expect(edit?.querySelector('svg')?.getAttribute('data-hl-icon')).toBe('pen-line')

    const open = button(harness.root, 'Start chat')
    expect(open?.classList.contains('hl-open-chat')).toBe(true)
    expect(open?.querySelector('svg')?.getAttribute('data-hl-icon')).toBe('message-square')
    handle.stop()
  })

  test('pinning the preview swaps the pin glyph for the crossed-out one', async () => {
    const harness = createHarness()
    const handle = await harness.start()
    await flush()

    cards(harness.root)[0]?.click()
    await flush()
    harness.root.querySelector<HTMLButtonElement>('.hl-preview button[aria-label="Unpin preview"]')?.click()
    await flush()

    const unpinned = harness.root.querySelector<HTMLButtonElement>('.hl-preview button[aria-label="Pin preview"]')
    expect(unpinned?.title).toBe('Pin preview')
    expect(unpinned?.querySelector('svg')?.getAttribute('data-hl-icon')).toBe('pin-off')
    expect(harness.root.querySelector('.hl-preview')?.getAttribute('data-pinned')).toBe('false')
    handle.stop()
  })

  test('refuses a root that is not an element', async () => {
    const harness = createHarness()
    const notAnElement = {} as HTMLElement
    await expect(harness.start({ root: notAnElement })).rejects.toThrow('HOMEPAGE_SUITE_ROOT_UNAVAILABLE')
  })

  test('refuses a root whose document has no window', async () => {
    const harness = createHarness()
    const orphan = {
      nodeType: 1,
      append() {},
      querySelectorAll() { return [] },
      ownerDocument: { defaultView: null },
    } as unknown as HTMLElement
    await expect(harness.start({ root: orphan, view: undefined })).rejects.toThrow('HOMEPAGE_SUITE_DOM_UNAVAILABLE')
  })
})
