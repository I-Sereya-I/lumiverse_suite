import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'

import { createPortraitDockModule } from '../../src/modules/portrait_dock'
import {
  defaultPortraitDockSettings,
  normalizePortraitDockRenderer,
  PORTRAIT_DOCK_RENDERER_KEY,
  PORTRAIT_DOCK_SETTINGS_KEY,
} from '../../src/modules/portrait_dock/settings-model'
import { PORTRAIT_DOCK_CSS } from '../../src/modules/portrait_dock/styles'
import type { PortraitDockSettings } from '../../src/modules/portrait_dock/types'
import type { SuiteModuleContext } from '../../src/suite'

type Listener = (payload: unknown) => void
type UnknownRecord = Record<string, unknown>

const SURFACE = '[data-surface-id="portrait_dock.workspace"]'
const SUITE_SURFACE = '[data-spindle-host-surface="portrait_dock.workspace"] [data-surface-id="portrait_dock.workspace"]'
const IMAGE = 'img.portrait-dock__image'
const CANONICAL_KEY = 'portraitDockSettings'
const SETTLE_MS = 10

let dom: JSDOM
let warnings: unknown[][]
let originalWarn: typeof console.warn

beforeEach(() => {
  dom = new JSDOM(`<!doctype html><html><body>
    <div data-lumiverse-surface="chat-body" id="body">
      <div data-lumiverse-surface="chat-column" id="column">
        <div data-lumiverse-surface="chat-column-inner" id="inner"></div>
      </div>
      <aside data-spindle-mount="chat_surface_side" id="mount"></aside>
    </div>
  </body></html>`)
  dom.window.document.getElementById('inner')!.style.setProperty('--lumiverse-chat-content-width', '600px')
  warnings = []
  originalWarn = console.warn
  console.warn = (...args: unknown[]) => { warnings.push(args) }
})

afterEach(() => {
  console.warn = originalWarn
  dom.window.close()
})

const settle = () => new Promise<void>(resolve => setTimeout(resolve, SETTLE_MS))

function settings(patch: Partial<PortraitDockSettings> = {}): PortraitDockSettings {
  const defaults = defaultPortraitDockSettings()
  const mode = patch.mode ?? defaults.mode
  return {
    ...defaults,
    ...patch,
    mode,
    dockSide: patch.dockSide ?? (mode === 'side-left' ? 'left' : mode === 'side-right' ? 'right' : 'floating'),
    rect: { ...defaults.rect, ...(patch.rect ?? {}) },
  }
}

function rectFor(element: Element) {
  const isBody = element.getAttribute('data-lumiverse-surface') === 'chat-body'
  const width = isBody ? 1000 : 0
  const height = isBody ? 800 : 0
  return { x: 0, y: 0, left: 0, top: 0, width, height }
}

interface ActiveState {
  chatId: string | null
  characterId: string | null
  avatarImageId?: string | null
}

interface HarnessOptions {
  saved?: unknown
  canonical?: unknown
  renderer?: 'suite' | 'core'
  active?: ActiveState
  character?: UnknownRecord
  failFirstMount?: boolean
}

