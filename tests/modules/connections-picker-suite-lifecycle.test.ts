import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { createConnectionsPickerModule } from '../../src/modules/connections_picker'
import { CONNECTIONS_PICKER_CSS } from '../../src/modules/connections_picker/styles'
import { CONNECTIONS_PICKER_RENDERER_KEY, CONNECTIONS_PICKER_SUITE_STATE_KEY } from '../../src/modules/connections_picker/suite-state'

const ACTION_ID = 'lumiverse_suite.connections_picker.open'
const CORE_KEY = 'connectionsPickerSettings'

let dom: JSDOM

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>')
  Object.assign(globalThis, { document: dom.window.document, window: dom.window })
})

afterEach(() => dom.window.close())

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0))
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

interface ActionRecord { readonly id: string; readonly options: Record<string, unknown>; readonly clicks: Set<() => void>; destroyed: number }
interface FloatRecord { readonly root: HTMLElement; readonly options: { width: number; height: number; tooltip: string; chromeless: boolean }; position: { x: number; y: number }; size: { width: number; height: number }; destroyed: number }
interface SurfaceRecord { readonly id: string; readonly props: Record<string, unknown>; destroyed: number }
interface StyleRecord { readonly css: string; removed: number }
interface ComboboxRecord { readonly props: Record<string, unknown>; update(next: Record<string, unknown>): void; destroy(): void }

const HOST_PROFILES = [
  { id: 'p1', name: 'Work OpenAI', provider: 'openai', model: 'gpt-4o', metadata: { tagIds: [] } },
  { id: 'p2', name: 'Claude Home', provider: 'anthropic', model: 'claude-3', metadata: {} },
  { id: 'p3', name: 'Roulette', provider: 'model_roulette', model: '', metadata: {} },
]

/**
 * The Suite renderer is seeded explicitly: `renderer` defaults to `'suite'`. Pass
 * `{ renderer: undefined }` to leave the setting unset and exercise the core default.
 */
interface ComposerRect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** Where the composer surface sits in layout px. The compact panel anchors to it. */
const DEFAULT_COMPOSER: ComposerRect = { x: 600, y: 700, width: 240, height: 40 }

