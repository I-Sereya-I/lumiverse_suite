import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { createQuickToolbarModule } from '../../src/modules/quick_toolbar'
import { isQuickToolbarSurfacePressed } from '../../src/modules/quick_toolbar/host-adapter'
import { QUICK_TOOLBAR_RENDERER_SETTINGS_KEY } from '../../src/modules/quick_toolbar/renderer-mode'
import { createQuickToolbarRendererSwitch } from '../../src/modules/quick_toolbar/renderer-switch'
import { QUICK_TOOLBAR_CORE_SETTINGS_KEY, QUICK_TOOLBAR_SUITE_LAYOUT_KEY } from '../../src/modules/quick_toolbar/suite-layout'
import { CORE_TOOLBAR_HIDE_CSS } from '../../src/modules/quick_toolbar/suite-styles'
import { createQuickToolbarSuiteModule } from '../../src/modules/quick_toolbar/suite-module'
import { createStyleRegistry } from '../../src/shared/styles'
import type { SuiteModule } from '../../src/suite'

/*
 * Fake host shaped after the REAL frontend, not the npm type declarations:
 *  - ui.mount(point) returns the root Element (loader.ts mount): stamps
 *    data-spindle-extension-root / data-spindle-ext-id / data-spindle-mount-point,
 *    clears children once per point, and appends the root into the anchor.
 *  - dom.addStyle(css, options) returns a remover (dom-helper.ts addStyle). There is no `styles` namespace.
 *  - ctx.host.surfaces.list() is a sync array; subscribe returns an unsubscribe (host-surfaces.ts).
 *  - ctx.state.get / subscribe are top-level, sync, and reject unknown selector ids (state-selectors.ts).
 *  - ctx.settings: private get/set/remove are async, private watch is sync and returns an unsubscribe;
 *    settings.core.get is sync, and unknown core keys throw CORE_SETTING_UNKNOWN (settings-bridge.ts).
 *  - Private keys compose to `spindle:<manifest>:<module>:<key>` and must match the real segment patterns.
 */

const MANIFEST_ID = 'lumiverse_suite'
const EXTENSION_UUID = '6f1c2d3e-0000-4000-8000-000000000001'
const PRIVATE_PREFIX = 'spindle:'
const MODULE_PATTERN = /^[a-z][a-z0-9_]*$/
const SEGMENT_PATTERN = /^[A-Za-z0-9._-]+$/
const CORE_KEYS = new Set(['quickToolbarSettings'])

const V2_CANONICAL = {
  enabled: true,
  variant: 'v2-settings-adjacent',
  quickToolbarPlacement: 'chat_top_dock',
  visibleTabIds: [
    'profile',
    'connections',
    'council',
    'lorebook',
    'presets',
    'settings',
    'action-regenerate',
    'action-continue',
    'chat.scroll-to-top',
    'chat.select-messages',
    'chat.manage',
    'chat.new',
    'lumiverse_suite.lorebook.open_half',
    'lumiverse_suite.lorebook.open_enhanced',
    'action-delete-chat',
  ],
  iconOrder: [
    'profile',
    'connections',
    'council',
    'lorebook',
    'presets',
    'settings',
    'action-regenerate',
    'action-continue',
    'chat.scroll-to-top',
    'chat.select-messages',
    'chat.manage',
    'chat.new',
    'lumiverse_suite.lorebook.open_half',
    'lumiverse_suite.lorebook.open_enhanced',
    'action-delete-chat',
  ],
  rectVersion: 1,
  rect: { x: 24, y: 24, width: 0, height: 0 },
}

const SURFACES = [
  { kind: 'drawer_tab', id: 'profile', label: 'Profile' },
  { kind: 'drawer_tab', id: 'connections', label: 'Connections' },
  { kind: 'drawer_tab', id: 'presets', label: 'Presets' },
  { kind: 'command', id: 'action-regenerate', label: 'Regenerate' },
  { kind: 'command', id: 'action-delete-chat', label: 'Delete chat' },
]

let dom: JSDOM
let warnings: unknown[][]
const originalWarn = console.warn

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body><div class="chatToolbar" data-spindle-mount="chat_top_dock"></div></body></html>')
  warnings = []
  console.warn = (...args: unknown[]) => { warnings.push(args) }
})

afterEach(() => {
  console.warn = originalWarn
  dom.window.close()
})

