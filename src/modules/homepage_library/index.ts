import type { SuiteModule, SuiteModuleContext } from '../../suite'
import { requireSuiteSettings, type SuiteSettingsAPI } from '../../shared/settings'
import {
  asMount,
  ownerDocumentOf,
  readExtensionInstallationId,
  requireScopedHostRoot,
  type ScopedHostRoot,
} from '../../shared/public-sdk'
import {
  defaultHomepageLibrarySettings,
  HOMEPAGE_LIBRARY_MODULE_ID,
  HOMEPAGE_LIBRARY_RENDERER_KEY,
  HOMEPAGE_LIBRARY_SETTINGS_KEY,
  normalizeHomepageLibraryRenderer,
  normalizeHomepageLibrarySettings,
  sameHomepageLibrarySettings,
  type HomepageLibraryRenderer,
  type HomepageLibrarySettings,
} from './types'
import {
  startHomepageSuiteRenderer,
  type HomepageSuiteRenderer,
  type StartHomepageSuiteRendererOptions,
} from './suite-renderer'

const MODULE_ID = HOMEPAGE_LIBRARY_MODULE_ID
const CORE_SETTINGS_KEY = 'homepageCharacterLibrarySettings'
const LANDING_MOUNT_POINT = 'landing_characters'
const SURFACE_ID = 'homepage_character_library'
const FALLBACK_WARNING = '[Lumiverse Suite] homepage_library suite renderer failed; falling back to the core host surface.'
const STALE_ROOT_SELECTORS = [
  '[data-homepage-character-library-root="true"][data-spindle-ext-id="lumiverse_suite"]',
  '[data-homepage-library-root="true"][data-spindle-ext-id="lumiverse_suite"]',
] as const
type Dispose = () => void

export type StartSuiteRenderer = (options: StartHomepageSuiteRendererOptions) => Promise<HomepageSuiteRenderer>

export interface HomepageLibraryModuleOptions {
  /** Suite renderer factory. Tests inject a stub to exercise the fallback path. */
  readonly startSuiteRenderer?: StartSuiteRenderer
}

function dispose(value: unknown): Dispose {
  if (typeof value === 'function') return value as Dispose
  if (!value || typeof value !== 'object') return () => undefined
  const candidate = value as { destroy?: unknown; dispose?: unknown; unsubscribe?: unknown }
  const action = [candidate.destroy, candidate.dispose, candidate.unsubscribe].find(item => typeof item === 'function') as (() => void) | undefined
  return action ? () => { try { action.call(value) } catch { /* best effort */ } } : () => undefined
}

function isUnknownCoreError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return message === 'CORE_SETTING_UNKNOWN' || message.startsWith('CORE_SETTING_UNKNOWN:')
}

function clearStaleRoots(anchor: ScopedHostRoot): void {
  for (const selector of STALE_ROOT_SELECTORS) {
    for (const staleRoot of [...anchor.querySelectorAll<HTMLElement>(selector)]) staleRoot.remove()
  }
}

/**
 * Renders the homepage character library. The core renderer is the default; the Suite renderer is opt-in. The
 * `homepage_library:renderer` setting set to `core` selects the core host surface. Exactly
 * one renderer is active at a time, and a Suite renderer that fails to start, or fails
 * later, falls back to core with a single warning.
 */
