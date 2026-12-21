import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import type { QuickToolbarSurface } from '../../src/modules/quick_toolbar/host-adapter'
import { CORE_DESIGN_DEFAULT_IDS } from '../../src/modules/quick_toolbar/core-ids'
import { buildSuiteToolbarCatalog, CORE_NATIVE_UNSUPPORTED_ACTION_IDS, coreKeyForSurface } from '../../src/modules/quick_toolbar/suite-catalog'
import { NATIVE_PROXIES } from '../../src/modules/quick_toolbar/suite-native'
import { resolveQuickToolbarSuiteState, visibleActionKeys } from '../../src/modules/quick_toolbar/suite-layout'
import { createQuickToolbarSuiteModule } from '../../src/modules/quick_toolbar/suite-module'
import { createSuiteToolbarView, type SuiteToolbarModel } from '../../src/modules/quick_toolbar/suite-renderer'
import { SUITE_TOOLBAR_CSS } from '../../src/modules/quick_toolbar/suite-styles'

// Synthetic installation ids. The shapes match core's keys; the values are not real installs.
const EXT_VN = '11111111-1111-4111-8111-111111111111'
const EXT_OTHER = '22222222-2222-4222-8222-222222222222'
const SUITE_UUID = '33333333-3333-4333-8333-333333333333'

const VN_TOGGLE = `ext-action:${JSON.stringify(['input', EXT_VN, 'visual-novel-preview-toggle'])}`

/** The saved core blob, copied in shape from a real install (ids and scalar settings, extension ids replaced). */
const USER_BLOB = {
  enabled: true,
  variant: 'v2-settings-adjacent',
  quickToolbarPlacement: 'chat_top_dock',
  visibleTabIds: [
    'profile',
    'characters',
    'settings',
    'loom',
    'lumiverse_suite.lorebook.open_half',
    'theme',
    'lumiverse_suite.lorebook.open_enhanced',
    'connections',
    'lorebook',
    'cortex',
    'spindle',
    'chat.manage',
    'chat.prompt-variables',
    'chat.settings',
    'presets',
    'personas',
    'command:action-edit-character',
    VN_TOGGLE,
  ],
  iconOrder: [
    VN_TOGGLE,
    'profile',
    'theme',
    'cortex',
    'settings',
    'lorebook',
    'characters',
    'connections',
    'lumiverse_suite.lorebook.open_enhanced',
    'loom',
    'spindle',
    'chat.manage',
    'chat.prompt-variables',
    'chat.settings',
    'presets',
    'personas',
    'command:action-edit-character',
    'lumiverse_suite.lorebook.open_half',
  ],
  rectVersion: 1,
  rect: { x: 24, y: 24, width: 0, height: 0 },
  v2IconSize: 16,
  v2LabelTextSize: 9,
  v2LabelVisible: true,
  v2IconOnly: false,
  v2Density: 'compact',
  fillTopDockWidth: true,
}

/**
 * What core shows for the blob above, in core's order. Every id resolves: the root Settings item comes
 * from the host entry when the host lists a usable productivity tab, and from the native proxy otherwise.
 */
const USER_BLOB_EXPECTED_VISIBLE = [
  VN_TOGGLE,
  'profile',
  'theme',
  'cortex',
  'settings',
  'lorebook',
  'characters',
  'connections',
  'lumiverse_suite.lorebook.open_enhanced',
  'loom',
  'spindle',
  'chat.manage',
  'chat.prompt-variables',
  'chat.settings',
  'presets',
  'personas',
  'command:action-edit-character',
  'lumiverse_suite.lorebook.open_half',
]