function composePrivateKey(key: string): string {
  if (typeof key !== 'string' || key.length === 0) throw new Error(`SETTING_KEY_INVALID:${String(key)}`)
  const segments = key.split(':')
  if (segments.length !== 2 || segments.some(segment => !SEGMENT_PATTERN.test(segment))) {
    throw new Error(`SETTING_KEY_INVALID:${key}`)
  }
  if (!MODULE_PATTERN.test(segments[0] ?? '')) throw new Error(`SETTING_MODULE_INVALID:${segments[0] ?? ''}`)
  return `${PRIVATE_PREFIX}${MANIFEST_ID}:${key}`
}

interface RealShapedHostOptions {
  readonly renderer?: unknown
  readonly canonical?: unknown
  readonly overlay?: unknown
  /** Makes ui.mount throw, mirroring a host that refuses the mount. */
  readonly failMount?: boolean
  /** Replaces the surface catalog, for hosts that differ from the default fixture. */
  readonly surfaces?: unknown
  /** core.get returns a promise, as a promise-returning host would. */
  readonly coreGetAsync?: boolean
  /** The renderer setting read rejects, as a persistence failure would. */
  readonly rendererReadFails?: boolean
}

/** Builds the fake host. Typed loosely on purpose: the module reads it through the same paths as the real ctx. */
function realShapedHost(options: RealShapedHostOptions = {}) {
  const document = dom.window.document
  const privateStore = new Map<string, unknown>()
  const privateWatchers = new Map<string, Set<(value: unknown) => void>>()
  privateStore.set(composePrivateKey(QUICK_TOOLBAR_RENDERER_SETTINGS_KEY), options.renderer ?? 'suite')
  if (options.overlay !== undefined) privateStore.set(composePrivateKey(QUICK_TOOLBAR_SUITE_LAYOUT_KEY), options.overlay)
  let canonical: unknown = options.canonical ?? V2_CANONICAL
  const coreWatchers = new Set<(value: unknown) => void>()
  const surfaceListeners = new Set<(list: unknown[]) => void>()
  const invoked: unknown[] = []
  const mountRoots = new Map<string, HTMLElement>()
  const mountedPoints = new Set<string>()

  const attachMountRoots = () => {
    for (const [point, root] of mountRoots) {
      const anchor = document.querySelector(`[data-spindle-mount="${point}"]`)
      if (anchor && root.parentElement !== anchor) anchor.append(root)
    }
  }

  const selectors: Record<string, () => unknown> = {
    'ui.activeModal': () => ({ activeModal: null }),
    'ui.drawer': () => ({ open: false, tabId: null }),
    'ui.settings': () => ({ open: false, view: null }),
  }

  const surfaces = {
    list(kinds?: readonly string[]) {
      const allowed = kinds ? new Set(kinds) : undefined
      return SURFACES
        .filter(surface => !allowed || allowed.has(surface.kind))
        .map(surface => ({ ...surface, keywords: undefined }))
    },
    subscribe(handler: (list: unknown[]) => void) {
      surfaceListeners.add(handler)
      return () => { surfaceListeners.delete(handler) }
    },
    invoke(ref: unknown) { invoked.push(ref) },
    registerDeepLinkTarget() { return () => undefined },
  }

  const ctx = {
    frontendSessionId: 'session-1',
    host: {
      descriptorVersion: 1,
      lumiverseVersion: 'test',
      capabilities: {},
      extensionInstallationId: 'install-1',
      surfaces: options.surfaces ?? surfaces,
    },
    dom: {
      addStyle(css: string, _styleOptions?: { scope?: 'global' | 'root' }) {
        const style = document.createElement('style')
        style.setAttribute('data-spindle-ext', EXTENSION_UUID)
        style.textContent = css
        document.head.append(style)
        return () => { style.remove() }
      },
    },
    ui: {
      mount(point: string) {
        if (options.failMount) throw new Error('MOUNT_FAILED')
        let root = mountRoots.get(point)
        if (!root) {
          root = document.createElement('div')
          root.setAttribute('data-spindle-extension-root', EXTENSION_UUID)
          root.setAttribute('data-spindle-ext-id', MANIFEST_ID)
          root.setAttribute('data-spindle-mount-point', point)
          mountRoots.set(point, root)
        }
        if (!mountedPoints.has(point)) {
          root.replaceChildren()
          mountedPoints.add(point)
        }
        attachMountRoots()
        return root
      },
      geometry: {
        getUiScale: () => 1,
        toLayoutPx: (renderedPx: number) => renderedPx,
        layoutViewportSize: () => ({ width: 1024, height: 768 }),
        layoutElementRect: (_element: Element) => ({ x: 0, y: 0, width: 0, height: 0 }),
      },
      events: {},
    },
    state: {
      get(id: string) {
        const read = Object.prototype.hasOwnProperty.call(selectors, id) ? selectors[id] : undefined
        if (!read) throw new Error(`SELECTOR_UNKNOWN:${id}`)
        return structuredClone(read())
      },
      subscribe(_id: string, _handler: (value: unknown) => void) { return () => undefined },
      list: () => [],
    },
    settings: {
      async get(key: string) {
        if (options.rendererReadFails && key === QUICK_TOOLBAR_RENDERER_SETTINGS_KEY) throw new Error('PERSISTENCE_UNAVAILABLE')
        return privateStore.get(composePrivateKey(key))
      },
      async set(key: string, value: unknown) {
        const storageKey = composePrivateKey(key)
        privateStore.set(storageKey, value)
        for (const watcher of privateWatchers.get(storageKey) ?? []) watcher(value)
      },
      async remove(key: string) { privateStore.delete(composePrivateKey(key)) },
      watch(key: string, callback: (value: unknown) => void) {
        const storageKey = composePrivateKey(key)
        let watchers = privateWatchers.get(storageKey)
        if (!watchers) {
          watchers = new Set()
          privateWatchers.set(storageKey, watchers)
        }
        watchers.add(callback)
        return () => { watchers?.delete(callback) }
      },
      core: {
        get(key: string) {
          if (!CORE_KEYS.has(key)) throw new Error(`CORE_SETTING_UNKNOWN:${key}`)
          return options.coreGetAsync ? Promise.resolve(canonical) : canonical
        },
        watch(key: string, callback: (value: unknown) => void) {
          if (!CORE_KEYS.has(key)) throw new Error(`CORE_SETTING_UNKNOWN:${key}`)
          coreWatchers.add(callback)
          return () => { coreWatchers.delete(callback) }
        },
        list: () => [...CORE_KEYS].map(key => ({ key, permission: null })),
        isReady: () => true,
      },
    },
    permissions: {
      async getGranted() { return [] as string[] },
      async request() { return [] as string[] },
    },
    onTeardown: () => () => undefined,
  }

  return {
    ctx,
    mountRoots,
    invoked,
    /** Simulates core pushing a new canonical blob (the core.watch channel). */
    setCanonical(next: unknown) {
      canonical = next
      for (const watcher of coreWatchers) watcher(next)
    },
    surfaceListeners,
  }
}