function createHarness(options: HarnessOptions = {}) {
  const doc = dom.window.document
  const mountEl = doc.getElementById('mount')!
  const values = new Map<string, unknown>()
  if (options.saved !== undefined) values.set(PORTRAIT_DOCK_SETTINGS_KEY, options.saved)
  // Suite is opt-in: the harness seeds `suite` unless a test passes `renderer: undefined` to leave the row absent.
  const renderer = 'renderer' in options ? options.renderer : 'suite'
  if (renderer !== undefined) values.set(PORTRAIT_DOCK_RENDERER_KEY, renderer)
  let canonical = options.canonical
  let active: ActiveState = options.active ?? { chatId: 'chat-1', characterId: 'char-1', avatarImageId: null }
  const character = options.character ?? { name: 'Aster', image_id: 'card-image' }
  const watchers = new Map<string, Set<Listener>>()
  const coreWatchers = new Set<Listener>()
  const stateListeners = new Set<Listener>()
  const settingWrites: Array<{ key: string; value: unknown }> = []
  const hostSurfaceCalls: string[] = []
  const mounts: string[] = []
  const styles: string[] = []
  let styleDisposals = 0
  let mountFailures = options.failFirstMount ? 1 : 0
  let injectFails = false
  const injections: Element[] = []

  const notify = (listeners: Iterable<Listener> | undefined, value: unknown) => {
    for (const listener of [...(listeners ?? [])]) listener(value)
  }

  const context = {
    moduleId: 'portrait_dock',
    settings: {
      get: async <T>(key: string) => values.get(key) as T | undefined,
      set: async <T>(key: string, value: T) => {
        values.set(key, value)
        settingWrites.push({ key, value: structuredClone(value) })
        notify(watchers.get(key), value)
      },
      remove: async (key: string) => { values.delete(key) },
      watch: <T>(key: string, listener: (value: T | undefined) => void) => {
        const set = watchers.get(key) ?? new Set<Listener>()
        set.add(listener as Listener)
        watchers.set(key, set)
        return () => set.delete(listener as Listener)
      },
      core: {
        get: <T>(_key: string) => canonical as T | undefined,
        watch: <T>(_key: string, listener: (value: T) => void) => {
          coreWatchers.add(listener as Listener)
          return () => coreWatchers.delete(listener as Listener)
        },
        list: () => [],
      },
    },
    styles: {
      add: (css: string) => {
        styles.push(css)
        return () => { styleDisposals += 1 }
      },
      clear: () => undefined,
      dispose: () => undefined,
      disposed: false,
      size: 0,
    },
    host: {
      extensionInstallationId: 'portrait-dock-suite-test',
      ui: {
        mount(point: string) {
          mounts.push(point)
          if (mountFailures > 0) {
            mountFailures -= 1
            throw new Error('MOUNT_FAILED')
          }
          if (point !== 'chat_surface_side') throw new Error(`unexpected mount: ${point}`)
          return mountEl
        },
        geometry: {
          getUiScale: () => 1,
          toLayoutPx: (value: number) => value,
          layoutViewportSize: () => ({ width: 1280, height: 800 }),
          layoutElementRect: (element: Element) => rectFor(element),
          createResizeController: () => ({ destroy: () => undefined }),
        },
      },
      dom: {
        inject(_target: string | Element, html: string) {
          if (injectFails) throw new Error('INJECT_FAILED')
          const holder = doc.createElement('div')
          holder.innerHTML = html
          const element = holder.firstElementChild!
          doc.body.append(element)
          injections.push(element)
          return element
        },
        uninject(element: Element) {
          element.remove()
          const index = injections.indexOf(element)
          if (index >= 0) injections.splice(index, 1)
        },
        addStyle: () => undefined,
      },
      state: {
        get: (selector: string) => (selector === 'chat.active' ? active : undefined),
        subscribe: (_selector: string, listener: Listener) => {
          stateListeners.add(listener)
          return () => stateListeners.delete(listener)
        },
      },
      events: {
        on: () => () => undefined,
        emit: () => undefined,
      },
      characters: {
        get: async (_id: string) => character,
      },
      getActiveChat: () => ({ chatId: active.chatId, characterId: active.characterId }),
      components: {
        mountHostSurface(_target: Element, id: string) {
          hostSurfaceCalls.push(id)
          return {
            update: () => undefined,
            on: () => () => undefined,
            destroy: () => undefined,
          }
        },
      },
    },
  } as unknown as SuiteModuleContext

  return {
    context,
    mounts,
    styles,
    hostSurfaceCalls,
    settingWrites,
    watchers,
    coreWatchers,
    stateListeners,
    get styleDisposals() { return styleDisposals },
    get injectionCount() { return injections.length },
    setRenderer(value: unknown) {
      values.set(PORTRAIT_DOCK_RENDERER_KEY, value)
      notify(watchers.get(PORTRAIT_DOCK_RENDERER_KEY), value)
    },
    setActive(next: ActiveState) {
      active = { avatarImageId: null, ...next }
      notify(stateListeners, active)
    },
    emitCanonical(value: unknown) {
      canonical = value
      notify(coreWatchers, value)
    },
    failInjections() { injectFails = true },
  }
}

function lastWrite(harness: ReturnType<typeof createHarness>): PortraitDockSettings | undefined {
  return harness.settingWrites.at(-1)?.value as PortraitDockSettings | undefined
}

function section(): HTMLElement | null {
  return dom.window.document.querySelector<HTMLElement>(SURFACE)
}