const USER_BLOB_SURFACES: QuickToolbarSurface[] = [
  { kind: 'drawer_tab', id: 'profile', label: 'Profile' },
  { kind: 'drawer_tab', id: 'characters', label: 'Characters' },
  { kind: 'drawer_tab', id: 'loom', label: 'Loom' },
  { kind: 'drawer_tab', id: 'theme', label: 'Theme' },
  { kind: 'drawer_tab', id: 'cortex', label: 'Cortex' },
  { kind: 'drawer_tab', id: 'spindle', label: 'Spindle' },
  { kind: 'drawer_tab', id: 'personas', label: 'Personas' },
  { kind: 'drawer_tab', id: 'lorebook', label: 'Lorebook' },
  { kind: 'drawer_tab', id: 'connections', label: 'Connections' },
  { kind: 'drawer_tab', id: 'presets', label: 'Reasoning' },
  { kind: 'settings_tab', id: 'productivity', label: 'Productivity' },
  { kind: 'command', id: 'action-manage-chats', label: 'Manage Chats' },
  { kind: 'command', id: 'action-edit-character', label: 'Edit character' },
  { kind: 'input_bar_action', id: `spindle:${EXT_VN}:action:visual-novel-preview-toggle:7`, label: 'Visual novel preview', owner: EXT_VN },
  { kind: 'input_bar_action', id: `spindle:${SUITE_UUID}:action:lumiverse_suite.lorebook.open_half:3`, label: 'Half lorebook', owner: SUITE_UUID },
  { kind: 'input_bar_action', id: `spindle:${SUITE_UUID}:action:lumiverse_suite.lorebook.open_enhanced:4`, label: 'Enhanced lorebook', owner: SUITE_UUID },
]

/**
 * The productivity tab as the live host lists it. The store holds the registration record, so the id is a
 * registration id and there is no label. The Suite's normalizer drops it, so no settings:productivity entry exists.
 */
const LIVE_PRODUCTIVITY_SURFACE = { kind: 'settings_tab', id: 'spindle:lumiverse_suite:settings-tab:productivity:3' } as QuickToolbarSurface
const LIVE_SURFACES: QuickToolbarSurface[] = USER_BLOB_SURFACES.map(surface => (
  surface.kind === 'settings_tab' ? LIVE_PRODUCTIVITY_SURFACE : surface
))

/** Core's keys for the host entries plus the native proxies no host entry already carries, as the module builds them. */
function catalogKeysFor(surfaces: readonly QuickToolbarSurface[]): string[] {
  const hostKeys = buildSuiteToolbarCatalog(surfaces).map(entry => entry.key)
  const hostSet = new Set(hostKeys)
  return [...hostKeys, ...NATIVE_PROXIES.map(proxy => proxy.key).filter(key => !hostSet.has(key))]
}

function visibleFor(blob: unknown, surfaces: readonly QuickToolbarSurface[]): string[] {
  return visibleActionKeys(resolveQuickToolbarSuiteState(blob), catalogKeysFor(surfaces))
}

