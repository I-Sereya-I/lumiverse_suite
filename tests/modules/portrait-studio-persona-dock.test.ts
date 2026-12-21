import { afterEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'

import type { SuiteModuleContext } from '../../src/suite'
import { createPortraitStudioModule } from '../../src/modules/portrait_studio'
import { PORTRAIT_STUDIO_SETTINGS_KEY } from '../../src/modules/portrait_studio/settings-model'

const INTENT = 'lumiverse:intent:image-preview'
const PERSONA_URL = '/api/v1/personas/p1/avatar?chat_id=c1&variant=original&v=1'
const CHARACTER_URL = '/api/v1/images/img-character'

const cleanups: Array<() => void> = []
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup() })

function harness(options: { chatBody?: boolean } = {}) {
  const surfaceSize = { width: 1920, height: 904 }
  const dom = new JSDOM('<!doctype html><body></body>')
  // Global events run through this window so other suites' DOM shims cannot interfere.
  const overrides: Record<string, unknown> = {
    document: dom.window.document,
    CustomEvent: dom.window.CustomEvent,
    addEventListener: dom.window.addEventListener.bind(dom.window),
    removeEventListener: dom.window.removeEventListener.bind(dom.window),
    dispatchEvent: dom.window.dispatchEvent.bind(dom.window),
    fetch: async () => new Response('{}', { status: 404 }),
  }
  const previous = new Map(Object.keys(overrides).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(overrides)) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
  }
  cleanups.push(() => {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  })

  const stored = new Map<string, unknown>()
  const widgets: Array<{ root: HTMLElement; visible: boolean; destroyed: boolean; x?: number; width?: number; dragEnd?: (pos: { x: number; y: number }) => void }> = []
  const state: Record<string, unknown> = {
    'chat.active': { chatId: 'c1', characterId: 'ch1', avatarImageId: null },
    'persona.activeId': 'p1',
  }
  const host = {
    state: { get: (selector: string) => state[selector], subscribe: () => () => undefined },
    events: { on: () => () => undefined },
    getActiveChat: () => state['chat.active'],
    ui: {
      ...(options.chatBody ? chatSurface(dom, surfaceSize) : {}),
      createFloatWidget: (options: { width: number; initialPosition: { x: number } }) => {
        const widget: (typeof widgets)[number] = { root: dom.window.document.createElement('div'), visible: true, destroyed: false, x: options.initialPosition.x, width: options.width }
        widgets.push(widget)
        return {
          root: widget.root,
          moveTo: (x: number) => { widget.x = x },
          getPosition: () => ({ x: 0, y: 0 }),
          setSize: (width: number) => { widget.width = width },
          setVisible: (visible: boolean) => { widget.visible = visible },
          destroy: () => { widget.destroyed = true },
          onDragEnd: (callback: (pos: { x: number; y: number }) => void) => { widget.dragEnd = callback; return () => undefined },
        }
      },
    },
  }
  const settings = {
    get: async (key: string) => stored.get(key),
    set: async (key: string, value: unknown) => { stored.set(key, value) },
    watch: () => () => undefined,
    core: { get: () => undefined, watch: () => () => undefined },
  }
  const context = {
    moduleId: 'portrait_studio',
    settings,
    styles: { add: () => () => undefined },
    host,
    bus: {},
  } as unknown as SuiteModuleContext
  return { context, stored, widgets, dom, surface: surfaceSize }
}

/** A chat body like ChatView's: a constrained 1400px column in a 1920px row, plus the chat_surface_side mount. */
function chatSurface(dom: JSDOM, size: { width: number; height: number }) {
  const document = dom.window.document
  const body = document.createElement('div')
  body.dataset.lumiverseSurface = 'chat-body'
  const column = document.createElement('div')
  column.dataset.lumiverseSurface = 'chat-column'
  const inner = document.createElement('div')
  inner.dataset.lumiverseSurface = 'chat-column-inner'
  inner.style.setProperty('--lumiverse-chat-content-width', '1400px')
  const mount = document.createElement('div')
  mount.dataset.spindleMount = 'chat_surface_side'
  column.append(inner)
  body.append(column, mount)
  document.body.append(body)
  return {
    mount: (point: string) => (point === 'chat_surface_side' ? mount : undefined),
    geometry: {
      toLayoutPx: (value: number) => value,
      layoutViewportSize: () => ({ width: size.width, height: size.height + 41 }),
      layoutElementRect: (element: Element) => (element === body ? { x: 0, y: 41, ...size } : { x: 0, y: 0, width: 0, height: 0 }),
    },
  }
}