function makeHarness(options: {
  renderer?: string
  failFloat?: boolean
  canonical?: unknown
  composer?: ComposerRect
  /** Layout-px viewport. Defaults to 1280x800. Change it with `setViewport`. */
  viewport?: { width: number; height: number }
  /** Hosts without the model combobox component: the picker must still show the model list. */
  noCombobox?: boolean
  /** The first N reads of the Suite state row reject, as a transient settings failure would. */
  failedSuiteReads?: number
} = {}) {
  const doc = dom.window.document
  const composerRect = options.composer ?? DEFAULT_COMPOSER
  let viewport = { width: options.viewport?.width ?? 1280, height: options.viewport?.height ?? 800 }
  let failedSuiteReads = options.failedSuiteReads ?? 0
  // The host's composer: core's launcher sits inside the InputArea surface, which the Suite anchors to.
  const composer = doc.createElement('div')
  composer.dataset.component = 'InputArea'
  const launcher = doc.createElement('button')
  launcher.dataset.lumiverseConnectionsLauncher = 'true'
  // The chat_actions mount lives inside the composer, next to the launcher.
  const actionsSlot = doc.createElement('span')
  composer.append(launcher, actionsSlot)
  doc.body.append(composer)
  const actions: ActionRecord[] = []
  const floats: FloatRecord[] = []
  const surfaces: SurfaceRecord[] = []
  const styles: StyleRecord[] = []
  const comboboxes: ComboboxRecord[] = []
  const emitted: Array<[string, unknown]> = []
  const connectionCalls: string[] = []
  const settingsStore = new Map<string, unknown>()
  const watchers = new Map<string, Set<(value: unknown) => void>>()
  const coreWatchers = new Set<(value: unknown) => void>()
  const stateListeners = new Set<(value: unknown) => void>()
  let coreValue: unknown = options.canonical
  let active: { activeProfileId: string; provider: string; model: string } = { activeProfileId: 'p1', provider: 'openai', model: 'gpt-4o' }
  const failFloat = options.failFloat ?? false

  const renderer = 'renderer' in options ? options.renderer : 'suite'
  if (renderer !== undefined) settingsStore.set(CONNECTIONS_PICKER_RENDERER_KEY, renderer)

  const listenersFor = (key: string): Set<(value: unknown) => void> => {
    let set = watchers.get(key)
    if (!set) {
      set = new Set()
      watchers.set(key, set)
    }
    return set
  }

  const settings = {
    get: async (key: string) => {
      if (key === CONNECTIONS_PICKER_SUITE_STATE_KEY && failedSuiteReads > 0) {
        failedSuiteReads -= 1
        throw new Error('settings unavailable')
      }
      return settingsStore.get(key)
    },
    set: async (key: string, value: unknown) => {
      settingsStore.set(key, value)
      for (const listener of [...listenersFor(key)]) listener(value)
    },
    remove: async (key: string) => { settingsStore.delete(key) },
    watch: (key: string, listener: (value: unknown) => void) => {
      const set = listenersFor(key)
      set.add(listener)
      return () => { set.delete(listener) }
    },
    core: {
      get: (key: string) => key === CORE_KEY ? coreValue : undefined,
      watch: (key: string, listener: (value: unknown) => void) => {
        if (key !== CORE_KEY) return () => undefined
        coreWatchers.add(listener)
        return () => { coreWatchers.delete(listener) }
      },
      list: () => [],
    },
  }

  const hostContext = {
    extensionInstallationId: 'lumiverse-suite-test',
    connections: {
      list: async () => HOST_PROFILES,
      get: async (id: string) => HOST_PROFILES.find(profile => profile.id === id),
      setActiveAcknowledged: async (id: string) => {
        connectionCalls.push(id)
        active = { activeProfileId: id, provider: 'anthropic', model: 'claude-3' }
        for (const listener of [...stateListeners]) listener(active)
      },
    },
    state: {
      get: (key: string) => key === 'connections.active' ? active : undefined,
      subscribe: (key: string, listener: (value: unknown) => void) => {
        if (key !== 'connections.active') return () => undefined
        stateListeners.add(listener)
        return () => { stateListeners.delete(listener) }
      },
    },
    components: {
      ...(options.noCombobox ? {} : {
        mountModelCombobox: (_target: unknown, comboOptions: Record<string, unknown>) => {
          const handle: ComboboxRecord = {
            props: { ...comboOptions },
            update(next: Record<string, unknown>) { Object.assign(handle.props, next) },
            destroy() {},
          }
          comboboxes.push(handle)
          return handle
        },
      }),
      mountHostSurface: (_root: unknown, id: string, props: Record<string, unknown>) => {
        const surface: SurfaceRecord = { id, props: { ...props }, destroyed: 0 }
        surfaces.push(surface)
        return {
          update: (next: Record<string, unknown>) => Object.assign(surface.props, next),
          destroy: () => { surface.destroyed++ },
          on: () => () => undefined,
        }
      },
    },
    ui: {
      mount: (point: string) => {
        if (point === 'chat_actions') return actionsSlot
        const node = doc.createElement('div')
        doc.body.append(node)
        return node
      },
      registerInputBarAction: (actionOptions: Record<string, unknown>) => {
        const action: ActionRecord = { id: String(actionOptions.id), options: actionOptions, clicks: new Set(), destroyed: 0 }
        actions.push(action)
        return {
          onClick: (listener: () => void) => {
            action.clicks.add(listener)
            return () => { action.clicks.delete(listener) }
          },
          destroy: () => { action.destroyed++ },
        }
      },
      createFloatWidget: (floatOptions: FloatRecord['options'] & { initialPosition: { x: number; y: number } }) => {
        if (failFloat) throw new Error('float widget unavailable')
        const root = doc.createElement('div')
        doc.body.append(root)
        const record: FloatRecord = {
          root,
          options: { width: floatOptions.width, height: floatOptions.height, tooltip: floatOptions.tooltip, chromeless: floatOptions.chromeless },
          position: { ...floatOptions.initialPosition },
          size: { width: floatOptions.width, height: floatOptions.height },
          destroyed: 0,
        }
        floats.push(record)
        return {
          root,
          moveTo: (x: number, y: number) => { record.position = { x, y } },
          getPosition: () => ({ ...record.position }),
          setSize: (width: number, height: number) => { record.size = { width, height } },
          onDragEnd: () => () => undefined,
          destroy: () => {
            record.destroyed++
            root.remove()
          },
        }
      },
      geometry: {
        layoutViewportSize: () => ({ ...viewport }),
        // Real host shape: { x, y, width, height }. Only the composer surface has a box; everything else measures as 0.
        layoutElementRect: (target: Element) => (target.getAttribute('data-component') === 'InputArea'
          ? { ...composerRect }
          : { x: 0, y: 0, width: 0, height: 0 }),
        toLayoutPx: (renderedPx: number) => renderedPx,
      },
    },
    host: { surfaces: { invoke: async () => undefined } },
  }

  const styleLifecycle = {
    add: (css: string) => {
      const record: StyleRecord = { css, removed: 0 }
      styles.push(record)
      return () => { record.removed++ }
    },
    clear: () => undefined,
    dispose: () => undefined,
    disposed: false,
    size: 0,
  }

  const context = {
    moduleId: 'connections_picker',
    settings,
    styles: styleLifecycle,
    host: hostContext,
    bus: { emit: (key: string, value: unknown) => { emitted.push([key, value]) } },
  } as never

  return {
    context,
    actions,
    floats,
    surfaces,
    styles,
    emitted,
    comboboxes,
    connectionCalls,
    settingsStore,
    /** Changes the layout viewport and fires the window resize event a real viewport change fires. */
    setViewport: (width: number, height: number) => {
      viewport = { width, height }
      dom.window.dispatchEvent(new dom.window.Event('resize'))
    },
    setSetting: (key: string, value: unknown) => settings.set(key, value),
    setCore: (value: unknown) => {
      coreValue = value
      for (const listener of [...coreWatchers]) listener(value)
    },
    clickAction: (index: number) => {
      for (const listener of [...(actions[index]?.clicks ?? [])]) listener()
    },
  }
}

