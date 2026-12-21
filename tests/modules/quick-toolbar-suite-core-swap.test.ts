import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import type { QuickToolbarSurface } from '../../src/modules/quick_toolbar/host-adapter'
import { QUICK_TOOLBAR_SUITE_LAYOUT_KEY } from '../../src/modules/quick_toolbar/suite-layout'
import { createQuickToolbarSuiteModule } from '../../src/modules/quick_toolbar/suite-module'
import { CORE_TOOLBAR_HIDE_CSS } from '../../src/modules/quick_toolbar/suite-styles'

let dom: JSDOM

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>')
})

afterEach(() => dom.window.close())

const SURFACES: QuickToolbarSurface[] = [
  { kind: 'drawer_tab', id: 'profile', label: 'Profile' },
  { kind: 'command', id: 'action-regenerate', label: 'Regenerate' },
]

const CANONICAL_V2 = {
  enabled: true,
  variant: 'v2-settings-adjacent',
  quickToolbarPlacement: 'chat_top_dock',
  visibleTabIds: ['profile', 'chat.scroll-to-top', 'chat.select-messages'],
  iconOrder: ['profile', 'chat.scroll-to-top', 'chat.select-messages'],
  rectVersion: 1,
  rect: { x: 24, y: 24, width: 0, height: 0 },
}

const CANONICAL_V1 = {
  ...CANONICAL_V2,
  variant: 'v1-free',
  quickToolbarPlacement: 'floating',
}

function flush() {
  return new Promise(resolve => setTimeout(resolve, 0))
}

/** Minimal Suite host: records every injected style and whether its disposer has run. */
function harness(init: { canonical?: unknown; overlay?: unknown } = {}) {
  const document = dom.window.document
  const mounts = new Map<string, HTMLElement>()
  const state = { canonical: init.canonical as unknown, overlay: init.overlay as unknown, failMount: false }
  const styles: Array<{ css: string; scope: unknown; live: boolean }> = []
  const coreWatchers: Array<(value: unknown) => void> = []
  const warnings: string[] = []

  const context = {
    moduleId: 'quick_toolbar',
    settings: {
      get: async (key: string) => (key === QUICK_TOOLBAR_SUITE_LAYOUT_KEY ? state.overlay : undefined),
      set: async (key: string, value: unknown) => {
        if (key === QUICK_TOOLBAR_SUITE_LAYOUT_KEY) state.overlay = value
      },
      remove: async () => undefined,
      watch: () => () => undefined,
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
      add: (css: string, options?: { scope?: unknown }) => {
        const entry = { css, scope: options?.scope, live: true }
        styles.push(entry)
        return () => { entry.live = false }
      },
      clear: () => undefined,
      dispose: () => undefined,
      disposed: false,
    },
    host: {
      ui: {
        mount: (point: string) => {
          if (state.failMount) throw new Error('MOUNT_FAILED')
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
          subscribe: () => () => undefined,
          invoke: () => undefined,
        },
      },
      state: {
        get: () => ({ open: false, tabId: null, view: null, activeModal: null }),
        subscribe: () => () => undefined,
      },
      permissions: {
        getGranted: async () => [],
        request: async () => [],
      },
    },
  } as never

  return {
    context,
    mounts,
    state,
    coreWatchers,
    warnings,
    /** CSS text of every style whose disposer has not run. */
    live: () => styles.filter(entry => entry.live).map(entry => entry.css),
    all: () => styles,
  }
}

function silentWarn(sink: string[]) {
  return (message: string) => { sink.push(message) }
}

/** The selector part of a `SELECTOR { display: none !important; }` rule. */
function selectorOf(css: string): string {
  return css.slice(0, css.indexOf(' {'))
}

/** Live styles that are exactly one of the core-hide rules (the base Suite stylesheet is not one). */
function hideRulesLive(h: { live(): string[] }): string[] {
  const rules: readonly string[] = Object.values(CORE_TOOLBAR_HIDE_CSS)
  return h.live().filter(css => rules.includes(css))
}

describe('quick toolbar suite hides core while mounted', () => {
  test('V2 mount adds the docked-core hide rule as a global style that is live only while mounted', async () => {
    const h = harness({ canonical: CANONICAL_V2 })
    const module = createQuickToolbarSuiteModule({ warn: silentWarn(h.warnings) })
    await module.start(h.context as never)

    expect(h.live()).toContain(CORE_TOOLBAR_HIDE_CSS.v2)
    expect(h.live()).not.toContain(CORE_TOOLBAR_HIDE_CSS.v1)
    expect(h.all().find(entry => entry.css === CORE_TOOLBAR_HIDE_CSS.v2)?.scope).toBe('global')

    await module.stop()
    expect(h.live()).toEqual([])
  })

  test('V1 mount adds only the floating-core hide rule', async () => {
    const h = harness({ canonical: CANONICAL_V1 })
    const module = createQuickToolbarSuiteModule({ warn: silentWarn(h.warnings) })
    await module.start(h.context as never)

    expect(h.live()).toContain(CORE_TOOLBAR_HIDE_CSS.v1)
    expect(h.live()).not.toContain(CORE_TOOLBAR_HIDE_CSS.v2)
    await module.stop()
    expect(h.live()).toEqual([])
  })

  test('a variant switch swaps the hide rule with the mount', async () => {
    const h = harness({ canonical: CANONICAL_V2 })
    const module = createQuickToolbarSuiteModule({ warn: silentWarn(h.warnings) })
    await module.start(h.context as never)

    h.coreWatchers[0]!(CANONICAL_V1)
    await flush()
    expect(hideRulesLive(h)).toEqual([CORE_TOOLBAR_HIDE_CSS.v1])

    await module.stop()
    expect(h.live()).toEqual([])
  })

  test('a disabled toolbar never adds the hide rule', async () => {
    const h = harness({ canonical: { ...CANONICAL_V2, enabled: false } })
    const module = createQuickToolbarSuiteModule({ warn: silentWarn(h.warnings) })
    await module.start(h.context as never)

    expect(h.mounts.size).toBe(0)
    expect(hideRulesLive(h)).toEqual([])
    await module.stop()
  })

  test('a runtime fallback removes the hide rule before core returns', async () => {
    const h = harness({ canonical: CANONICAL_V2 })
    const failures: unknown[] = []
    const module = createQuickToolbarSuiteModule({ onFatal: error => failures.push(error), warn: silentWarn(h.warnings) })
    await module.start(h.context as never)
    h.state.failMount = true

    h.coreWatchers[0]!(CANONICAL_V1)
    await flush()

    expect(failures).toHaveLength(1)
    expect(hideRulesLive(h)).toEqual([])
    await module.stop()
  })

  test('a failed start leaves no hide rule behind', async () => {
    const h = harness({ canonical: CANONICAL_V2 })
    h.state.failMount = true
    const module = createQuickToolbarSuiteModule({ warn: silentWarn(h.warnings) })

    await expect(module.start(h.context as never)).rejects.toThrow('MOUNT_FAILED')
    expect(h.live()).toEqual([])
  })
})

