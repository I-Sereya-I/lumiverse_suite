import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'

import { createLorebookWorkspaceModule } from '../../src/modules/lorebook_workspace'
import {
  LOREBOOK_WORKSPACE_RENDERER_SETTINGS_KEY,
  LOREBOOK_WORKSPACE_SETTINGS_KEY,
} from '../../src/modules/lorebook_workspace/types'
import { createSuiteBus } from '../../src/shared/bus'
import { createStyleRegistry, type SuiteDOMAPI } from '../../src/shared/styles'
import type { SuiteModuleContext } from '../../src/suite'
import type { SuiteSettingsAPI } from '../../src/shared/settings'

const MODULE_ID = 'lorebook_workspace'
const EXTENSION_UUID = 'suite-runtime-test'
const MOUNT_POINT = 'lorebook_workspace'
const HALF_MOUNT_POINT = 'lorebook_half_workspace'
const HALF_ACTION_ID = 'lumiverse_suite.lorebook.open_half'

let dom: JSDOM

type Listener = (payload: unknown) => void

interface RecordedSurface {
  readonly id: string
  readonly target: HTMLElement
  props: Record<string, unknown>
  readonly listeners: Map<string, Set<Listener>>
  destroyed: boolean
}

interface Row {
  id: string
  comment: string
  key: string[]
  content: string
  order_value: number
  disabled: boolean
  constant: boolean
  vectorized: boolean
  revision: number
  updated_at: number
  created_at: number
  priority: number
  depth: number
  position: number
  world_book_id: string
  [field: string]: unknown
}

function row(id: string, comment: string, overrides: Partial<Row> = {}): Row {
  return {
    id,
    comment,
    key: [comment.toLowerCase()],
    content: `${comment} content`,
    order_value: 100,
    disabled: false,
    constant: false,
    vectorized: false,
    revision: 1,
    updated_at: 1,
    created_at: 1,
    priority: 10,
    depth: 4,
    position: 0,
    world_book_id: 'book-1',
    ...overrides,
  }
}

async function flush(milliseconds = 30): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, milliseconds))
}

function createHarness(options: {
  readonly renderer?: unknown
  readonly worldBooksThrows?: boolean
  readonly entries?: Row[]
}) {
  const values = new Map<string, unknown>([[
    LOREBOOK_WORKSPACE_SETTINGS_KEY,
    { enabled: true, bookId: 'book-1', density: 'default' },
  ]])
  // The Suite is seeded explicitly unless the caller passes a renderer; `{ renderer: undefined }` leaves the setting unset (core default).
  const renderer = 'renderer' in options ? options.renderer : 'suite'
  if (renderer !== undefined) values.set(LOREBOOK_WORKSPACE_RENDERER_SETTINGS_KEY, renderer)
  const entries = options.entries ?? [row('a', 'Alpha'), row('b', 'Beta')]
  const settingWatchers = new Map<string, Set<(value: unknown) => void>>()
  const bus = createSuiteBus<Record<string, unknown>>()
  const surfaces: RecordedSurface[] = []
  const actions = new Map<string, { listener?: (payload?: unknown) => void; destroyed: boolean }>()
  const styleNodes = new Set<HTMLElement>()
  const mountCalls: string[] = []
  let halfMountRoot: HTMLElement
  let nativeRoot: HTMLElement

  const settings: SuiteSettingsAPI = {
    async get<T>(key: string) { return values.get(key) as T | undefined },
    async set<T>(key: string, value: T) {
      values.set(key, value)
      for (const watcher of [...(settingWatchers.get(key) ?? [])]) watcher(value)
    },
    async remove(key: string) { values.delete(key) },
    watch<T>(key: string, callback: (value: T | undefined) => void) {
      const set = settingWatchers.get(key) ?? new Set<(value: unknown) => void>()
      const listener = callback as (value: unknown) => void
      set.add(listener)
      settingWatchers.set(key, set)
      return () => set.delete(listener)
    },
    core: { get: () => undefined, watch: () => () => undefined, list: () => [] },
  }

  const domApi: SuiteDOMAPI = {
    addStyle(css: string) {
      const node = document.createElement('style')
      node.textContent = css
      styleNodes.add(node)
      document.head.append(node)
      return () => {
        styleNodes.delete(node)
        node.remove()
      }
    },
  }

  // The host's real frontend shape: `list()` resolves to the book array, and `entries(bookId)`
  // is a function that resolves to the entry array. Entry writes go through core's REST routes.
  const worldBooks = {
    async list() {
      return [{ id: 'book-1', name: 'Book One', description: '', metadata: {}, created_at: 1, updated_at: 1 }]
    },
    async entries(bookId: string) {
      return entries.filter(entry => entry.world_book_id === bookId).map(entry => ({ ...entry }))
    },
  }

  const host = {
    extensionInstallationId: EXTENSION_UUID,
    ui: {
      mount(point: string) {
        mountCalls.push(point)
        if (point === MOUNT_POINT) return nativeRoot
        if (point === HALF_MOUNT_POINT) return halfMountRoot
        throw new Error(`unexpected mount point: ${point}`)
      },
      registerInputBarAction(descriptor: { id: string }) {
        const record: { listener?: (payload?: unknown) => void; destroyed: boolean } = { destroyed: false }
        actions.set(descriptor.id, record)
        return {
          onClick(listener: (payload?: unknown) => void) {
            record.listener = listener
            return () => { record.listener = undefined }
          },
          destroy() { record.destroyed = true },
        }
      },
    },
    components: {
      mountHostSurface(target: HTMLElement, id: string, props: Record<string, unknown>) {
        const record: RecordedSurface = { id, target, props: { ...props }, listeners: new Map(), destroyed: false }
        surfaces.push(record)
        return {
          update(next: Record<string, unknown>) { record.props = { ...next } },
          on(event: string, listener: Listener) {
            const set = record.listeners.get(event) ?? new Set<Listener>()
            set.add(listener)
            record.listeners.set(event, set)
            return () => set.delete(listener)
          },
          destroy() { record.destroyed = true },
        }
      },
    },
    permissions: {
      async request(requested: string[]) { return requested },
    },
    get worldBooks() {
      if (options.worldBooksThrows) throw new Error('worldBooks unavailable')
      return worldBooks
    },
    tokens: {
      async countText(text: string) { return { total_tokens: text.length } },
    },
  }

  const ctx = {
    host,
    settings,
    bus,
    dom: domApi,
  } as unknown as SuiteModuleContext

  return {
    ctx,
    domApi,
    values,
    surfaces,
    actions,
    styleNodes,
    mountCalls,
    entries,
    setNativeRoot(root: HTMLElement) { nativeRoot = root },
    setHalfRoot(root: HTMLElement) { halfMountRoot = root },
    surfacesWithId(id: string) { return surfaces.filter(surface => surface.id === id && !surface.destroyed) },
  }
}