const live = (actions: ActionRecord[]) => actions.filter(action => action.destroyed === 0)

async function withWarnings<T>(run: () => Promise<T>): Promise<{ readonly result: T; readonly warnings: unknown[][] }> {
  const warnings: unknown[][] = []
  const original = console.warn
  console.warn = (...args: unknown[]) => { warnings.push(args) }
  try {
    return { result: await run(), warnings }
  } finally {
    console.warn = original
  }
}

describe('connections picker suite lifecycle', () => {
  test('defaults to the core renderer: registers the action and clicking it mounts the core host surface', async () => {
    const h = makeHarness({ renderer: undefined })
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    expect(h.actions.map(action => action.id)).toEqual([ACTION_ID])
    expect(h.actions[0]!.options).toMatchObject({ placement: 'quick_toolbar', enabled: true, iconName: 'waypoints' })
    h.clickAction(0)
    expect(h.surfaces.map(surface => surface.id)).toEqual(['connections_picker.panel'])
    expect(h.floats).toHaveLength(0)
    await module.stop()
  })

  test('clicking the action opens the suite float with exactly one picker root', async () => {
    const h = makeHarness()
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    expect(h.floats).toHaveLength(1)
    expect(h.floats[0]!.options).toMatchObject({ chromeless: true, tooltip: 'Connections' })
    const roots = dom.window.document.querySelectorAll<HTMLElement>('[data-lumiverse-module="connections_picker"]')
    expect(roots).toHaveLength(1)
    expect(roots[0]!.dataset.spindleExt).toBe('lumiverse_suite')
    expect(roots[0]!.dataset.spindleExtId).toBe('lumiverse_suite')
    expect(roots[0]!.textContent).toContain('Claude Home')
    expect(roots[0]!.textContent).not.toContain('Roulette')
    expect(h.surfaces).toHaveLength(0)
    await module.stop()
    expect(h.floats[0]!.destroyed).toBe(1)
  })

  test('clicking the action again focuses the open panel instead of opening another', async () => {
    const h = makeHarness()
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    h.clickAction(0)
    expect(h.floats).toHaveLength(1)
    await module.stop()
  })

  test('activating a connection switches the host connection, records it and emits the selection', async () => {
    const h = makeHarness()
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    dom.window.document.querySelector<HTMLButtonElement>('[data-picker-key="card:p2"]')!.click()
    await flush()
    expect(h.connectionCalls).toEqual(['p2'])
    expect(h.emitted).toEqual([['connections/selected', { profileId: 'p2', modelId: 'claude-3' }]])
    const state = h.settingsStore.get(CONNECTIONS_PICKER_SUITE_STATE_KEY) as { recentProfileIds: string[] } | undefined
    expect(state?.recentProfileIds).toEqual(['p2'])
    await module.stop()
  })

  test('variant B reads the model list and saves a typed model through the connections REST API', async () => {
    const h = makeHarness()
    h.settingsStore.set(CONNECTIONS_PICKER_SUITE_STATE_KEY, { version: 1, variant: 'B', variantRects: {}, favoriteProfileIds: [], recentProfileIds: [] })
    const requests: Array<{ url: string; method: string; body: unknown }> = []
    const original = globalThis.fetch
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      requests.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined })
      const payload = url.endsWith('/models')
        ? { models: ['gpt-4o', 'gpt-5'], model_labels: {}, provider: 'openai' }
        : { id: 'p1' }
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }) as typeof fetch
    const module = createConnectionsPickerModule()
    try {
      await module.start(h.context)
      h.clickAction(0)
      await wait(20)
      expect(requests).toContainEqual({ url: '/api/v1/connections/p1/models', method: 'GET', body: undefined })
      const combobox = h.comboboxes.at(-1)!
      expect(combobox.props.models).toEqual(['gpt-4o', 'gpt-5'])
      const onChange = combobox.props.onChange as (value: string) => void
      onChange('gpt-5')
      await wait(500)
      expect(requests).toContainEqual({ url: '/api/v1/connections/p1', method: 'PUT', body: { model: 'gpt-5' } })
      expect(h.connectionCalls).toEqual(['p1'])
    } finally {
      globalThis.fetch = original
      await module.stop()
    }
  })

  test('the Close control destroys the panel and the action reopens it', async () => {
    const h = makeHarness()
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    dom.window.document.querySelector<HTMLButtonElement>('.connections-picker__close')!.click()
    expect(h.floats[0]!.destroyed).toBe(1)
    h.clickAction(0)
    expect(h.floats).toHaveLength(2)
    await module.stop()
  })

  test('the compact panel anchors above the composer launcher, centred on it', async () => {
    const h = makeHarness()
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    expect(h.floats[0]!.options).toMatchObject({ width: 360, height: 360 })
    expect(h.floats[0]!.position).toEqual({ x: 540, y: 340 })
    await module.stop()
  })

  test('the compact panel drops below the composer launcher when there is no room above', async () => {
    const h = makeHarness({ composer: { x: 600, y: 20, width: 240, height: 40 } })
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    expect(h.floats[0]!.position).toEqual({ x: 540, y: 60 })
    await module.stop()
  })

  test('only the header drags the panel: presses elsewhere do not reach the host', async () => {
    const h = makeHarness()
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    const doc = dom.window.document
    const header = doc.querySelector<HTMLElement>('.connections-picker__header')!
    const body = doc.querySelector<HTMLElement>('.connections-picker__body')!
    let reached = 0
    const onPress = () => { reached++ }
    doc.body.addEventListener('pointerdown', onPress)
    body.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }))
    expect(reached).toBe(0)
    header.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }))
    expect(reached).toBe(1)
    doc.body.removeEventListener('pointerdown', onPress)
    await module.stop()
  })

  test('the header controls are inline icons with accessible names, not text labels', async () => {
    const h = makeHarness()
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    const doc = dom.window.document
    for (const [selector, label] of [
      ['.connections-picker__close', 'Close connections picker'],
      ['.connections-picker__manage', 'Manage connections'],
      ['.connections-picker__search-toggle', 'Search connections'],
    ] as const) {
      const control = doc.querySelector<HTMLButtonElement>(selector)!
      expect(control.getAttribute('aria-label')).toBe(label)
      expect(control.title).toBe(label)
      expect(control.textContent).toBe('')
      expect(control.querySelector('svg.connections-picker__icon')).not.toBeNull()
    }
    await module.stop()
  })

  test('the compact search box sits behind a toggle and opens from it', async () => {
    const h = makeHarness()
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    const doc = dom.window.document
    const box = doc.querySelector<HTMLElement>('.connections-picker__search-box')!
    const toggle = doc.querySelector<HTMLButtonElement>('.connections-picker__search-toggle')!
    expect(box.hidden).toBe(true)
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    toggle.click()
    expect(box.hidden).toBe(false)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    toggle.click()
    expect(box.hidden).toBe(true)
    await module.stop()
  })

  test('renderer "core" hands the action to the core host surface', async () => {
    const h = makeHarness({ renderer: 'core' })
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    expect(live(h.actions).map(action => action.id)).toEqual([ACTION_ID])
    h.clickAction(0)
    expect(h.surfaces.map(surface => surface.id)).toEqual(['connections_picker.panel'])
    expect(h.floats).toHaveLength(0)
    await module.stop()
  })

  test('switching the renderer at runtime hands ownership between renderers exactly once', async () => {
    const h = makeHarness()
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    expect(live(h.actions)).toHaveLength(1)

    await h.setSetting(CONNECTIONS_PICKER_RENDERER_KEY, 'core')
    await flush()
    expect(h.actions[0]!.destroyed).toBe(1)
    expect(live(h.actions)).toHaveLength(1)
    expect(live(h.actions)[0]!.id).toBe(ACTION_ID)

    await h.setSetting(CONNECTIONS_PICKER_RENDERER_KEY, 'suite')
    await flush()
    expect(h.actions[1]!.destroyed).toBe(1)
    expect(live(h.actions)).toHaveLength(1)
    expect(live(h.actions)[0]!.id).toBe(ACTION_ID)
    await module.stop()
  })

  test('a Suite render failure warns and falls back to the core renderer', async () => {
    const h = makeHarness({ failFloat: true })
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    const { warnings } = await withWarnings(async () => {
      h.clickAction(0)
      await flush()
    })
    expect(warnings.some(args => String(args[0]).includes('falling back to the core renderer'))).toBe(true)
    expect(h.actions[0]!.destroyed).toBe(1)
    const core = live(h.actions)
    expect(core).toHaveLength(1)
    expect(core[0]!.id).toBe(ACTION_ID)
    h.clickAction(h.actions.indexOf(core[0]!))
    expect(h.surfaces.map(surface => surface.id)).toEqual(['connections_picker.panel'])
    await module.stop()
  })

  test('disabling the picker in the core settings removes the suite action until it is re-enabled', async () => {
    const h = makeHarness()
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.setCore({ enabled: false })
    await flush()
    expect(live(h.actions)).toHaveLength(0)
    h.setCore({ enabled: true })
    await flush()
    expect(live(h.actions)).toHaveLength(1)
    await module.stop()
  })

  test('stop removes the action, the open panel and the suite style, and is idempotent', async () => {
    const h = makeHarness()
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    await module.stop()
    await module.stop()
    expect(h.actions[0]!.destroyed).toBe(1)
    expect(h.floats[0]!.destroyed).toBe(1)
    expect(h.styles[0]!.removed).toBe(1)
  })
})