describe('hide selectors match only core roots', () => {
  function fixtureDocument() {
    const document = dom.window.document
    document.body.innerHTML = `
      <div data-spindle-mount="chat_top_dock">
        <div id="core-docked" data-component="QuickToolbar" data-quick-toolbar-placement="chat_top_dock"></div>
        <div id="suite-v2" data-component="QuickToolbar" data-spindle-ext="lumiverse_suite" data-spindle-ext-id="lumiverse_suite" data-lumiverse-module="quick_toolbar"></div>
      </div>
      <div id="core-floating" data-component="QuickToolbar" data-quick-toolbar-placement="floating"></div>
      <div id="suite-v1" data-component="QuickToolbar" data-spindle-ext-id="lumiverse_suite" data-lumiverse-module="quick_toolbar"></div>
    `
    return document
  }

  test('the V2 rule matches core docked root in chat_top_dock and never the Suite root or floating core root', () => {
    const document = fixtureDocument()
    const matched = Array.from(document.querySelectorAll(selectorOf(CORE_TOOLBAR_HIDE_CSS.v2))).map(node => node.id)
    expect(matched).toEqual(['core-docked'])
  })

  test('the V1 rule matches floating core root only, leaving docked core and every Suite root alone', () => {
    const document = fixtureDocument()
    const matched = Array.from(document.querySelectorAll(selectorOf(CORE_TOOLBAR_HIDE_CSS.v1))).map(node => node.id)
    expect(matched).toEqual(['core-floating'])
  })
})

describe('core-native proxies through the Suite toolbar', () => {
  test('scroll-to-top clicks core\'s own toolbar item when the native dock button is absent', async () => {
    const h = harness({ canonical: CANONICAL_V2 })
    const document = dom.window.document
    document.body.insertAdjacentHTML('beforeend', `
      <div id="core" data-component="QuickToolbar" data-quick-toolbar-placement="chat_top_dock">
        <button id="core-top" data-toolbar-action="chat.scroll-to-top">Top</button>
      </div>
    `)
    let clicks = 0
    document.getElementById('core-top')!.addEventListener('click', () => { clicks += 1 })

    const module = createQuickToolbarSuiteModule({ warn: silentWarn(h.warnings) })
    await module.start(h.context as never)
    const suiteItem = h.mounts.get('chat_top_dock')!.querySelector<HTMLButtonElement>('[data-quick-toolbar-action="chat.scroll-to-top"]')
    expect(suiteItem).not.toBeNull()
    suiteItem!.click()

    expect(clicks).toBe(1)
    expect(h.warnings).toEqual([])
    await module.stop()
  })

  test('select-messages shows the native pressed state and clicks the native dock button', async () => {
    const h = harness({ canonical: CANONICAL_V2 })
    const document = dom.window.document
    document.body.insertAdjacentHTML('beforeend', `
      <div data-spindle-mount="chat_top_dock">
        <button id="native-select" aria-pressed="true"><svg class="lucide lucide-list-checks"></svg></button>
      </div>
    `)
    let clicks = 0
    document.getElementById('native-select')!.addEventListener('click', () => { clicks += 1 })

    const module = createQuickToolbarSuiteModule({ warn: silentWarn(h.warnings) })
    await module.start(h.context as never)
    const suiteItem = h.mounts.get('chat_top_dock')!.querySelector<HTMLButtonElement>('[data-quick-toolbar-action="chat.select-messages"]')!
    expect(suiteItem.getAttribute('aria-pressed')).toBe('true')
    suiteItem.click()

    expect(clicks).toBe(1)
    await module.stop()
  })

  test('a proxy whose core control is not rendered warns instead of failing silently', async () => {
    const h = harness({ canonical: CANONICAL_V2 })
    const module = createQuickToolbarSuiteModule({ warn: silentWarn(h.warnings) })
    await module.start(h.context as never)
    h.mounts.get('chat_top_dock')!.querySelector<HTMLButtonElement>('[data-quick-toolbar-action="chat.scroll-to-top"]')!.click()

    expect(h.warnings).toHaveLength(1)
    expect(h.warnings[0]).toContain('is not available in core right now')
    await module.stop()
  })
})
