import type { SuiteSettingsAPI } from '../../shared/settings'
import { asMount, requireScopedHostRoot } from '../../shared/public-sdk'
import type { SuiteHostContext, SuiteModule, SuiteModuleContext } from '../../suite'
import {
  isQuickToolbarSurfacePressed,
  type QuickToolbarSelectorId,
  type QuickToolbarSurface,
} from './host-adapter'
import { createQuickToolbarInvoker } from './invoker'
import {
  createQuickToolbarPermissionPolicy,
  type QuickToolbarPermissionContract,
  type QuickToolbarPermissionPolicy,
} from './permission-policy'
import { QUICK_TOOLBAR_LOG_PREFIX } from './renderer-mode'
import { buildSuiteToolbarCatalog, findSuiteToolbarEntry, type SuiteToolbarEntry } from './suite-catalog'
import { findNativeProxy, invokeNativeProxy, NATIVE_PROXIES } from './suite-native'
import {
  applyQuickToolbarLayoutChange,
  customizeActionKeys,
  normalizeSuiteLayout,
  QUICK_TOOLBAR_CORE_SETTINGS_KEY,
  QUICK_TOOLBAR_SUITE_LAYOUT_KEY,
  resolveQuickToolbarSuiteState,
  visibleActionKeys,
  type QuickToolbarLayoutChange,
  type QuickToolbarSuiteLayout,
  type QuickToolbarSuiteState,
} from './suite-layout'
import { CORE_TOOLBAR_HIDE_CSS, SUITE_TOOLBAR_CSS } from './suite-styles'
import {
  createSuiteToolbarView,
  SUITE_OWNER_ID,
  type SuiteToolbarGeometry,
  type SuiteToolbarHandlers,
  type SuiteToolbarItem,
  type SuiteToolbarModel,
  type SuiteToolbarView,
} from './suite-renderer'

const SELECTOR_IDS: readonly QuickToolbarSelectorId[] = ['ui.drawer', 'ui.settings', 'ui.activeModal']

/** How often a core that is not yet ready is checked again. */
const CORE_READY_POLL_MS = 250

/** The host surface catalog as the published frontend context declares it. */
type SurfaceApi = NonNullable<SuiteHostContext['host']>['surfaces']

/**
 * Feature detection for host objects. The host is probed at runtime, so a member is
 * trusted only when it is actually callable; the static types are not evidence.
 */
function hasMethods(value: unknown, names: readonly string[]): boolean {
  if (typeof value !== 'object' || value === null) return false
  return names.every(name => typeof Reflect.get(value, name) === 'function')
}

function readSurfaceApi(host: SuiteHostContext | undefined): SurfaceApi | undefined {
  const api = host?.host?.surfaces
  return hasMethods(api, ['list', 'subscribe', 'invoke']) ? api : undefined
}

/**
 * Core reports whether its settings have finished loading through an optional probe that
 * the Suite's settings type does not declare. A host without the probe counts as ready.
 */
function coreReady(core: SuiteSettingsAPI['core'] | undefined): boolean {
  if (!core) return true
  const probe = Reflect.get(core, 'isReady')
  if (typeof probe !== 'function') return true
  try {
    return Reflect.apply(probe, core, []) === true
  } catch {
    return true
  }
}

export interface QuickToolbarSuiteModuleOptions {
  /** Called once when the Suite renderer fails at runtime. The owner is expected to stop this module and fall back. */
  readonly onFatal?: (error: unknown) => void
  readonly warn?: (message: string, error: unknown) => void
}

const DENY_ALL_PERMISSIONS: QuickToolbarPermissionContract = {
  async getGranted() { return [] },
  async request() { return [] },
}

function mountPointFor(state: QuickToolbarSuiteState): string {
  return state.variant === 'v2' ? 'chat_top_dock' : 'chat_surface_side'
}

/**
 * The Suite toolbar renders whenever it is enabled. Core's docked toolbar does not
 * stop it; core's root is hidden for as long as the Suite mount exists (CORE_TOOLBAR_HIDE_CSS).
 */
function shouldRender(state: QuickToolbarSuiteState): boolean {
  return state.enabled
}

function isItem(item: SuiteToolbarItem | undefined): item is SuiteToolbarItem {
  return item !== undefined
}

/**
 * The Suite-owned quick toolbar. It mounts into the host's shared per-point
 * root, reads the canonical core blob, and stores its own edits in a private
 * overlay. It invokes only public host surfaces through the permission-gated invoker.
 */