export function createHomepageLibraryModule(options: HomepageLibraryModuleOptions = {}): SuiteModule {
  const startSuite = options.startSuiteRenderer ?? startHomepageSuiteRenderer
  let running = false
  let starting = false
  let context: SuiteModuleContext | undefined
  let settingsApi: SuiteSettingsAPI | undefined
  let current = defaultHomepageLibrarySettings()
  let renderer: HomepageLibraryRenderer = 'suite'
  let root: HTMLElement | undefined
  let anchor: ScopedHostRoot | undefined
  let surface: { destroy(): void } | undefined
  let suite: HomepageSuiteRenderer | undefined
  let mounting = false
  let presentationToken = 0
  let stopPrivateWatch: Dispose = () => undefined
  let stopCanonicalWatch: Dispose = () => undefined
  let stopRendererWatch: Dispose = () => undefined
  let privateFallback = false
  let lifecycleGeneration = 0

  const stopSuiteRenderer = (): void => {
    const instance = suite
    suite = undefined
    try { instance?.stop() } catch { /* renderer already torn down */ }
  }

  /** Tears down whichever renderer is active and invalidates any mount still in flight. */
  const clearPresentation = (): void => {
    presentationToken += 1
    mounting = false
    stopSuiteRenderer()
    try { surface?.destroy() } catch { /* host may already have torn it down */ }
    surface = undefined
    try { root?.remove() } catch { /* host may already have torn it down */ }
    root = undefined
  }

  const createRoot = (doc: Document, host: SuiteModuleContext['host'], owner: HomepageLibraryRenderer): HTMLElement => {
    const node = doc.createElement('section')
    node.dataset.lumiverseModule = MODULE_ID
    node.dataset.homepageCharacterLibraryRoot = 'true'
    node.setAttribute('data-spindle-ext-id', 'lumiverse_suite')
    node.dataset.homepageLibraryRenderer = owner
    const installedUuid = readExtensionInstallationId(host)
    if (installedUuid) {
      node.setAttribute('data-spindle-extension-root', installedUuid)
      node.setAttribute('data-spindle-ext', installedUuid)
    }
    return node
  }

  const markReady = (node: HTMLElement): void => {
    node.dataset.homepageCharacterLibraryReady = 'true'
  }

  /** Synchronous on purpose: toggling the core path must mount or unmount within the same call. */
  const mountCore = (mountAnchor: ScopedHostRoot, ctx: SuiteModuleContext): void => {
    const mount = ctx.host.components.mountHostSurface
    if (typeof mount !== 'function') return
    const doc = ownerDocumentOf(mountAnchor)
    if (!doc) return
    const nextRoot = createRoot(doc, ctx.host, 'core')
    mountAnchor.append(nextRoot)
    try {
      const handle = mount(nextRoot, SURFACE_ID, {})
      if (!handle) {
        nextRoot.remove()
        return
      }
      surface = handle
      root = nextRoot
      markReady(nextRoot)
    } catch (error) {
      nextRoot.remove()
      throw error
    }
  }

  const mountSuite = async (mountAnchor: ScopedHostRoot, ctx: SuiteModuleContext, token: number): Promise<void> => {
    const doc = ownerDocumentOf(mountAnchor)
    if (!doc) throw new Error('HOMEPAGE_LIBRARY_DOCUMENT_UNAVAILABLE')
    const nextRoot = createRoot(doc, ctx.host, 'suite')
    mountAnchor.append(nextRoot)
    const startedWith = current
    let instance: HomepageSuiteRenderer
    try {
      instance = await startSuite({
        context: ctx,
        root: nextRoot,
        settings: startedWith,
        onFailure: error => handleSuiteFailure(error, token),
      })
    } catch (error) {
      nextRoot.remove()
      throw error
    }
    if (token !== presentationToken || !running) {
      try { instance.stop() } catch { /* best effort */ }
      nextRoot.remove()
      return
    }
    suite = instance
    root = nextRoot
    markReady(nextRoot)
    if (current !== startedWith) instance.update(current)
  }

  const mountPresentation = async (): Promise<void> => {
    const ctx = context
    if (!running || root || mounting || !ctx) return
    const host = ctx.host
    let mountAnchor: ScopedHostRoot
    try {
      mountAnchor = requireScopedHostRoot(host.ui.mount(asMount(LANDING_MOUNT_POINT)), 'HOMEPAGE_LIBRARY_MOUNT_UNAVAILABLE')
    } catch {
      return
    }
    anchor = mountAnchor
    clearStaleRoots(mountAnchor)
    if (!current.enabled) return
    if (renderer === 'core') {
      mountCore(mountAnchor, ctx)
      return
    }

    const token = presentationToken
    mounting = true
    try {
      await mountSuite(mountAnchor, ctx, token)
    } catch (error) {
      if (token !== presentationToken || !running) return
      console.warn(FALLBACK_WARNING, error)
      mountCore(mountAnchor, ctx)
    } finally {
      if (token === presentationToken) mounting = false
    }
  }

  const reportMountError = (error: unknown): void => {
    console.error('[Lumiverse Suite] homepage_library presentation failed.', error)
  }

  /** A Suite renderer that fails after start hands the library to core for the rest of this enable. */
  const handleSuiteFailure = (error: unknown, token: number): void => {
    if (!running || token !== presentationToken || renderer !== 'suite') return
    console.warn(FALLBACK_WARNING, error)
    clearPresentation()
    const ctx = context
    const mountAnchor = anchor
    if (!running || !ctx || !mountAnchor) return
    try {
      mountCore(mountAnchor, ctx)
    } catch (fallbackError) {
      console.error('[Lumiverse Suite] homepage_library core fallback failed.', fallbackError)
    }
  }

  const applySettings = (value: unknown): void => {
    const next = normalizeHomepageLibrarySettings(value)
    if (sameHomepageLibrarySettings(current, next)) return
    const enabledChanged = current.enabled !== next.enabled
    current = next
    if (!running) return
    if (enabledChanged) {
      clearPresentation()
      mountPresentation().catch(reportMountError)
      return
    }
    suite?.update(current)
  }

  const applyRenderer = (value: unknown): void => {
    const next = normalizeHomepageLibraryRenderer(value)
    if (next === renderer) return
    renderer = next
    if (!running) return
    clearPresentation()
    mountPresentation().catch(reportMountError)
  }

  const readRenderer = async (api: SuiteSettingsAPI): Promise<HomepageLibraryRenderer> => {
    try {
      return normalizeHomepageLibraryRenderer(await api.get<unknown>(HOMEPAGE_LIBRARY_RENDERER_KEY))
    } catch {
      return 'core'
    }
  }

  const loadSettings = async (api: SuiteSettingsAPI): Promise<HomepageLibrarySettings> => {
    privateFallback = typeof api.core?.get !== 'function'
    if (!privateFallback) {
      try {
        return normalizeHomepageLibrarySettings(api.core.get(CORE_SETTINGS_KEY))
      } catch (error) {
        if (!isUnknownCoreError(error)) throw error
        privateFallback = true
      }
    }
    const saved = await api.get<unknown>(HOMEPAGE_LIBRARY_SETTINGS_KEY)
    const normalized = normalizeHomepageLibrarySettings(saved)
    let needsPersist = saved === undefined
    try { needsPersist ||= JSON.stringify(saved) !== JSON.stringify(normalized) } catch { needsPersist = true }
    if (needsPersist) await api.set(HOMEPAGE_LIBRARY_SETTINGS_KEY, normalized)
    return normalized
  }

  return {
    id: MODULE_ID,
    async start(moduleContext?: SuiteModuleContext) {
      if (running || starting || !moduleContext) return
      starting = true
      const startGeneration = ++lifecycleGeneration
      context = moduleContext
      settingsApi = requireSuiteSettings(moduleContext)
      const api = settingsApi
      try {
        current = await loadSettings(api)
        renderer = await readRenderer(api)
        if (startGeneration !== lifecycleGeneration || context !== moduleContext || !starting) return
        running = true
        starting = false
        if (privateFallback) {
          stopPrivateWatch = dispose(api.watch<unknown>(HOMEPAGE_LIBRARY_SETTINGS_KEY, value => {
            if (running) applySettings(value)
          }))
        } else {
          if (typeof api.core.watch !== 'function') throw new Error('CORE_SETTINGS_WATCH_UNAVAILABLE')
          stopCanonicalWatch = dispose(api.core.watch<unknown>(CORE_SETTINGS_KEY, value => {
            if (running) applySettings(value)
          }))
        }
        stopRendererWatch = dispose(api.watch<unknown>(HOMEPAGE_LIBRARY_RENDERER_KEY, value => {
          if (running) applyRenderer(value)
        }))
        await mountPresentation()
      } catch (error) {
        starting = false
        running = false
        stopRendererWatch()
        stopRendererWatch = () => undefined
        stopCanonicalWatch()
        stopCanonicalWatch = () => undefined
        stopPrivateWatch()
        stopPrivateWatch = () => undefined
        clearPresentation()
        context = undefined
        settingsApi = undefined
        anchor = undefined
        throw error
      }
    },
    stop() {
      if (!running && !starting && !context) return
      lifecycleGeneration += 1
      running = false
      starting = false
      stopRendererWatch()
      stopRendererWatch = () => undefined
      stopCanonicalWatch()
      stopCanonicalWatch = () => undefined
      stopPrivateWatch()
      stopPrivateWatch = () => undefined
      clearPresentation()
      context = undefined
      settingsApi = undefined
      anchor = undefined
    },
  }
}

export default createHomepageLibraryModule