/** The Suite's own start context, built the way suite.ts builds it: styles come from createStyleRegistry(ctx.dom). */
function startContextFor(host: ReturnType<typeof realShapedHost>) {
  const styles = createStyleRegistry(host.ctx.dom).forModule('quick_toolbar')
  return {
    moduleId: 'quick_toolbar',
    settings: host.ctx.settings,
    styles,
    host: host.ctx,
    bus: undefined,
  }
}

function mountRootOf(host: ReturnType<typeof realShapedHost>): HTMLElement {
  const root = host.mountRoots.get('chat_top_dock')
  if (!root) throw new Error('chat_top_dock root was never created')
  return root
}

describe('quick toolbar Suite start against real host shapes', () => {
  test('start renders the toolbar into the chat_top_dock mount root with data-dock-fill="true"', async () => {
    const host = realShapedHost()
    const module = createQuickToolbarModule()

    await module.start(startContextFor(host) as never)

    const root = mountRootOf(host)
    expect(root.parentElement?.getAttribute('data-spindle-mount')).toBe('chat_top_dock')
    expect(root.getAttribute('data-dock-fill')).toBe('true')
    expect(root.getAttribute('data-spindle-ext-id')).toBe(MANIFEST_ID)
    const toolbar = root.querySelector('[data-lumiverse-module="quick_toolbar"]')
    expect(toolbar).not.toBeNull()
    expect(root.querySelectorAll('[data-quick-toolbar-action]').length).toBeGreaterThan(0)
    expect(root.querySelector('[data-quick-toolbar-action="profile"]')).not.toBeNull()
    expect(dom.window.document.head.innerHTML).toContain(CORE_TOOLBAR_HIDE_CSS.v2)
    expect(warnings).toEqual([])

    await module.stop()
    expect(root.querySelector('[data-lumiverse-module="quick_toolbar"]')).toBeNull()
    expect(root.hasAttribute('data-dock-fill')).toBe(false)
  })

  test('core.get and core.watch stay sync, and a later canonical push re-renders the toolbar', async () => {
    const host = realShapedHost({ canonical: { ...V2_CANONICAL, visibleTabIds: ['profile'], iconOrder: ['profile'] } })
    const module = createQuickToolbarModule()
    await module.start(startContextFor(host) as never)

    const root = mountRootOf(host)
    expect(root.querySelectorAll('[data-quick-toolbar-action]').length).toBeGreaterThan(0)

    host.setCanonical({ ...V2_CANONICAL, enabled: false })
    expect(root.querySelector('[data-lumiverse-module="quick_toolbar"]')).toBeNull()
    expect(root.hasAttribute('data-dock-fill')).toBe(false)
    await module.stop()
  })

  test('a Suite start failure logs a [lumiverse_suite quick_toolbar] warning and falls back to core', async () => {
    const host = realShapedHost({ failMount: true })
    let coreStarts = 0
    const core: SuiteModule = {
      id: 'quick_toolbar',
      start() { coreStarts += 1 },
      stop() {},
    }
    const module = createQuickToolbarRendererSwitch({
      core,
      createSuite: onFatal => createQuickToolbarSuiteFor(onFatal),
    })

    await module.start(startContextFor(host) as never)

    expect(coreStarts).toBe(1)
    const messages = warnings.map(args => String(args[0]))
    expect(messages.some(message => message.startsWith('[lumiverse_suite quick_toolbar]'))).toBe(true)
    await module.stop()
  })

  test('a promise-returning core.get is awaited, so the canonical visible list is what renders', async () => {
    const host = realShapedHost({
      coreGetAsync: true,
      canonical: { ...V2_CANONICAL, visibleTabIds: ['presets'], iconOrder: ['presets'] },
    })
    const module = createQuickToolbarModule()

    await module.start(startContextFor(host) as never)

    const strip = mountRootOf(host).querySelector('.lumiverse-quick-toolbar__strip')
    expect(strip?.querySelector('[data-quick-toolbar-action="presets"]')).not.toBeNull()
    expect(strip?.querySelector('[data-quick-toolbar-action="connections"]')).toBeNull()
    await module.stop()
  })

  test('a renderer setting read failure logs a prefixed warning and starts the core renderer', async () => {
    const host = realShapedHost({ rendererReadFails: true })
    let coreStarts = 0
    const core: SuiteModule = {
      id: 'quick_toolbar',
      start() { coreStarts += 1 },
      stop() {},
    }
    const module = createQuickToolbarRendererSwitch({
      core,
      createSuite: onFatal => createQuickToolbarSuiteFor(onFatal),
    })

    await module.start(startContextFor(host) as never)

    expect(coreStarts).toBe(1)
    expect(warnings.some(args => String(args[0]).startsWith('[lumiverse_suite quick_toolbar]'))).toBe(true)
    await module.stop()
  })

  test('a missing or unreadable selector value reads as not pressed instead of throwing', () => {
    const missing = (() => undefined) as never
    const pressedDrawer = (() => ({ open: true, tabId: 'profile' })) as never

    expect(isQuickToolbarSurfacePressed({ kind: 'drawer_tab', id: 'profile' }, missing)).toBe(false)
    expect(isQuickToolbarSurfacePressed({ kind: 'settings_tab', id: 'profile' }, missing)).toBe(false)
    expect(isQuickToolbarSurfacePressed({ kind: 'modal', id: 'profile' }, missing)).toBe(false)
    expect(isQuickToolbarSurfacePressed({ kind: 'command', id: 'panel-profile' }, missing)).toBe(false)
    expect(isQuickToolbarSurfacePressed({ kind: 'drawer_tab', id: 'profile' }, pressedDrawer)).toBe(true)
  })

  test('a host without the surfaces API still starts and renders the native and canonical actions', async () => {
    const host = realShapedHost({ surfaces: undefined })
    const hostWithoutSurfaces = { ...host.ctx, host: { ...host.ctx.host, surfaces: undefined } }
    const module = createQuickToolbarModule()

    await module.start({ ...startContextFor(host), host: hostWithoutSurfaces } as never)

    const root = mountRootOf(host)
    expect(root.querySelector('[data-lumiverse-module="quick_toolbar"]')).not.toBeNull()
    expect(warnings.some(args => String(args[0]).startsWith('[lumiverse_suite quick_toolbar]'))).toBe(true)
    await module.stop()
  })
})

function createQuickToolbarSuiteFor(onFatal: (error: unknown) => void): SuiteModule {
  return createQuickToolbarSuiteModule({ onFatal })
}
