import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import type { QuickToolbarSurface } from '../../src/modules/quick_toolbar/host-adapter'
import { createQuickToolbarSuiteModule } from '../../src/modules/quick_toolbar/suite-module'
import { QUICK_TOOLBAR_SUITE_LAYOUT_KEY } from '../../src/modules/quick_toolbar/suite-layout'
import { CORE_TOOLBAR_HIDE_CSS } from '../../src/modules/quick_toolbar/suite-styles'

let dom: JSDOM

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>')
})

afterEach(() => dom.window.close())

const SURFACES: QuickToolbarSurface[] = [
  { kind: 'drawer_tab', id: 'profile', label: 'Profile' },
  { kind: 'drawer_tab', id: 'presets', label: 'Presets' },
  { kind: 'command', id: 'action-regenerate', label: 'Regenerate' },
  { kind: 'command', id: 'action-delete-chat', label: 'Delete chat' },
]

const V2_CANONICAL = {
  enabled: true,
  variant: 'v2-settings-adjacent',
  quickToolbarPlacement: 'floating',
  visibleTabIds: ['profile', 'presets', 'command:action-regenerate'],
  iconOrder: ['profile', 'presets', 'command:action-regenerate'],
  rectVersion: 1,
  rect: { x: 24, y: 24, width: 0, height: 0 },
}

function flush() {
  return new Promise(resolve => setTimeout(resolve, 0))
}

function harness(init: { canonical?: unknown; overlay?: unknown; granted?: string[]; allowRequest?: boolean } = {}) {
  const document = dom.window.document
  const mounts = new Map<string, HTMLElement>()
  const mountCalls: string[] = []
  const state = {
    canonical: init.canonical as unknown,
    overlay: init.overlay as unknown,
    failMount: false,
    granted: [...(init.granted ?? [])],
    allowRequest: init.allowRequest ?? false,
  }
  const invoked: unknown[] = []
  const requests: string[][] = []
  const sets: Array<{ key: string; value: unknown }> = []
  const coreWatchers: Array<(value: unknown) => void> = []
  const layoutWatchers: Array<(value: unknown) => void> = []
  const surfaceHandlers: Array<(list: QuickToolbarSurface[]) => void> = []
  const cssAdded: string[] = []
  let cssDisposed = 0

  const context = {
    moduleId: 'quick_toolbar',
    settings: {
      get: async (key: string) => (key === QUICK_TOOLBAR_SUITE_LAYOUT_KEY ? state.overlay : undefined),
      set: async (key: string, value: unknown) => {
        sets.push({ key, value })
        state.overlay = value
        for (const listener of layoutWatchers) listener(value)
      },
      remove: async () => undefined,
      watch: (key: string, listener: (value: unknown) => void) => {
        if (key === QUICK_TOOLBAR_SUITE_LAYOUT_KEY) layoutWatchers.push(listener)
        return () => undefined
      },
      core: {
        get: () => state.canonical,
        watch: (_key: string, listener: (value: unknown) => void) => {
          coreWatchers.push(listener)
          return () => undefined
        },
        list: () => [],
      },
    },
    styles: {
      add: (css: string) => {
        cssAdded.push(css)
        return () => { cssDisposed += 1 }
      },
      clear: () => undefined,
      dispose: () => undefined,
      disposed: false,
    },
    host: {
      ui: {
        mount: (point: string) => {
          if (state.failMount) throw new Error('MOUNT_FAILED')
          mountCalls.push(point)
          let element = mounts.get(point)
          if (!element) {
            element = document.createElement('div')
            element.setAttribute('data-spindle-mount', point)
            document.body.append(element)
            mounts.set(point, element)
          }
          return element
        },
      },
      host: {
        surfaces: {
          list: () => SURFACES,
          subscribe: (handler: (list: QuickToolbarSurface[]) => void) => {
            surfaceHandlers.push(handler)
            return () => undefined
          },
          invoke: (ref: unknown) => { invoked.push(ref) },
        },
      },
      state: {
        get: (id: string) => (id === 'ui.drawer' ? { open: false, tabId: null } : id === 'ui.settings' ? { open: false, view: null } : { activeModal: null }),
        subscribe: () => () => undefined,
      },
      permissions: {
        getGranted: async () => state.granted,
        request: async (permissions: string[]) => {
          requests.push(permissions)
          if (state.allowRequest) state.granted = [...state.granted, ...permissions]
          return state.granted
        },
      },
    },
  } as never

  return {
    context,
    mounts,
    mountCalls,
    state,
    invoked,
    requests,
    sets,
    coreWatchers,
    cssAdded,
    get cssDisposed() { return cssDisposed },
  }
}