describe('core id mapping: the saved blob', () => {
  test('the visible list and order match core for the saved blob, action for action', () => {
    expect(visibleFor(USER_BLOB, USER_BLOB_SURFACES)).toEqual(USER_BLOB_EXPECTED_VISIBLE)
  })

  test('the blob shape resolves the variant, sizes, density, labels and fill that core uses', () => {
    const state = resolveQuickToolbarSuiteState(USER_BLOB)
    expect(state.variant).toBe('v2')
    expect(state.coreDocked).toBe(true)
    expect(state.density).toBe('compact')
    expect(state.v2Labels).toBe(true)
    expect(state.iconSize).toBe(16)
    expect(state.labelTextSize).toBe(9)
    expect(state.fillTopDock).toBe(true)
    expect(state.hidden).toEqual([])
  })

  test('every visible key is invocable through the entry that owns it, so a press targets the real surface', () => {
    const entries = buildSuiteToolbarCatalog(USER_BLOB_SURFACES)
    const byKey = new Map(entries.map(entry => [entry.key, entry]))
    expect(byKey.get(VN_TOGGLE)?.target).toMatchObject({ kind: 'input_bar_action', id: `spindle:${EXT_VN}:action:visual-novel-preview-toggle:7` })
    expect(byKey.get('lumiverse_suite.lorebook.open_half')?.target).toMatchObject({ kind: 'input_bar_action', id: `spindle:${SUITE_UUID}:action:lumiverse_suite.lorebook.open_half:3` })
    expect(byKey.get('command:action-edit-character')?.target).toMatchObject({ kind: 'command', id: 'action-edit-character' })
    expect(byKey.get('chat.manage')?.target).toMatchObject({ kind: 'command', id: 'action-manage-chats' })
  })

  test('a usable host productivity tab makes the root Settings key a host entry for that settings view', () => {
    const settings = buildSuiteToolbarCatalog(USER_BLOB_SURFACES).find(entry => entry.key === 'settings')
    expect(settings?.label).toBe('Settings')
    expect(settings?.target).toMatchObject({ kind: 'settings_tab', id: 'productivity' })
  })

  test('the live productivity shape gives no settings entry, and Settings still lists through the native proxy', () => {
    const keys = buildSuiteToolbarCatalog(LIVE_SURFACES).map(entry => entry.key)
    expect(keys).not.toContain('settings')
    expect(keys).not.toContain('settings:productivity')
    expect(visibleFor(USER_BLOB, LIVE_SURFACES)).toEqual(USER_BLOB_EXPECTED_VISIBLE)
  })

  test('Chat Settings is a native proxy rather than unsupported, so core\'s own item is the control', () => {
    expect(CORE_NATIVE_UNSUPPORTED_ACTION_IDS).not.toContain('chat.settings')
    expect(NATIVE_PROXIES.map(proxy => proxy.key)).toContain('chat.settings')
    expect(visibleFor(USER_BLOB, USER_BLOB_SURFACES)).toContain('chat.settings')
  })
})