describe('portrait dock Suite renderer', () => {
  test('defaults to the core renderer when no renderer row exists', async () => {
    const harness = createHarness({ renderer: undefined, canonical: settings({ enabled: true }) })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()

    expect(harness.hostSurfaceCalls).toEqual(['portrait_dock.workspace'])
    expect(section()).toBeNull()
    expect(harness.styles).toEqual([])
    expect(warnings).toEqual([])
    await module.stop()
  })

  test('the seeded suite renderer marks the dock with core-compatible host-surface markers', async () => {
    const harness = createHarness({ renderer: 'suite', canonical: settings({ enabled: true }) })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()

    const root = section()!
    expect(dom.window.document.querySelector(SUITE_SURFACE)).toBe(root)
    expect(root.getAttribute('data-spindle-ext')).toBe('lumiverse_suite')
    expect(root.getAttribute('data-spindle-ext-id')).toBe('lumiverse_suite')
    expect(root.getAttribute('data-lumiverse-module')).toBe('portrait_dock')
    expect(root.getAttribute('data-mode')).toBe('side-right')
    expect(harness.mounts).toEqual(['chat_surface_side'])
    expect(harness.hostSurfaceCalls).toEqual([])
    expect(harness.styles).toEqual([PORTRAIT_DOCK_CSS])
    expect(warnings).toEqual([])
    await module.stop()

    expect(section()).toBeNull()
    expect(harness.styleDisposals).toBe(1)
  })

  test('renderer core mounts through the core host surface and never starts the Suite dock', async () => {
    const harness = createHarness({ renderer: 'core', canonical: settings({ enabled: true }) })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()

    expect(harness.hostSurfaceCalls).toEqual(['portrait_dock.workspace'])
    expect(section()).toBeNull()
    expect(harness.styles).toEqual([])
    expect(warnings).toEqual([])
    await module.stop()
  })

  test('keeps exactly one renderer active across a renderer switch', async () => {
    const harness = createHarness({ canonical: settings({ enabled: true }) })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()
    expect(dom.window.document.querySelectorAll(SURFACE)).toHaveLength(1)

    harness.setRenderer('core')
    await settle()
    expect(section()).toBeNull()
    expect(harness.hostSurfaceCalls).toEqual(['portrait_dock.workspace'])

    harness.setRenderer('suite')
    await settle()
    expect(dom.window.document.querySelectorAll(SURFACE)).toHaveLength(1)
    expect(harness.hostSurfaceCalls).toHaveLength(1)
    await module.stop()
  })

  test('falls back to the core renderer with a warning when the Suite mount fails during start', async () => {
    const harness = createHarness({ canonical: settings({ enabled: true }), failFirstMount: true })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()

    expect(warnings).toHaveLength(1)
    expect(String(warnings[0]?.[0])).toContain('portrait_dock suite renderer failed')
    expect(harness.hostSurfaceCalls).toEqual(['portrait_dock.workspace'])
    expect(harness.styleDisposals).toBe(1)
    await module.stop()
  })

  test('falls back to the core renderer with a warning when the Suite fails after start', async () => {
    const harness = createHarness({ canonical: settings({ enabled: true }) })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()
    expect(section()).not.toBeNull()

    // Moving to floating places the dock in the body; the injection then fails.
    harness.failInjections()
    harness.emitCanonical(settings({ enabled: true, mode: 'floating' }))
    await settle()

    expect(warnings).toHaveLength(1)
    expect(harness.hostSurfaceCalls).toEqual(['portrait_dock.workspace'])
    expect(section()).toBeNull()
    expect(harness.styleDisposals).toBe(1)
    await module.stop()
  })

  test('persists user changes to the private row and never writes the canonical blob', async () => {
    const harness = createHarness({ canonical: settings({ enabled: true }) })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()
    dom.window.document.querySelector<HTMLButtonElement>('.portrait-dock__control[data-portrait-action="pin"]')!.click()
    await settle()

    expect(harness.settingWrites.length).toBeGreaterThan(0)
    expect(harness.settingWrites.every(write => write.key === PORTRAIT_DOCK_SETTINGS_KEY)).toBe(true)
    expect(lastWrite(harness)?.pinned).toBe(false)
    await module.stop()
  })

  test('closing stays closed for the same chat and reopens for the next chat', async () => {
    const harness = createHarness({ canonical: settings({ enabled: true }), active: { chatId: 'chat-1', characterId: 'char-1' } })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()
    expect(section()?.getAttribute('data-open')).toBe('true')

    dom.window.document.querySelector<HTMLButtonElement>('.portrait-dock__control[data-portrait-action="close"]')!.click()
    await settle()
    expect(lastWrite(harness)?.open).toBe(false)

    harness.setActive({ chatId: 'chat-1', characterId: 'char-1' })
    await settle()
    expect(lastWrite(harness)?.open).toBe(false)
    expect(section()?.getAttribute('data-open')).toBe('false')

    harness.setActive({ chatId: 'chat-2', characterId: 'char-2' })
    await settle()
    expect(lastWrite(harness)?.open).toBe(true)
    expect(section()?.getAttribute('data-open')).toBe('true')
    await module.stop()
  })

  test('resolves the portrait with core precedence: avatar override, then card original, then card image', async () => {
    const harness = createHarness({
      canonical: settings({ enabled: true }),
      character: { name: 'Aster', image_id: 'card-image', original_image_id: 'card-original' },
    })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()
    expect(dom.window.document.querySelector(IMAGE)?.getAttribute('src')).toBe('/api/v1/images/card-original')

    harness.setActive({ chatId: 'chat-1', characterId: 'char-1', avatarImageId: 'override-image' })
    await settle()
    expect(dom.window.document.querySelector(IMAGE)?.getAttribute('src')).toBe('/api/v1/images/override-image')
    await module.stop()
  })

  test('restores the private row on reload and does not re-import canonical settings', async () => {
    const harness = createHarness({
      saved: settings({ enabled: true, mode: 'floating', open: true, rect: { x: 40, y: 60, width: 320, height: 420 } }),
      canonical: settings({ enabled: true, mode: 'side-left' }),
      active: { chatId: 'chat-1', characterId: 'char-1' },
    })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()

    expect(section()?.getAttribute('data-mode')).toBe('floating')
    expect(harness.settingWrites).toEqual([])
    await module.stop()
  })

  test('imports the canonical blob once when no private row exists yet', async () => {
    const harness = createHarness({ canonical: settings({ enabled: true, mode: 'side-left' }) })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()

    expect(section()?.getAttribute('data-mode')).toBe('side-left')
    expect(harness.settingWrites[0]?.key).toBe(PORTRAIT_DOCK_SETTINGS_KEY)
    expect(lastWrite(harness)?.mode).toBe('side-left')
    await module.stop()
  })

  test('merges only changed canonical fields into the private row', async () => {
    const harness = createHarness({ canonical: settings({ enabled: true, mode: 'side-right' }) })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()
    harness.emitCanonical(settings({ enabled: true, mode: 'side-left' }))
    await settle()

    expect(section()?.getAttribute('data-mode')).toBe('side-left')
    expect(lastWrite(harness)?.mode).toBe('side-left')
    await module.stop()
  })

  test('disabling from core tears the Suite dock down and stop removes every subscription', async () => {
    const harness = createHarness({ canonical: settings({ enabled: true }) })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()
    harness.emitCanonical(settings({ enabled: false }))
    await settle()

    expect(section()).toBeNull()
    expect(harness.styleDisposals).toBe(0)

    await module.stop()
    expect(harness.styleDisposals).toBe(1)
    expect(harness.coreWatchers.size).toBe(0)
    expect(harness.stateListeners.size).toBe(0)
    expect(harness.watchers.get(PORTRAIT_DOCK_RENDERER_KEY)?.size ?? 0).toBe(0)
  })

  test('claims image-preview intents while enabled and clears the preview on a chat change', async () => {
    const harness = createHarness({ canonical: settings({ enabled: true }) })
    const module = createPortraitDockModule({ view: dom.window as unknown as Window })

    await module.start(harness.context)
    await settle()

    const event = new dom.window.CustomEvent('lumiverse:intent:image-preview', {
      cancelable: true,
      detail: { imageUrl: 'https://images.test/preview.png', caption: 'Preview' },
    })
    dom.window.dispatchEvent(event)
    await settle()

    expect(event.defaultPrevented).toBe(true)
    expect(dom.window.document.querySelector(IMAGE)?.getAttribute('src')).toBe('https://images.test/preview.png')

    harness.setActive({ chatId: 'chat-2', characterId: 'char-2' })
    await settle()
    expect(dom.window.document.querySelector(IMAGE)?.getAttribute('src')).toBe('/api/v1/images/card-image')
    await module.stop()
  })

  test('reclaims the chat lane for a docked side portrait and reveals it once anchored', async () => {
    const harness = createHarness({ canonical: settings({ enabled: true, mode: 'side-left' }) })
    const module = createPortraitDockModule()

    await module.start(harness.context)
    await settle()

    const root = section()!
    // Body 1000px, constrained content 600px, 360px portrait: 80px of the portrait sits over the chat lane.
    expect(root.style.visibility).toBe('')
    expect(root.style.order).toBe('-1')
    expect(root.style.marginRight).toBe('-80px')
    expect(root.style.marginLeft).toBe('')
    await module.stop()
  })

  test('normalizes the renderer row so only the literal suite value selects suite', () => {
    expect(normalizePortraitDockRenderer('suite')).toBe('suite')
    expect(normalizePortraitDockRenderer('core')).toBe('core')
    expect(normalizePortraitDockRenderer(undefined)).toBe('core')
    expect(normalizePortraitDockRenderer('Suite')).toBe('core')
    expect(normalizePortraitDockRenderer(42)).toBe('core')
  })
})