export function createQuickToolbarSuiteModule(options: QuickToolbarSuiteModuleOptions = {}): SuiteModule {
  const warn = options.warn ?? ((message: string, error: unknown) => console.warn(`${QUICK_TOOLBAR_LOG_PREFIX} ${message}`, error))

  let running = false
  /** True once start has its first full snapshot. Nothing renders before that. */
  let initialized = false
  let settings: SuiteSettingsAPI | undefined
  let host: SuiteHostContext | undefined
  let stylesApi: SuiteModuleContext['styles'] | undefined
  let styleDispose: (() => void) | undefined
  /** Hides core's toolbar for the lifetime of one Suite mount. Disposed with the mount. */
  let hideCoreDispose: (() => void) | undefined
  let stops: Array<() => void> = []
  let readyTimer: ReturnType<typeof setTimeout> | undefined
  let canonical: unknown
  /** Bumped by every core watch emission. A snapshot read that started before a bump is stale and is dropped. */
  let coreRevision = 0
  let overlay: QuickToolbarSuiteLayout | undefined
  let overlayRevision = 0
  let surfaces: QuickToolbarSurface[] = []
  let entries: SuiteToolbarEntry[] = []
  let surfaceApi: SurfaceApi | undefined
  let geometry: SuiteToolbarGeometry | undefined
  let permissions: QuickToolbarPermissionPolicy | undefined
  let invoker: ReturnType<typeof createQuickToolbarInvoker> | undefined

  let view: SuiteToolbarView | undefined
  let viewPoint: string | undefined
  let viewVariant: 'v1' | 'v2' | undefined
  let viewFill: boolean | undefined
  let mountRoot: HTMLElement | undefined
  let markedAttributes: string[] = []

  const readSelector = (id: QuickToolbarSelectorId): unknown => {
    try {
      return host?.state?.get(id)
    } catch {
      return undefined
    }
  }

  const isPressed = (target: QuickToolbarSurface): boolean =>
    isQuickToolbarSurfacePressed(target, <T,>(id: QuickToolbarSelectorId): T => readSelector(id) as T)

  /**
   * Host surfaces first. The core-native proxies are always listed so the layout stays stable,
   * except a proxy whose key a host entry already carries: the host entry wins.
   */
  const catalogKeys = (): string[] => {
    const hostKeys = entries.map(entry => entry.key)
    const hostSet = new Set(hostKeys)
    return [...hostKeys, ...NATIVE_PROXIES.map(proxy => proxy.key).filter(key => !hostSet.has(key))]
  }

  const documentForMount = (): Document | undefined => mountRoot?.ownerDocument

  const buildModel = (state: QuickToolbarSuiteState): SuiteToolbarModel => {
    const keys = catalogKeys()
    const byKey = new Map(entries.map(entry => [entry.key, entry] as const))
    const doc = documentForMount()
    const visible = visibleActionKeys(state, keys)
    const visibleSet = new Set(visible)
    const toItem = (key: string, hidden: boolean): SuiteToolbarItem | undefined => {
      const entry = byKey.get(key)
      if (entry) {
        return {
          key,
          label: entry.label,
          description: entry.description,
          iconName: entry.target.iconName,
          pressed: isPressed(entry.target),
          hidden,
        }
      }
      const proxy = findNativeProxy(key)
      if (!proxy) return undefined
      return { key, label: proxy.label, description: proxy.description, pressed: doc ? proxy.pressed(doc) : false, hidden }
    }
    return {
      variant: state.variant,
      items: visible.map(key => toItem(key, false)).filter(isItem),
      customizable: customizeActionKeys(state, keys).map(key => toItem(key, !visibleSet.has(key))).filter(isItem),
      labels: state.variant === 'v1' ? state.v1Labels : state.v2Labels,
      density: state.density,
      rect: { x: state.rect.x, y: state.rect.y },
      iconSize: state.iconSize,
      labelTextSize: state.labelTextSize,
      fill: state.fillTopDock,
    }
  }

  const invokeKey = (key: string) => {
    const entry = findSuiteToolbarEntry(entries, key)
    if (entry) {
      if (!invoker) return
      void invoker.invoke(entry.target).then(result => {
        if (!result.ok) warn(`Quick toolbar action "${entry.label}" needs the "${result.denial.permission}" permission.`, result.denial)
      }).catch(error => warn(`Quick toolbar action "${entry.label}" failed.`, error))
      return
    }
    const proxy = findNativeProxy(key)
    if (!proxy) return
    const doc = documentForMount()
    let clicked = false
    try {
      clicked = doc ? invokeNativeProxy(proxy, doc) : false
    } catch (error) {
      warn(`Quick toolbar action "${proxy.label}" failed.`, error)
      return
    }
    if (!clicked) warn(`Quick toolbar action "${proxy.label}" is not available in core right now.`, undefined)
  }

  const commit = (change: QuickToolbarLayoutChange) => {
    if (!running || !settings) return
    const next = applyQuickToolbarLayoutChange(resolveQuickToolbarSuiteState(canonical, overlay), overlay, change)
    overlay = next
    renderSafely()
    void settings.set(QUICK_TOOLBAR_SUITE_LAYOUT_KEY, next).catch(error => warn('Quick toolbar layout could not be saved.', error))
  }

  const handlers: SuiteToolbarHandlers = {
    onInvoke: invokeKey,
    onVisibility: (key, visible) => commit({ type: 'visibility', key, visible, catalogKeys: catalogKeys() }),
    onMove: (key, direction, visibleIds) => commit({ type: 'move', key, direction, visibleIds, catalogKeys: catalogKeys() }),
    onDragEnd: (x, y) => commit({ type: 'rect', x, y }),
  }

  const markRoot = (root: HTMLElement, dockFill: boolean): string[] => {
    const added: string[] = []
    const mark = (name: string, value: string) => {
      if (root.hasAttribute(name)) return
      root.setAttribute(name, value)
      added.push(name)
    }
    mark('data-spindle-ext', SUITE_OWNER_ID)
    mark('data-spindle-ext-id', SUITE_OWNER_ID)
    if (dockFill) mark('data-dock-fill', 'true')
    return added
  }

  const teardownView = () => {
    const root = mountRoot
    const owned = markedAttributes
    view?.destroy()
    view = undefined
    viewPoint = undefined
    viewVariant = undefined
    viewFill = undefined
    mountRoot = undefined
    markedAttributes = []
    if (root) for (const name of owned) root.removeAttribute(name)
    hideCoreDispose?.()
    hideCoreDispose = undefined
  }

  const ensureView = (state: QuickToolbarSuiteState) => {
    const point = mountPointFor(state)
    if (view && mountRoot && viewPoint === point && viewVariant === state.variant && viewFill === state.fillTopDock) return
    teardownView()
    if (!hasMethods(host?.ui, ['mount'])) throw new Error('SUITE_HOST_UNAVAILABLE')
    if (!stylesApi) throw new Error('SUITE_STYLES_UNAVAILABLE')
    // The hide rule only lives while this mount does, so core returns if the Suite falls back or stops.
    const hide = stylesApi.add(CORE_TOOLBAR_HIDE_CSS[state.variant], { scope: 'global' })
    try {
      const root = requireScopedHostRoot(host?.ui.mount(asMount(point)), 'QUICK_TOOLBAR_MOUNT_UNAVAILABLE')
      const added = markRoot(root, state.fillTopDock)
      const created = createSuiteToolbarView(root, handlers, geometry)
      root.append(created.element)
      view = created
      viewPoint = point
      viewVariant = state.variant
      viewFill = state.fillTopDock
      mountRoot = root
      markedAttributes = added
      hideCoreDispose = hide
    } catch (error) {
      hide()
      throw error
    }
  }

  const render = () => {
    if (!running || !initialized) return
    if (!coreReady(settings?.core)) {
      // Core has not loaded its settings yet. Keep whatever is mounted and render once core is ready.
      scheduleReadyPoll()
      return
    }
    const state = resolveQuickToolbarSuiteState(canonical, overlay)
    if (!shouldRender(state)) {
      teardownView()
      return
    }
    ensureView(state)
    view?.update(buildModel(state))
  }

  const fail = (error: unknown) => {
    if (!running) return
    teardownView()
    if (options.onFatal) options.onFatal(error)
    else warn('Quick toolbar Suite renderer failed.', error)
  }

  const renderSafely = () => {
    try {
      render()
    } catch (error) {
      fail(error)
    }
  }

  /** Re-reads core once it reports ready, so a snapshot taken before readiness is not used. */
  const scheduleReadyPoll = () => {
    if (readyTimer !== undefined || !running) return
    readyTimer = setTimeout(() => {
      readyTimer = undefined
      if (!running) return
      if (!coreReady(settings?.core)) {
        scheduleReadyPoll()
        return
      }
      void readCoreSnapshot().then(renderSafely)
    }, CORE_READY_POLL_MS)
  }

  /**
   * Reads the canonical blob. A watch emission that lands during the read is newer than the
   * read, so the read's value is dropped in that case.
   */
  const readCoreSnapshot = async (): Promise<void> => {
    const api = settings?.core
    if (!api || !hasMethods(api, ['get'])) {
      warn('Quick toolbar core settings are unavailable; using defaults.', undefined)
      return
    }
    const revision = coreRevision
    let value: unknown
    try {
      // Sync on the real host; awaited so a promise-returning host still yields the blob.
      value = await api.get<unknown>(QUICK_TOOLBAR_CORE_SETTINGS_KEY)
    } catch (error) {
      warn('Quick toolbar could not read the core toolbar settings; using defaults.', error)
      value = undefined
    }
    if (!running || revision !== coreRevision) return
    canonical = value
  }

  /** Reads the Suite overlay. An unreadable row falls back to the canonical blob rather than blocking the toolbar. */
  const readOverlaySnapshot = async (): Promise<void> => {
    const api = settings
    if (!api) return
    const revision = overlayRevision
    let value: unknown
    try {
      value = await api.get<unknown>(QUICK_TOOLBAR_SUITE_LAYOUT_KEY)
    } catch {
      value = undefined
    }
    if (!running || revision !== overlayRevision) return
    overlay = normalizeSuiteLayout(value)
  }

  /** Subscribed before the first read, so a core change between the read and the subscription cannot be lost. */
  const subscribeCore = () => {
    const api = settings?.core
    if (!api || !hasMethods(api, ['watch'])) return
    try {
      stops.push(api.watch<unknown>(QUICK_TOOLBAR_CORE_SETTINGS_KEY, value => {
        canonical = value
        coreRevision += 1
        renderSafely()
      }))
    } catch (error) {
      // The start-time snapshot still renders; later core edits are not followed until a restart.
      warn('Quick toolbar could not follow core toolbar settings changes.', error)
    }
  }

  const subscribeOverlay = () => {
    const api = settings
    if (!api) return
    stops.push(api.watch<unknown>(QUICK_TOOLBAR_SUITE_LAYOUT_KEY, value => {
      overlay = normalizeSuiteLayout(value)
      overlayRevision += 1
      renderSafely()
    }))
  }

  const subscribeSurfaces = () => {
    const api = surfaceApi
    if (api) {
      stops.push(api.subscribe(list => {
        surfaces = [...list]
        entries = buildSuiteToolbarCatalog(surfaces)
        renderSafely()
      }))
    }
    for (const id of SELECTOR_IDS) {
      try {
        const off = host?.state?.subscribe(id, () => renderSafely())
        if (off) stops.push(off)
      } catch (error) {
        warn(`Quick toolbar could not follow "${id}"; pressed state may be stale.`, error)
      }
    }
  }

  const stopInternal = () => {
    running = false
    initialized = false
    if (readyTimer !== undefined) {
      clearTimeout(readyTimer)
      readyTimer = undefined
    }
    const pending = stops
    stops = []
    for (const off of pending) {
      try { off() } catch { /* idempotent host cleanup */ }
    }
    teardownView()
    permissions?.dispose()
    permissions = undefined
    invoker = undefined
    styleDispose?.()
    styleDispose = undefined
    stylesApi = undefined
    surfaces = []
    entries = []
    surfaceApi = undefined
    geometry = undefined
    canonical = undefined
    overlay = undefined
    settings = undefined
    host = undefined
  }

  return {
    id: 'quick_toolbar',
    async start(moduleContext?: SuiteModuleContext) {
      if (running) return
      if (!moduleContext?.settings) throw new Error('SETTINGS_API_UNAVAILABLE')
      if (!hasMethods(moduleContext.host?.ui, ['mount'])) throw new Error('SUITE_HOST_UNAVAILABLE')
      if (!hasMethods(moduleContext.styles, ['add'])) throw new Error('SUITE_STYLES_UNAVAILABLE')
      settings = moduleContext.settings
      host = moduleContext.host
      stylesApi = moduleContext.styles
      running = true
      initialized = false
      try {
        styleDispose = stylesApi.add(SUITE_TOOLBAR_CSS, { scope: 'global' })
        // Watches first, reads second: no core or overlay change can fall between a read and its subscription.
        subscribeCore()
        subscribeOverlay()
        await readCoreSnapshot()
        await readOverlaySnapshot()
        if (!running) return
        surfaceApi = readSurfaceApi(host)
        if (!surfaceApi) warn('Quick toolbar host surfaces are unavailable; only core-native actions are listed.', undefined)
        surfaces = surfaceApi ? [...surfaceApi.list()] : []
        entries = buildSuiteToolbarCatalog(surfaces)
        const hostGeometry = host?.ui?.geometry
        geometry = hasMethods(hostGeometry, ['toLayoutPx', 'layoutElementRect']) ? hostGeometry : undefined
        const hostPermissions = host?.permissions
        permissions = createQuickToolbarPermissionPolicy(
          hostPermissions && hasMethods(hostPermissions, ['getGranted', 'request']) ? hostPermissions : DENY_ALL_PERMISSIONS,
        )
        invoker = createQuickToolbarInvoker({
          host: {
            invokeSurface(ref) {
              const api = surfaceApi
              if (!api) throw new Error('HOST_SURFACES_UNAVAILABLE')
              return api.invoke(ref)
            },
          },
          permissions,
        })
        subscribeSurfaces()
        initialized = true
        render()
      } catch (error) {
        stopInternal()
        throw error
      }
    },
    stop() {
      stopInternal()
    },
  }
}