const SUITE_ROW = CONNECTIONS_PICKER_SUITE_STATE_KEY

/** A row as the host stores it: saved layouts, lists the Suite has not edited, and no edit flags. */
function storedRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    variant: 'A',
    variantRects: {
      A: { x: 547, y: 251, width: 520, height: 360 },
      C: { x: 247, y: 91, width: 1120, height: 680 },
    },
    favoriteProfileIds: [],
    recentProfileIds: [],
    ...overrides,
  }
}

/** Core's blob as the user's host holds it: "full" is the Suite's layout C, and the rect is core's own. */
const CORE_BLOB = {
  variant: 'full',
  positionInitialized: true,
  rect: { x: 164, y: 78, width: 1653, height: 887 },
  favoriteProfileIds: ['p1', 'p2'],
  recentProfileIds: ['p2'],
}

function groupIds(group: string): string[] {
  const section = dom.window.document.querySelector<HTMLElement>(`[data-connections-picker-group="${group}"]`)
  return Array.from(section?.querySelectorAll<HTMLElement>('[data-profile-id]') ?? []).map(row => row.dataset.profileId!)
}

function rootVariant(): string | undefined {
  return dom.window.document.querySelector<HTMLElement>('[data-lumiverse-module="connections_picker"]')?.dataset.connectionsPickerVariant
}