describe('core id mapping: id forms', () => {
  test('a settings root Settings action collapses while a settings:productivity action opens the same view', () => {
    const blob = { visibleTabIds: ['settings', 'settings:productivity'], iconOrder: ['settings', 'settings:productivity'] }
    expect(visibleFor(blob, USER_BLOB_SURFACES)).toEqual(['settings:productivity'])
  })

  test('an extension drawer tab is keyed as core keys it, and its entry still invokes the runtime handle', () => {
    const surfaces: QuickToolbarSurface[] = [
      { kind: 'drawer_tab', id: `spindle:${EXT_OTHER}:tab:panel:12`, label: 'Panel', owner: EXT_OTHER },
    ]
    const expectedKey = `ext-action:${JSON.stringify(['drawer', EXT_OTHER, 'panel'])}`
    const entry = buildSuiteToolbarCatalog(surfaces)[0]
    expect(entry?.key).toBe(expectedKey)
    expect(entry?.target.id).toBe(`spindle:${EXT_OTHER}:tab:panel:12`)
  })

  test('a non-reserved extension input action uses core\'s ext-action form with the owner and contribution id', () => {
    const surface: QuickToolbarSurface = { kind: 'input_bar_action', id: `spindle:${EXT_OTHER}:action:do-thing:2`, label: 'Do', owner: EXT_OTHER }
    expect(coreKeyForSurface(surface, [surface])).toBe(`ext-action:${JSON.stringify(['input', EXT_OTHER, 'do-thing'])}`)
  })

  test('a reserved Suite input action keeps its bare key while a single owner registers it', () => {
    const surface: QuickToolbarSurface = { kind: 'input_bar_action', id: `spindle:${SUITE_UUID}:action:lumiverse_suite.connections_picker.open:5`, label: 'Connections', owner: SUITE_UUID }
    expect(coreKeyForSurface(surface, [surface])).toBe('lumiverse_suite.connections_picker.open')
  })

  test('a reserved name registered by two owners gets namespaced keys on both sides, as the Suite cannot tell which is its own', () => {
    const mine: QuickToolbarSurface = { kind: 'input_bar_action', id: `spindle:${SUITE_UUID}:action:lumiverse_suite.lorebook.open_half:1`, label: 'Half', owner: SUITE_UUID }
    const theirs: QuickToolbarSurface = { kind: 'input_bar_action', id: `spindle:${EXT_OTHER}:action:lumiverse_suite.lorebook.open_half:2`, label: 'Impostor', owner: EXT_OTHER }
    const surfaces = [mine, theirs]
    expect(coreKeyForSurface(mine, surfaces)).toBe(`ext-action:${JSON.stringify(['input', SUITE_UUID, 'lumiverse_suite.lorebook.open_half'])}`)
    expect(coreKeyForSurface(theirs, surfaces)).toBe(`ext-action:${JSON.stringify(['input', EXT_OTHER, 'lumiverse_suite.lorebook.open_half'])}`)
  })

  test('a registration with unusable contribution metadata gets core\'s ext-runtime key, not an invented id', () => {
    const surface: QuickToolbarSurface = { kind: 'input_bar_action', id: `spindle:${EXT_OTHER}:action:   :5`, label: 'Blank', owner: EXT_OTHER }
    expect(coreKeyForSurface(surface, [surface])).toBe(`ext-runtime:${JSON.stringify(['input', EXT_OTHER, surface.id])}`)
  })

  test('a tuple registered twice has no key, as core withholds an ambiguous duplicate', () => {
    const first: QuickToolbarSurface = { kind: 'input_bar_action', id: `spindle:${EXT_OTHER}:action:do-thing:2`, label: 'Do', owner: EXT_OTHER }
    const second: QuickToolbarSurface = { kind: 'input_bar_action', id: `spindle:${EXT_OTHER}:action:do-thing:3`, label: 'Do again', owner: EXT_OTHER }
    expect(coreKeyForSurface(first, [first, second])).toBeUndefined()
    expect(buildSuiteToolbarCatalog([first, second]).map(entry => entry.key)).not.toContain(`ext-action:${JSON.stringify(['input', EXT_OTHER, 'do-thing'])}`)
  })

  test('a command is keyed command:<id>, and an extension command is keyed by its ext-cmd id', () => {
    const surfaces: QuickToolbarSurface[] = [
      { kind: 'command', id: 'action-regenerate', label: 'Regenerate' },
      { kind: 'ext_command', id: `ext-cmd-${EXT_OTHER}-open-panel`, label: 'Open panel', owner: EXT_OTHER },
    ]
    const keys = buildSuiteToolbarCatalog(surfaces).map(entry => entry.key)
    expect(keys).toEqual(expect.arrayContaining(['command:action-regenerate', `command:ext-cmd-${EXT_OTHER}-open-panel`]))
    expect(keys).not.toContain('action-regenerate')
  })

  test('chat.new and command:action-new-chat are both listed, as core lists both', () => {
    const surfaces: QuickToolbarSurface[] = [{ kind: 'command', id: 'action-new-chat', label: 'New chat' }]
    const keys = buildSuiteToolbarCatalog(surfaces).map(entry => entry.key)
    expect(keys).toEqual(expect.arrayContaining(['command:action-new-chat', 'chat.new']))
  })
})