function silentWarn() {
  const warnings: Array<{ message: string; error: unknown }> = []
  return { warnings, warn: (message: string, error: unknown) => { warnings.push({ message, error }) } }
}

describe('quick toolbar suite module', () => {
  test('renders the Suite toolbar into chat_top_dock with the dock fill marker and module styles', async () => {
    const h = harness({ canonical: V2_CANONICAL })
    const module = createQuickToolbarSuiteModule({ warn: silentWarn().warn })
    await module.start(h.context as never)

    expect(h.mountCalls).toEqual(['chat_top_dock'])
    const anchor = h.mounts.get('chat_top_dock')!
    expect(anchor.getAttribute('data-dock-fill')).toBe('true')
    expect(anchor.getAttribute('data-spindle-ext')).toBe('lumiverse_suite')
    expect(anchor.getAttribute('data-spindle-ext-id')).toBe('lumiverse_suite')
    const toolbar = anchor.querySelector('[data-component="QuickToolbar"]')
    expect(toolbar).not.toBeNull()
    const keys = [...anchor.querySelectorAll('[data-quick-toolbar-action]')].map(node => node.getAttribute('data-quick-toolbar-action'))
    expect(keys).toEqual(['profile', 'presets', 'command:action-regenerate'])
    expect(h.cssAdded.join('\n')).toContain('[data-lumiverse-module="quick_toolbar"]')
    await module.stop()
  })

  test('a press on a drawer action invokes the public host surface with its reference', async () => {
    const h = harness({ canonical: V2_CANONICAL })
    const module = createQuickToolbarSuiteModule({ warn: silentWarn().warn })
    await module.start(h.context as never)
    h.mounts.get('chat_top_dock')!.querySelector<HTMLButtonElement>('[data-quick-toolbar-action="profile"]')!.click()
    await flush()
    expect(h.invoked).toEqual([{ kind: 'drawer_tab', id: 'profile' }])
    await module.stop()
  })

  test('a permission-gated command is invoked only after the grant is obtained', async () => {
    const denied = harness({ canonical: V2_CANONICAL })
    const deniedWarnings = silentWarn()
    const deniedModule = createQuickToolbarSuiteModule({ warn: deniedWarnings.warn })
    await deniedModule.start(denied.context as never)
    denied.mounts.get('chat_top_dock')!.querySelector<HTMLButtonElement>('[data-quick-toolbar-action="command:action-regenerate"]')!.click()
    await flush()
    expect(denied.requests).toEqual([['generation']])
    expect(denied.invoked).toEqual([])
    expect(deniedWarnings.warnings).toHaveLength(1)
    await deniedModule.stop()

    const granted = harness({ canonical: V2_CANONICAL, granted: ['generation'] })
    const grantedModule = createQuickToolbarSuiteModule({ warn: silentWarn().warn })
    await grantedModule.start(granted.context as never)
    granted.mounts.get('chat_top_dock')!.querySelector<HTMLButtonElement>('[data-quick-toolbar-action="command:action-regenerate"]')!.click()
    await flush()
    expect(granted.requests).toEqual([])
    expect(granted.invoked).toEqual([{ kind: 'command', id: 'action-regenerate' }])
    await grantedModule.stop()
  })

  test('customize hides an action, persists the overlay, and removes it from the strip', async () => {
    const h = harness({ canonical: V2_CANONICAL })
    const module = createQuickToolbarSuiteModule({ warn: silentWarn().warn })
    await module.start(h.context as never)
    const anchor = h.mounts.get('chat_top_dock')!
    anchor.querySelector<HTMLButtonElement>('.lumiverse-quick-toolbar__customize-open')!.click()
    anchor.querySelector<HTMLButtonElement>('[data-action-id="presets"]')!.click()
    await flush()

    expect(h.sets).toHaveLength(1)
    expect(h.sets[0]!.key).toBe(QUICK_TOOLBAR_SUITE_LAYOUT_KEY)
    // Catalog ids the stored order never saw are persisted as hidden, so they cannot appear by accident.
    expect(h.sets[0]!.value).toMatchObject({ hiddenActionIds: expect.arrayContaining(['command:action-delete-chat', 'presets']) })
    expect(anchor.querySelector('[data-quick-toolbar-action="presets"]')).toBeNull()
    expect(anchor.querySelector('[data-quick-toolbar-action="profile"]')).not.toBeNull()
    await module.stop()
  })

  test('keeps the Suite V2 mounted over core\'s docked toolbar and hides core\'s root while mounted', async () => {
    const h = harness({ canonical: { ...V2_CANONICAL, quickToolbarPlacement: 'chat_top_dock' } })
    const module = createQuickToolbarSuiteModule({ warn: silentWarn().warn })
    await module.start(h.context as never)
    expect(h.mountCalls).toEqual(['chat_top_dock'])
    expect(h.cssAdded).toContain(CORE_TOOLBAR_HIDE_CSS.v2)
    expect(h.mounts.get('chat_top_dock')!.querySelector('[data-quick-toolbar-action="profile"]')).not.toBeNull()
    await module.stop()
  })

  test('V1 renders into chat_surface_side without the dock fill marker', async () => {
    const h = harness({ canonical: { ...V2_CANONICAL, variant: 'v1-free', rect: { x: 40, y: 50, width: 0, height: 0 } } })
    const module = createQuickToolbarSuiteModule({ warn: silentWarn().warn })
    await module.start(h.context as never)
    expect(h.mountCalls).toEqual(['chat_surface_side'])
    const side = h.mounts.get('chat_surface_side')!
    expect(side.hasAttribute('data-dock-fill')).toBe(false)
    const toolbar = side.querySelector<HTMLElement>('[data-component="QuickToolbar"]')
    expect(toolbar?.getAttribute('data-quick-toolbar-variant')).toBe('v1')
    expect(toolbar?.style.left).toBe('40px')
    await module.stop()
  })

  test('stop removes the toolbar, the dock marker, and the injected styles', async () => {
    const h = harness({ canonical: V2_CANONICAL })
    const module = createQuickToolbarSuiteModule({ warn: silentWarn().warn })
    await module.start(h.context as never)
    const anchor = h.mounts.get('chat_top_dock')!
    await module.stop()
    expect(anchor.querySelector('[data-component="QuickToolbar"]')).toBeNull()
    expect(anchor.hasAttribute('data-dock-fill')).toBe(false)
    expect(anchor.hasAttribute('data-spindle-ext')).toBe(false)
    // Base Suite stylesheet plus the per-mount core-hide rule.
    expect(h.cssDisposed).toBe(2)
    await module.stop()
  })

  test('a render failure at runtime clears the toolbar and reports through onFatal', async () => {
    const h = harness({ canonical: V2_CANONICAL })
    const failures: unknown[] = []
    const module = createQuickToolbarSuiteModule({ onFatal: error => failures.push(error), warn: silentWarn().warn })
    await module.start(h.context as never)
    h.state.failMount = true
    h.coreWatchers[0]!({ ...V2_CANONICAL, variant: 'v1-free' })

    expect(failures).toHaveLength(1)
    expect((failures[0] as Error).message).toBe('MOUNT_FAILED')
    const anchor = h.mounts.get('chat_top_dock')!
    expect(anchor.querySelector('[data-component="QuickToolbar"]')).toBeNull()
    expect(anchor.hasAttribute('data-dock-fill')).toBe(false)
    await module.stop()
  })

  test('a start failure surfaces to the caller and leaves nothing mounted', async () => {
    const h = harness({ canonical: V2_CANONICAL })
    h.state.failMount = true
    const module = createQuickToolbarSuiteModule({ warn: silentWarn().warn })
    await expect(module.start(h.context as never)).rejects.toThrow('MOUNT_FAILED')
    expect(h.cssDisposed).toBe(2)
  })
})