interface RestRequest { readonly url: string; readonly method: string; readonly body: unknown }

/** Replaces fetch for the connections REST routes and records every request. */
function mockConnectionsRest(requests: RestRequest[]): () => void {
  const original = globalThis.fetch
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    requests.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const payload = url.endsWith('/models')
      ? { models: ['gpt-4o', 'gpt-5'], model_labels: {}, provider: 'openai' }
      : { id: 'p1' }
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch
  return () => { globalThis.fetch = original }
}

describe('connections picker restart keeps the saved state', () => {
  test('a restart with core variant "full" keeps the saved variant and writes nothing', async () => {
    const h = makeHarness({ canonical: CORE_BLOB })
    const row = storedRow({ variant: 'A' })
    h.settingsStore.set(SUITE_ROW, row)
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    await flush()
    h.clickAction(0)
    await flush()
    expect(rootVariant()).toBe('A')
    await module.stop()
    // The same object means nothing was written: a write replaces the stored value with a new one.
    expect(h.settingsStore.get(SUITE_ROW)).toBe(row)
  })

  test('an unreadable row is not replaced by the seed; the change waits for a successful read', async () => {
    const h = makeHarness({ canonical: CORE_BLOB, failedSuiteReads: 1 })
    const row = storedRow({ variant: 'A' })
    h.settingsStore.set(SUITE_ROW, row)
    const module = createConnectionsPickerModule()
    const { warnings } = await withWarnings(async () => {
      await module.start(h.context)
      await flush()
      h.clickAction(0)
      await flush()
      // Toggling a favourite is a user write. With the row unknown it must not be saved over the stored row.
      dom.window.document.querySelector<HTMLButtonElement>('[data-picker-key="fav:all:p2"]')!.click()
      await flush()
    })
    expect(warnings.some(args => String(args[0]).includes('not loaded yet'))).toBe(true)
    expect(h.settingsStore.get(SUITE_ROW)).toBe(row)
    // The retry reads the row, adopts the saved variant and re-opens the panel with it.
    await wait(1700)
    expect(rootVariant()).toBe('A')
    expect(h.settingsStore.get(SUITE_ROW)).toBe(row)
    await module.stop()
  })
})