describe('core id mapping: stored lists and sentinels', () => {
  test('an empty stored list is core\'s defaults sentinel, so the design defaults show', () => {
    expect(resolveQuickToolbarSuiteState({ visibleTabIds: [], iconOrder: [] }).order).toEqual([...CORE_DESIGN_DEFAULT_IDS])
  })

  test('an earlier shipped default list is also a sentinel and resolves to the design defaults', () => {
    const previousSuiteDefaults = ['profile', 'connections', 'council', 'lorebook', 'lumiverse_suite.lorebook.open_half', 'lumiverse_suite.lorebook.open_enhanced', 'presets', 'settings']
    const state = resolveQuickToolbarSuiteState({ visibleTabIds: previousSuiteDefaults, iconOrder: previousSuiteDefaults })
    expect(state.order).toEqual([...CORE_DESIGN_DEFAULT_IDS])
    expect(state.hidden).toEqual([])
  })

  test('a customised list is kept exactly, with no stock ids mixed in', () => {
    const state = resolveQuickToolbarSuiteState({ visibleTabIds: ['presets'], iconOrder: ['presets', 'profile'] })
    expect(state.order).toEqual(['presets', 'profile'])
    expect(state.hidden).toEqual(['profile'])
  })

  test('without an iconOrder the order falls back to visibleTabIds', () => {
    const state = resolveQuickToolbarSuiteState({ visibleTabIds: ['presets', 'profile'] })
    expect(state.order).toEqual(['presets', 'profile'])
    expect(state.hidden).toEqual([])
  })
})

describe('core id mapping: v2 sizing and top-dock fill', () => {
  test('v2IconSize, v2LabelTextSize and fillTopDockWidth are respected, with core\'s bounds', () => {
    const big = resolveQuickToolbarSuiteState({ variant: 'v2-settings-adjacent', v2IconSize: 40, v2LabelTextSize: 99, fillTopDockWidth: true })
    expect(big.iconSize).toBe(40)
    expect(big.labelTextSize).toBe(18)
    expect(big.fillTopDock).toBe(true)

    const small = resolveQuickToolbarSuiteState({ variant: 'v2-settings-adjacent', v2LabelTextSize: 2, fillTopDockWidth: false })
    expect(small.labelTextSize).toBe(9)
    expect(small.fillTopDock).toBe(false)
  })

  test('defaults match core: icon 28, label 11, fill on when the flag is absent', () => {
    const state = resolveQuickToolbarSuiteState({ variant: 'v2-settings-adjacent' })
    expect(state.iconSize).toBe(28)
    expect(state.labelTextSize).toBe(11)
    expect(state.fillTopDock).toBe(true)
  })

  test('V1 never fills the top dock and keeps its own bar size', () => {
    const state = resolveQuickToolbarSuiteState({ variant: 'v1-free', fillTopDockWidth: true, v2IconSize: 40 })
    expect(state.fillTopDock).toBe(false)
    expect(state.iconSize).toBe(16)
  })

  test('the stylesheet stretches the v2 root, its strip, and the dock mount root that holds it', () => {
    expect(SUITE_TOOLBAR_CSS).toContain('[data-lumiverse-module="quick_toolbar"].lumiverse-quick-toolbar--v2.lumiverse-quick-toolbar--fill { width: 100%')
    expect(SUITE_TOOLBAR_CSS).toContain('.lumiverse-quick-toolbar--fill .lumiverse-quick-toolbar__strip { width: 100%')
    expect(SUITE_TOOLBAR_CSS).toContain('[data-spindle-ext-id="lumiverse_suite"][data-dock-fill="true"]:has(> [data-lumiverse-module="quick_toolbar"]) { width: 100%')
  })

  test('the renderer applies the fill class and the icon and label size variables from the model', () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>')
    const doc = dom.window.document
    const model: SuiteToolbarModel = {
      variant: 'v2',
      items: [{ key: 'profile', label: 'Profile', pressed: false, hidden: false }],
      customizable: [],
      labels: true,
      density: 'compact',
      rect: { x: 0, y: 0 },
      iconSize: 16,
      labelTextSize: 9,
      fill: true,
    }
    const view = createSuiteToolbarView(doc.body, { onInvoke() {}, onVisibility() {}, onMove() {}, onDragEnd() {} })
    doc.body.append(view.element)
    view.update(model)
    expect(view.element.classList.contains('lumiverse-quick-toolbar--fill')).toBe(true)
    expect(view.element.style.getPropertyValue('--lumiverse-quick-toolbar-icon-size')).toBe('16px')
    expect(view.element.style.getPropertyValue('--lumiverse-quick-toolbar-label-size')).toBe('9px')
    view.update({ ...model, fill: false })
    expect(view.element.classList.contains('lumiverse-quick-toolbar--fill')).toBe(false)
    view.destroy()
    dom.window.close()
  })
})