function pointer(dom: JSDOM, target: EventTarget, type: string, x: number, y: number) {
  target.dispatchEvent(new dom.window.MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true }))
}

function dispatch(imageUrl: string) {
  const event = new CustomEvent(INTENT, { detail: { imageUrl, caption: 'Someone', source: 'bubble-message-avatar' }, cancelable: true })
  globalThis.dispatchEvent(event)
  return event
}

function nativeDock() {
  const seen: string[] = []
  const listener = (event: Event) => {
    seen.push((event as CustomEvent<{ imageUrl: string }>).detail.imageUrl)
    event.preventDefault()
  }
  globalThis.addEventListener(INTENT, listener)
  cleanups.push(() => globalThis.removeEventListener(INTENT, listener))
  return seen
}

describe('portrait studio persona dock routing', () => {
  test('persona avatar clicks open the persona dock and never reach the native dock', async () => {
    const { context, stored, widgets } = harness()
    const module = createPortraitStudioModule()
    await module.start(context)
    cleanups.push(() => { void module.stop() })
    const native = nativeDock()

    const personaEvent = dispatch(PERSONA_URL)
    expect(personaEvent.defaultPrevented).toBe(true)
    expect(native).toEqual([])
    const saved = stored.get(PORTRAIT_STUDIO_SETTINGS_KEY) as { personaDock: { enabled: boolean; open: boolean } }
    expect(saved.personaDock.enabled).toBe(true)
    expect(saved.personaDock.open).toBe(true)
    expect(widgets.some(widget => widget.visible && !widget.destroyed)).toBe(true)
    const layer = widgets[0]!.root.querySelector('.lps-pdock .lps-dock__layer')
    expect(layer).not.toBeNull()
    // The host content root has no height, so the dock must size itself.
    const dock = widgets[0]!.root.querySelector<HTMLElement>('.lps-pdock')!
    expect(dock.style.height).toMatch(/^\d+px$/)
    expect(dock.style.width).toMatch(/^\d+px$/)

    dispatch(CHARACTER_URL)
    expect(native).toEqual([CHARACTER_URL])
  })

  test('a docked portrait joins the chat body like the native dock and drags across sides', async () => {
    const { context, stored, widgets, dom } = harness({ chatBody: true })
    const module = createPortraitStudioModule()
    await module.start(context)
    cleanups.push(() => { void module.stop() })
    dispatch(PERSONA_URL)
    const saved = () => stored.get(PORTRAIT_STUDIO_SETTINGS_KEY) as { personaDock: { side: string; rect: { y: number; width: number } } }
    expect(saved().personaDock.side).toBe('left')

    const mount = dom.window.document.querySelector('[data-spindle-mount="chat_surface_side"]')!
    const dock = mount.querySelector<HTMLElement>('.lps-pdock')!
    expect(dock).not.toBeNull()
    expect(dock.dataset.host).toBe('side')
    // Pinned to the body edge, not laid out after other row items: the native dock docked on the
    // same side once pushed it 34px in (its own share of the row), leaving a hole at the edge.
    expect(dock.style.left).toBe('0px')
    expect(dock.style.order).toBe('')
    const lane = mount.querySelector<HTMLElement>('.lps-pdock-lane')!
    expect(lane.style.order).toBe('-2')
    // 260px gutters on each side of the 1400px column absorb a 260px portrait, so it reserves nothing.
    expect(lane.style.width).toBe('0px')
    expect(widgets.some(widget => widget.visible)).toBe(false)

    const startY = saved().personaDock.rect.y
    pointer(dom, dock, 'pointerdown', 100, 300)
    pointer(dom, dom.window.document, 'pointermove', 1600, 330)
    expect(dock.style.transform).toBe('translate(1500px, 30px)')
    pointer(dom, dom.window.document, 'pointerup', 1600, 330)
    await Promise.resolve()
    expect(dock.style.transform).toBe('')
    expect(saved().personaDock.side).toBe('right')
    expect(saved().personaDock.rect.y).toBe(startY + 30)
    expect(dock.style.left).toBe('')
    expect(dock.style.right).toBe('0px')
    expect(lane.style.order).toBe('2')

    // Set to keep its side: the same drag only moves it along the lane.
    const current = stored.get(PORTRAIT_STUDIO_SETTINGS_KEY) as Record<string, Record<string, unknown>>
    stored.set(PORTRAIT_STUDIO_SETTINGS_KEY, { ...current, personaDock: { ...current.personaDock, dockedDrag: 'keep-side' } })
    await module.stop()
    const restarted = createPortraitStudioModule()
    await restarted.start(context)
    cleanups.push(() => { void restarted.stop() })
    dispatch(PERSONA_URL)
    expect(mount.querySelectorAll('.lps-pdock').length).toBe(1)
    expect(mount.querySelectorAll('.lps-pdock-lane').length).toBe(1)
    const again = mount.querySelector<HTMLElement>('.lps-pdock')!
    expect(again).not.toBe(dock)
    pointer(dom, again, 'pointerdown', 1700, 300)
    pointer(dom, dom.window.document, 'pointermove', 100, 300)
    pointer(dom, dom.window.document, 'pointerup', 100, 300)
    await Promise.resolve()
    expect(saved().personaDock.side).toBe('right')
  })

  test('a docked portrait wider than the chat gutter reserves the overflow, as the native dock does', async () => {
    const { context, stored, dom } = harness({ chatBody: true })
    stored.set(PORTRAIT_STUDIO_SETTINGS_KEY, { personaDock: { enabled: true, open: true, side: 'left', rect: { x: 0, y: 96, width: 300, height: 400 } } })
    const module = createPortraitStudioModule()
    await module.start(context)
    cleanups.push(() => { void module.stop() })
    dispatch(PERSONA_URL)
    const lane = dom.window.document.querySelector<HTMLElement>('[data-spindle-mount="chat_surface_side"] .lps-pdock-lane')!
    // Native formula: min(300, 2 * (300 - 20 - 260)) = 40px of the row.
    expect(lane.style.width).toBe('40px')
  })

  test('opacity settings fade the portrait and can drop the frame entirely', async () => {
    const { context, stored, dom } = harness({ chatBody: true })
    stored.set(PORTRAIT_STUDIO_SETTINGS_KEY, { personaDock: { enabled: true, open: true, side: 'left', opacity: 0.5, frameOpacity: 0 } })
    const module = createPortraitStudioModule()
    await module.start(context)
    cleanups.push(() => { void module.stop() })
    dispatch(PERSONA_URL)
    const dock = dom.window.document.querySelector<HTMLElement>('[data-spindle-mount="chat_surface_side"] .lps-pdock')!
    expect(dock.style.getPropertyValue('--lps-dock-opacity')).toBe('0.5')
    expect(dock.style.getPropertyValue('--lps-frame-opacity')).toBe('0%')
    expect(dock.dataset.frame).toBe('none')
  })

  test('a docked portrait squeezed by a shorter window returns to its saved place when the window grows back', async () => {
    const { context, stored, dom, surface } = harness({ chatBody: true })
    stored.set(PORTRAIT_STUDIO_SETTINGS_KEY, { personaDock: { enabled: true, open: true, side: 'left', rect: { x: 0, y: 300, width: 256, height: 400 } } })
    const module = createPortraitStudioModule()
    await module.start(context)
    cleanups.push(() => { void module.stop() })
    dispatch(PERSONA_URL)
    const dock = dom.window.document.querySelector<HTMLElement>('[data-spindle-mount="chat_surface_side"] .lps-pdock')!
    expect(dock.style.top).toBe('300px')

    // Opening DevTools: the chat body drops to 646px tall, so the portrait moves up to fit.
    surface.height = 646 - 41
    globalThis.dispatchEvent(new dom.window.Event('resize'))
    expect(dock.style.top).toBe(`${646 - 41 - 400}px`)

    // Closing it: back to the saved place, not the squeezed one.
    surface.height = 904
    globalThis.dispatchEvent(new dom.window.Event('resize'))
    expect(dock.style.top).toBe('300px')
    const saved = stored.get(PORTRAIT_STUDIO_SETTINGS_KEY) as { personaDock: { rect: { y: number } } }
    expect(saved.personaDock.rect.y).toBe(300)
  })

  test('routing can be turned off and stops with the module', async () => {
    const { context, stored } = harness()
    stored.set(PORTRAIT_STUDIO_SETTINGS_KEY, { personaDock: { openFromAvatarClicks: false } })
    const module = createPortraitStudioModule()
    await module.start(context)
    const native = nativeDock()

    dispatch(PERSONA_URL)
    expect(native).toEqual([PERSONA_URL])

    await module.stop()
    stored.set(PORTRAIT_STUDIO_SETTINGS_KEY, { personaDock: { openFromAvatarClicks: true } })
    dispatch(PERSONA_URL)
    expect(native).toEqual([PERSONA_URL, PERSONA_URL])
  })
})