describe('connections picker favourites follow core until the Suite edits them', () => {
  test('a row without edit flags shows core favourites, and a Suite edit makes the Suite list authoritative', async () => {
    const h = makeHarness({ canonical: CORE_BLOB })
    h.settingsStore.set(SUITE_ROW, storedRow({ variant: 'C', favoriteProfileIds: [], recentProfileIds: [] }))
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    await flush()
    expect(groupIds('favorites')).toEqual(['p1', 'p2'])

    // The user removes Claude Home in the Suite: the list is the Suite's own from here on.
    dom.window.document.querySelector<HTMLButtonElement>('[data-picker-key="fav:favorites:p2"]')!.click()
    await flush()
    expect(groupIds('favorites')).toEqual(['p1'])

    // Core changes its list afterwards; the edited Suite list does not follow.
    h.setCore({ ...CORE_BLOB, favoriteProfileIds: ['p3'] })
    await flush()
    expect(groupIds('favorites')).toEqual(['p1'])
    const saved = h.settingsStore.get(SUITE_ROW) as { favoritesEdited: boolean; favoriteProfileIds: string[] }
    expect(saved.favoritesEdited).toBe(true)
    expect(saved.favoriteProfileIds).toEqual(['p1'])
    await module.stop()
  })
})

describe('connections picker layout C uses its saved rect', () => {
  test('C is fitted to a small viewport and returns to its saved rect when the viewport grows', async () => {
    const h = makeHarness({ viewport: { width: 600, height: 400 } })
    h.settingsStore.set(SUITE_ROW, storedRow({ variant: 'C' }))
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    await flush()
    expect(h.floats[0]!.size).toEqual({ width: 600, height: 400 })
    expect(h.floats[0]!.position).toEqual({ x: 0, y: 0 })

    h.setViewport(1600, 900)
    await flush()
    expect(h.floats[0]!.size).toEqual({ width: 1120, height: 680 })
    expect(h.floats[0]!.position).toEqual({ x: 247, y: 91 })
    await module.stop()
  })

  test('closing a panel that only fitted itself to the viewport keeps the saved rect', async () => {
    const h = makeHarness({ viewport: { width: 600, height: 400 } })
    const row = storedRow({ variant: 'C' })
    h.settingsStore.set(SUITE_ROW, row)
    const module = createConnectionsPickerModule()
    await module.start(h.context)
    h.clickAction(0)
    await flush()
    dom.window.document.querySelector<HTMLButtonElement>('.connections-picker__close')!.click()
    await flush()
    expect(h.settingsStore.get(SUITE_ROW)).toBe(row)
    await module.stop()
  })
})