describe('core id mapping: module start against core readiness and watches', () => {
  let dom: JSDOM

  beforeEach(() => {
    dom = new JSDOM('<!doctype html><html><body></body></html>')
  })

  afterEach(() => dom.window.close())

  function moduleHarness(init: { canonical?: unknown; ready?: boolean; staleValue?: unknown; getDelayMs?: number; surfaces?: readonly QuickToolbarSurface[] }) {
    const document = dom.window.document
    const invoked: unknown[] = []
    const mounts = new Map<string, HTMLElement>()
    const state = { canonical: init.canonical as unknown, ready: init.ready ?? true }
    const coreWatchers: Array<(value: unknown) => void> = []
    const context = {
      moduleId: 'quick_toolbar',
      settings: {
        get: async () => undefined,
        set: async () => undefined,
        remove: async () => undefined,
        watch: () => () => undefined,
        core: {
          get: (_key: string) => (init.getDelayMs === undefined
            ? state.canonical
            : new Promise(resolve => setTimeout(() => resolve(init.staleValue ?? state.canonical), init.getDelayMs))),
          watch: (_key: string, listener: (value: unknown) => void) => {
            coreWatchers.push(listener)
            return () => undefined
          },
          list: () => [],
          isReady: () => state.ready,
        },
      },
      styles: {
        add: () => () => undefined,
        clear: () => undefined,
        dispose: () => undefined,
        disposed: false,
      },
      host: {
        ui: {
          mount: (point: string) => {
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
            list: () => [...(init.surfaces ?? USER_BLOB_SURFACES)],
            subscribe: () => () => undefined,
            invoke: (ref: unknown) => { invoked.push(ref) },
          },
        },
        state: {
          get: (id: string) => (id === 'ui.drawer' ? { open: false, tabId: null } : id === 'ui.settings' ? { open: false, view: null } : { activeModal: null }),
          subscribe: () => () => undefined,
        },
        permissions: {
          getGranted: async () => [],
          request: async () => [],
        },
      },
    } as never
    return { context, mounts, coreWatchers, state, invoked }
  }

  function keysIn(mount: HTMLElement | undefined): string[] {
    return [...(mount?.querySelectorAll('[data-quick-toolbar-action]') ?? [])].map(node => node.getAttribute('data-quick-toolbar-action') ?? '')
  }

  test('while core has not loaded its settings nothing mounts, then the saved blob renders once core is ready', async () => {
    const h = moduleHarness({ canonical: USER_BLOB, ready: false })
    const module = createQuickToolbarSuiteModule({ warn: () => undefined })
    await module.start(h.context as never)
    expect(h.mounts.size).toBe(0)

    h.state.ready = true
    await new Promise(resolve => setTimeout(resolve, 400))
    expect(keysIn(h.mounts.get('chat_top_dock'))).toEqual(USER_BLOB_EXPECTED_VISIBLE)
    await module.stop()
  })

  test('core\'s watch is subscribed before the start read, so a change that lands during that read is not overwritten by it', async () => {
    const stale = { ...USER_BLOB, visibleTabIds: ['profile'], iconOrder: ['profile'] }
    const fresh = { ...USER_BLOB, visibleTabIds: ['presets'], iconOrder: ['presets'] }
    const h = moduleHarness({ canonical: fresh, staleValue: stale, getDelayMs: 20 })
    const module = createQuickToolbarSuiteModule({ warn: () => undefined })
    const started = module.start(h.context as never)
    expect(h.coreWatchers).toHaveLength(1)
    h.coreWatchers[0]!(fresh)
    await started
    expect(keysIn(h.mounts.get('chat_top_dock'))).toEqual(['presets'])
    await module.stop()
  })

  test('a v2 blob with fillTopDockWidth marks the dock root and styles the toolbar to fill it', async () => {
    const h = moduleHarness({ canonical: USER_BLOB })
    const module = createQuickToolbarSuiteModule({ warn: () => undefined })
    await module.start(h.context as never)
    const anchor = h.mounts.get('chat_top_dock')!
    expect(anchor.getAttribute('data-dock-fill')).toBe('true')
    const root = anchor.querySelector<HTMLElement>('[data-component="QuickToolbar"]')!
    expect(root.classList.contains('lumiverse-quick-toolbar--fill')).toBe(true)
    expect(root.style.getPropertyValue('--lumiverse-quick-toolbar-icon-size')).toBe('16px')
    expect(root.style.getPropertyValue('--lumiverse-quick-toolbar-label-size')).toBe('9px')
    await module.stop()
  })

  test('with fillTopDockWidth off the dock marker and the fill class are both absent', async () => {
    const h = moduleHarness({ canonical: { ...USER_BLOB, fillTopDockWidth: false } })
    const module = createQuickToolbarSuiteModule({ warn: () => undefined })
    await module.start(h.context as never)
    const anchor = h.mounts.get('chat_top_dock')!
    expect(anchor.hasAttribute('data-dock-fill')).toBe(false)
    expect(anchor.querySelector('[data-component="QuickToolbar"]')?.classList.contains('lumiverse-quick-toolbar--fill')).toBe(false)
    await module.stop()
  })

  /** Adds core's own toolbar button for an action, outside the Suite root. Returns its click count. */
  function coreControl(action: string): () => number {
    const document = dom.window.document
    const nav = document.createElement('nav')
    const button = document.createElement('button')
    button.setAttribute('data-toolbar-action', action)
    let clicks = 0
    button.addEventListener('click', () => { clicks += 1 })
    nav.append(button)
    document.body.append(nav)
    return () => clicks
  }

  function pressSuite(h: ReturnType<typeof moduleHarness>, key: string): void {
    h.mounts.get('chat_top_dock')!.querySelector<HTMLButtonElement>(`[data-quick-toolbar-action="${key}"]`)!.click()
  }

  test('Settings with a usable host productivity tab invokes that host surface, not core\'s own item', async () => {
    const coreSettings = coreControl('settings')
    const h = moduleHarness({ canonical: USER_BLOB })
    const module = createQuickToolbarSuiteModule({ warn: () => undefined })
    await module.start(h.context as never)
    pressSuite(h, 'settings')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(h.invoked).toEqual([expect.objectContaining({ kind: 'settings_tab', id: 'productivity' })])
    expect(coreSettings()).toBe(0)
    await module.stop()
  })

  test('with no usable host productivity tab, Settings clicks core\'s own Settings item', async () => {
    const coreSettings = coreControl('settings')
    const h = moduleHarness({ canonical: USER_BLOB, surfaces: LIVE_SURFACES })
    const module = createQuickToolbarSuiteModule({ warn: () => undefined })
    await module.start(h.context as never)
    expect(keysIn(h.mounts.get('chat_top_dock'))).toContain('settings')
    pressSuite(h, 'settings')
    expect(coreSettings()).toBe(1)
    expect(h.invoked).toEqual([])
    await module.stop()
  })

  test('Chat Settings clicks core\'s own Chat Settings item', async () => {
    const coreChatSettings = coreControl('chat.settings')
    const h = moduleHarness({ canonical: USER_BLOB })
    const module = createQuickToolbarSuiteModule({ warn: () => undefined })
    await module.start(h.context as never)
    pressSuite(h, 'chat.settings')
    expect(coreChatSettings()).toBe(1)
    await module.stop()
  })
})