function mountRoots(harness: { setNativeRoot(root: HTMLElement): void; setHalfRoot(root: HTMLElement): void }) {
  const nativeRoot = document.createElement('section')
  nativeRoot.dataset.spindleMount = MOUNT_POINT
  document.body.append(nativeRoot)
  const halfRoot = document.createElement('div')
  halfRoot.dataset.spindleMount = HALF_MOUNT_POINT
  document.body.append(halfRoot)
  harness.setNativeRoot(nativeRoot)
  harness.setHalfRoot(halfRoot)
  return { nativeRoot, halfRoot }
}

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://lumiverse.test/' })
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
    MutationObserver: dom.window.MutationObserver,
  })
})

afterEach(() => dom.window.close())

describe('lorebook_workspace suite renderer', () => {
  test('defaults to the core renderer and keeps host surfaces for the table', async () => {
    const harness = createHarness({ renderer: undefined })
    const { nativeRoot } = mountRoots(harness)
    const module = createLorebookWorkspaceModule()
    const styles = createStyleRegistry(harness.domApi).forModule(MODULE_ID as never)
    await module.start({ ...harness.ctx, styles } as SuiteModuleContext)
    await flush()

    expect(harness.surfacesWithId('world_book_entry_table')).toHaveLength(1)
    expect(nativeRoot.querySelector('[data-lumiverse-lorebook-suite="table"]')).toBeNull()
    await module.stop()
  })

  test('renders the table and editor with the suite renderer when selected and marks the root as suite-owned', async () => {
    const harness = createHarness({ renderer: 'suite' })
    const { nativeRoot } = mountRoots(harness)
    const module = createLorebookWorkspaceModule()
    const styles = createStyleRegistry(harness.domApi).forModule(MODULE_ID as never)
    await module.start({ ...harness.ctx, styles } as SuiteModuleContext)
    await flush()

    const root = nativeRoot.querySelector('section[data-lumiverse-lorebook-workspace="true"]') as HTMLElement | null
    expect(root?.getAttribute('data-lumiverse-module')).toBe(MODULE_ID)
    expect(root?.getAttribute('data-spindle-ext-id')).toBe('lumiverse_suite')
    expect(root?.getAttribute('data-spindle-ext')).toBe(EXTENSION_UUID)
    expect(nativeRoot.querySelector('[data-lumiverse-lorebook-suite="table"]')).not.toBeNull()
    expect(nativeRoot.querySelector('[data-lumiverse-lorebook-suite="editor"]')).not.toBeNull()
    expect(root?.classList.contains('lw-suite')).toBe(true)
    expect(root?.classList.contains('lw-inpage')).toBe(true)
    expect(nativeRoot.querySelectorAll('tbody tr')).toHaveLength(2)
    expect(harness.surfacesWithId('world_book_entry_table')).toHaveLength(0)
    // The suite sheet is added through the styles API at mount time, before the first render completes.
    const sheets = [...harness.styleNodes].map(node => node.textContent ?? '')
    expect(sheets.some(css => css.includes('.lw-suite.lw-inpage'))).toBe(true)
    expect(sheets.some(css => /\.lw-suite \.lw-workspace(?![\w-])/.test(css))).toBe(false)
    await module.stop()
  })

  test('selecting a row in the suite table fills the suite editor', async () => {
    const harness = createHarness({ renderer: 'suite' })
    const { nativeRoot } = mountRoots(harness)
    const module = createLorebookWorkspaceModule()
    const styles = createStyleRegistry(harness.domApi).forModule(MODULE_ID as never)
    await module.start({ ...harness.ctx, styles } as SuiteModuleContext)
    await flush()

    const titleButton = [...nativeRoot.querySelectorAll('button.lw-link')]
      .find(button => button.textContent === 'Beta') as HTMLButtonElement | undefined
    expect(titleButton).toBeDefined()
    titleButton?.click()
    await flush()

    const title = nativeRoot.querySelector('[data-lumiverse-lorebook-suite="editor"] input[aria-label="Entry title"]') as HTMLInputElement | null
    expect(title?.value).toBe('Beta')
    await module.stop()
  })

  test('opens the half workspace from the input-bar action and closes it through the command flow', async () => {
    const harness = createHarness({ renderer: 'suite' })
    const { halfRoot } = mountRoots(harness)
    const module = createLorebookWorkspaceModule()
    const styles = createStyleRegistry(harness.domApi).forModule(MODULE_ID as never)
    await module.start({ ...harness.ctx, styles } as SuiteModuleContext)
    await flush()

    const action = harness.actions.get(HALF_ACTION_ID)
    expect(action?.listener).toBeDefined()
    action?.listener?.({ version: 1, bookId: 'book-1', source: 'entry_table', invocationId: 'inv-1' })
    await flush()

    expect(halfRoot.querySelector('[data-lumiverse-lorebook-mode="half"]')).not.toBeNull()
    expect(harness.surfacesWithId('lorebook.half.workspace')).toHaveLength(0)

    const close = halfRoot.querySelector('button[aria-label="Close lorebook workspace"]') as HTMLButtonElement | null
    expect(close).not.toBeNull()
    close?.click()
    await flush()
    expect(halfRoot.querySelector('[data-lumiverse-lorebook-mode="half"]')).toBeNull()
    await module.stop()
  })

  test('the core renderer setting keeps host surfaces for the table', async () => {
    const harness = createHarness({ renderer: 'core' })
    const { nativeRoot } = mountRoots(harness)
    const module = createLorebookWorkspaceModule()
    const styles = createStyleRegistry(harness.domApi).forModule(MODULE_ID as never)
    await module.start({ ...harness.ctx, styles } as SuiteModuleContext)
    await flush()

    expect(harness.surfacesWithId('world_book_entry_table')).toHaveLength(1)
    expect(nativeRoot.querySelector('[data-lumiverse-lorebook-suite="table"]')).toBeNull()
    // The core path keeps its own grid sheet, applied to the whole document rather than the scoped root.
    const sheets = [...harness.styleNodes].map(node => node.textContent ?? '')
    expect(sheets.some(css => css.includes('[data-lumiverse-lorebook-workspace="true"]'))).toBe(true)
    expect(sheets.some(css => css.includes('.lw-suite.lw-inpage'))).toBe(false)
    await module.stop()
  })

  test('falls back to the core half workspace and warns when the suite renderer throws', async () => {
    const harness = createHarness({ renderer: 'suite', worldBooksThrows: true })
    const { halfRoot } = mountRoots(harness)
    const warnings: unknown[][] = []
    const originalWarn = console.warn
    console.warn = (...args: unknown[]) => { warnings.push(args) }
    try {
      const module = createLorebookWorkspaceModule()
      const styles = createStyleRegistry(harness.domApi).forModule(MODULE_ID as never)
      await module.start({ ...harness.ctx, styles } as SuiteModuleContext)
      await flush()

      const action = harness.actions.get(HALF_ACTION_ID)
      action?.listener?.({ version: 1, bookId: 'book-1', source: 'entry_table', invocationId: 'inv-2' })
      await flush()

      expect(warnings.length).toBeGreaterThan(0)
      expect(String(warnings[0]?.[0])).toContain('falling back to the core surface')
      expect(harness.surfacesWithId('lorebook.half.workspace')).toHaveLength(1)
      expect(halfRoot.querySelector('[data-lumiverse-lorebook-mode="half"]')).toBeNull()
      await module.stop()
    } finally {
      console.warn = originalWarn
    }
  })
})