describe('connections picker model list is read the same way in every layout that shows it', () => {
  for (const variant of ['B', 'C'] as const) {
    test(`variant ${variant} with the host combobox hands the read list to it`, async () => {
      const h = makeHarness()
      h.settingsStore.set(SUITE_ROW, storedRow({ variant }))
      const requests: RestRequest[] = []
      const restore = mockConnectionsRest(requests)
      const module = createConnectionsPickerModule()
      try {
        await module.start(h.context)
        h.clickAction(0)
        await wait(20)
        expect(requests).toContainEqual({ url: '/api/v1/connections/p1/models', method: 'GET', body: undefined })
        expect(h.comboboxes.at(-1)!.props.models).toEqual(['gpt-4o', 'gpt-5'])
      } finally {
        restore()
        await module.stop()
      }
    })

    test(`variant ${variant} without the host combobox shows the same list in the native picker`, async () => {
      const h = makeHarness({ noCombobox: true })
      h.settingsStore.set(SUITE_ROW, storedRow({ variant }))
      const requests: RestRequest[] = []
      const restore = mockConnectionsRest(requests)
      const module = createConnectionsPickerModule()
      try {
        await module.start(h.context)
        h.clickAction(0)
        await wait(20)
        expect(requests).toContainEqual({ url: '/api/v1/connections/p1/models', method: 'GET', body: undefined })
        const select = dom.window.document.querySelector<HTMLSelectElement>('.connections-picker__model-select')
        expect(select).not.toBeNull()
        expect(Array.from(select!.options).map(option => option.value)).toEqual(['gpt-4o', 'gpt-5'])
        expect(select!.value).toBe('gpt-4o')
        expect(dom.window.document.body.textContent).not.toContain('Model list unavailable')

        select!.value = 'gpt-5'
        select!.dispatchEvent(new dom.window.Event('change'))
        await wait(500)
        expect(requests).toContainEqual({ url: '/api/v1/connections/p1', method: 'PUT', body: { model: 'gpt-5' } })
      } finally {
        restore()
        await module.stop()
      }
    })
  }
})
