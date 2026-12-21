import type { SuiteModule, SuiteModuleContext } from '../../suite'
import { createProductivityHostSurfaceModule } from '../../shared/productivity-host-surface'
import type { SuiteSettingsAPI } from '../../shared/settings'
import { resizeVariantRect, resolveOpenRect, sameRect } from './geometry'
import { createConnectionsPickerHostAdapter, type ConnectionsPickerFloatPanel, type ConnectionsPickerHostAdapter } from './host-adapter'
import {
  metadataFavoriteModels,
  metadataTagIds,
  recordRecentId,
  toggleFavoriteId,
  withFavoriteModel,
  withTagAssignment,
} from './profile-model'
import { attachResizeGrip } from './resize-grip'
import { createConnectionsRest, describeConnectionsError } from './rest'
import {
  renderConnectionsPicker,
  type ConnectionsPickerOutcome,
  type ConnectionsPickerRuntime,
  type ConnectionsPickerRuntimeActions,
  type ConnectionsPickerRuntimeUpdate,
} from './runtime'
import { CONNECTIONS_PICKER_CSS } from './styles'
import { CONNECTIONS_PICKER_SETTINGS_KEY, normalizeConnectionsPickerSettings, type ConnectionsPickerSettings } from './settings-model'
import {
  CONNECTIONS_PICKER_RENDERER_KEY,
  CONNECTIONS_PICKER_SUITE_STATE_KEY,
  composeConnectionsPickerViewSettings,
  createConnectionsPickerSuiteState,
  mirrorCoreConnectionsPickerLists,
  normalizeConnectionsPickerRenderer,
  normalizeConnectionsPickerSuiteState,
  seedConnectionsPickerSuiteState,
  type ConnectionsPickerRenderer,
  type ConnectionsPickerSuiteState,
  type ConnectionsPickerViewSettings,
} from './suite-state'
import type { ConnectionPickerProfile, ConnectionsPickerRect, ConnectionsPickerVariant } from './types'

/** Core-owned, read-only blob. The suite mirrors its display preferences and never writes it. */
const CORE_SETTINGS_KEY = 'connectionsPickerSettings'
const PANEL_TOOLTIP = 'Connections'
const HEADER_SELECTOR = '.connections-picker__header'

type ActiveMode = 'idle' | 'core' | 'suite'

interface OpenPanel {
  readonly float: ConnectionsPickerFloatPanel
  readonly section: HTMLElement
  readonly grip: HTMLElement
  readonly stops: Array<() => void>
  rect: ConnectionsPickerRect
  /** True once the user dragged or resized the panel. Only those rects are remembered on close. */
  edited: boolean
  runtime: ConnectionsPickerRuntime | undefined
  /** Detaches the bottom-right grip. Replaced whenever the variant changes its bounds. */
  stopResize: () => void
}

/** How often a stored-state read is retried while the Suite cannot yet tell whether a row exists. */
const SUITE_STATE_RETRY_MS = 1500
const SUITE_STATE_RETRY_LIMIT = 5

function warn(message: string, error?: unknown): void {
  console.warn(`[Lumiverse Suite] connections_picker: ${message}`, error)
}

function safeCall(operation: (() => void) | undefined): void {
  try {
    operation?.()
  } catch (error) {
    warn('cleanup step failed.', error)
  }
}

function withRect(
  rects: Readonly<Partial<Record<ConnectionsPickerVariant, ConnectionsPickerRect>>>,
  variant: ConnectionsPickerVariant,
  rect: ConnectionsPickerRect,
): Partial<Record<ConnectionsPickerVariant, ConnectionsPickerRect>> {
  const next: Partial<Record<ConnectionsPickerVariant, ConnectionsPickerRect>> = { ...rects }
  next[variant] = { ...rect }
  return next
}

/**
 * Only the header drags the panel, the same as core's frame. The host drags a chromeless
 * float from anywhere on its surface, so presses elsewhere stop propagating before the
 * host sees them. Propagation stops, not the default action, so focus, text selection and
 * clicks inside the picker work as they do everywhere else.
 */
function guardPanelDrag(root: HTMLElement): () => void {
  const onPointerDown = (event: PointerEvent): void => {
    const target = event.target as Element | null
    if (target && typeof target.closest === 'function' && target.closest(HEADER_SELECTOR)) return
    event.stopPropagation()
  }
  root.addEventListener('pointerdown', onPointerDown)
  return () => root.removeEventListener('pointerdown', onPointerDown)
}

/** Calls `onResize` whenever the window's viewport changes size. The host clamps floats only on create or move. */
function watchViewport(doc: Document, onResize: () => void): () => void {
  const view = doc.defaultView
  if (!view || typeof view.addEventListener !== 'function') return () => undefined
  view.addEventListener('resize', onResize)
  return () => view.removeEventListener('resize', onResize)
}

/** Calls `onResize` whenever the picker's content changes size. Core's picker observes its own size the same way. */
function watchContentSize(section: HTMLElement, onResize: () => void): () => void {
  if (typeof globalThis.ResizeObserver !== 'function') return () => undefined
  const observer = new globalThis.ResizeObserver(() => onResize())
  observer.observe(section)
  return () => observer.disconnect()
}

async function readSetting(settings: SuiteSettingsAPI, key: string): Promise<{ readonly ok: boolean; readonly value: unknown }> {
  try {
    return { ok: true, value: await settings.get<unknown>(key) }
  } catch (error) {
    warn(`could not read ${key}.`, error)
    return { ok: false, value: undefined }
  }
}

function readCoreBlob(settings: SuiteSettingsAPI): unknown {
  try {
    return settings.core.get<unknown>(CORE_SETTINGS_KEY)
  } catch {
    // Older hosts reject unknown canonical keys; defaults still apply.
    return undefined
  }
}

/**
 * Connections picker module. The core renderer is the default; the Suite renderer is opt-in. The core
 * productivity host surface runs only when `connections_picker:renderer` is
 * `core`, or after a Suite render failure forces the fallback. Exactly one
 * renderer owns the quick toolbar action at a time.
 */
export function createConnectionsPickerModule(): SuiteModule {
  const core = createProductivityHostSurfaceModule({
    id: 'connections_picker',
    surfaceId: 'connections_picker.panel',
    settingsKey: CONNECTIONS_PICKER_SETTINGS_KEY,
    coreSettingsKey: CORE_SETTINGS_KEY,
    normalize: normalizeConnectionsPickerSettings,
    enabled: settings => settings.enabled,
    mountPoint: () => 'chat_actions',
    quickToolbarAction: {
      id: 'lumiverse_suite.connections_picker.open',
      label: 'Connections Picker',
      subtitle: 'Choose the active connection and model',
      iconName: 'waypoints',
    },
  })

  let running = false
  let context: SuiteModuleContext | undefined
  let settings: SuiteSettingsAPI | undefined
  let active: ActiveMode = 'idle'
  let renderer: ConnectionsPickerRenderer = 'core'
  let forcedCore = false
  let coreBlob: unknown
  let canonical: ConnectionsPickerSettings = normalizeConnectionsPickerSettings(undefined)
  let suiteState: ConnectionsPickerSuiteState = createConnectionsPickerSuiteState()
  /**
   * True once the stored Suite row has been read (found, or confirmed absent). Until then the Suite
   * keeps its state in memory only: writing a seeded state over an unread row would replace the
   * user's saved variant, rects and lists with defaults.
   */
  let suiteStateStored = false
  let suiteStateRetry: ReturnType<typeof setTimeout> | undefined
  let suiteStateAttempts = 0
  let adapter: ConnectionsPickerHostAdapter | undefined
  let profiles: ConnectionPickerProfile[] = []
  let activeId: string | null = null
  let panel: OpenPanel | undefined
  let stopAction: (() => void) | undefined
  let disposeStyles: (() => void) | undefined
  let stopSuiteWatchers: Array<() => void> = []
  let stopSettingsWatchers: Array<() => void> = []
  let chain: Promise<void> = Promise.resolve()

  /** Serialises mode transitions. Rejections surface to the awaiting caller only. */
  const enqueue = (operation: () => Promise<void>): Promise<void> => {
    const run = chain.then(operation)
    chain = run.then(() => undefined, () => undefined)
    return run
  }

  const later = (operation: () => Promise<void>, message: string): void => {
    void enqueue(operation).catch(error => warn(message, error))
  }

  const viewSettings = (): ConnectionsPickerViewSettings => composeConnectionsPickerViewSettings(suiteState, canonical)

  const persistSuiteState = (): void => {
    if (!suiteStateStored) {
      // The stored row is unknown, so this write could replace it. Keep the change in memory and read the row again.
      if (!running) return
      warn('picker state is not loaded yet; the change is kept for this session only.')
      // A user change starts a fresh round of read attempts, so a later change can still be saved.
      if (settings) {
        suiteStateAttempts = 0
        scheduleSuiteStateRead(settings)
      }
      return
    }
    try {
      void Promise.resolve(settings?.set(CONNECTIONS_PICKER_SUITE_STATE_KEY, suiteState)).catch(error => warn('could not save picker state.', error))
    } catch (error) {
      warn('could not save picker state.', error)
    }
  }

  /** Runs a renderer step; any throw makes the Suite renderer fall back to core. */
  const guard = (operation: () => void): void => {
    try {
      operation()
    } catch (error) {
      suiteFailed(error)
    }
  }

  /** Pushes new data into the open picker, then refits the compact variant to its new content. */
  const updatePanel = (next: ConnectionsPickerRuntimeUpdate): void => {
    guard(() => {
      const current = panel
      if (!current) return
      current.runtime?.update(next)
      refitCompact(current)
    })
  }

  const pushSettings = (): void => {
    updatePanel({ settings: viewSettings() })
  }

  const rememberRect = (variant: ConnectionsPickerVariant, rect: ConnectionsPickerRect): void => {
    if (sameRect(suiteState.variantRects[variant], rect)) return
    suiteState = { ...suiteState, variantRects: withRect(suiteState.variantRects, variant, rect) }
    persistSuiteState()
  }

  /** A user drag or resize ends here. Only these rects are remembered; a rect clamped to the viewport is not. */
  const commitRect = (rect: ConnectionsPickerRect): void => {
    if (!panel) return
    panel.rect = { ...rect }
    panel.edited = true
    rememberRect(suiteState.variant, panel.rect)
  }

  /** Where a variant opens: anchored above the composer for the compact variant, otherwise remembered or centred. */
  const openRectFor = (variant: ConnectionsPickerVariant, remembered: ConnectionsPickerRect | undefined): ConnectionsPickerRect => {
    const host = adapter
    if (!host) throw new Error('CONNECTIONS_PICKER_HOST_UNAVAILABLE')
    return resolveOpenRect({ variant, remembered, viewport: host.viewport(), anchor: host.anchorRect() })
  }

  /** Moves and resizes the host float, skipping the call when nothing changed. The suite's own record follows. */
  const applyPanelRect = (current: OpenPanel, rect: ConnectionsPickerRect): void => {
    if (sameRect(current.rect, rect)) return
    current.rect = { ...rect }
    current.float.setSize(rect.width, rect.height)
    current.float.moveTo(rect.x, rect.y)
  }

  /**
   * The compact variant follows its content: its height is the picker's measured height,
   * clamped to its bounds, and it stays anchored above the composer. The height is not
   * remembered; only user drags are.
   */
  const refitCompact = (current: OpenPanel): void => {
    const host = adapter
    if (!host || panel !== current || suiteState.variant !== 'A') return
    const measured = host.measure(current.section)
    if (!measured || measured.height <= 0) return
    applyPanelRect(current, openRectFor('A', { ...current.rect, height: measured.height }))
  }

  /**
   * Re-fits an open panel when the viewport changes. The host clamps a float to the viewport only when
   * it is created or moved, so a panel opened in a small viewport stays small after the window grows.
   * Layouts B and C come back to their saved rect here; the compact variant is re-measured as before.
   */
  const reconcilePanelRect = (current: OpenPanel): void => {
    guard(() => {
      if (panel !== current) return
      if (suiteState.variant === 'A') {
        refitCompact(current)
        return
      }
      applyPanelRect(current, openRectFor(suiteState.variant, suiteState.variantRects[suiteState.variant]))
    })
  }

  /** Sizes the root for the variant and attaches or detaches the grip. The compact variant is content-sized and has none. */
  const applyVariantLayout = (current: OpenPanel): void => {
    const host = adapter
    const compact = suiteState.variant === 'A'
    const root = current.float.root
    root.style.position = 'relative'
    root.style.width = '100%'
    root.style.height = compact ? 'auto' : '100%'
    current.grip.hidden = compact
    current.stopResize()
    current.stopResize = compact || !host
      ? () => undefined
      : attachResizeGrip({
          grip: current.grip,
          readRect: () => ({ ...current.rect }),
          resized: (start, dx, dy) => resizeVariantRect(start, dx, dy, suiteState.variant, host.viewport()),
          toLayoutPx: renderedPx => host.toLayoutPx(renderedPx),
          onChange: rect => {
            current.rect = { ...rect }
            current.float.setSize(rect.width, rect.height)
          },
          onCommit: rect => commitRect({ ...rect }),
        })
  }

  const closePanel = (): void => {
    const current = panel
    if (!current) return
    panel = undefined
    // A panel that only fitted itself to the viewport must not overwrite the saved size.
    if (current.edited) rememberRect(suiteState.variant, current.rect)
    for (const stop of current.stops) safeCall(stop)
    safeCall(current.stopResize)
    safeCall(() => current.runtime?.destroy())
    safeCall(() => current.float.destroy())
  }

  const emitSelected = (profileId: string): void => {
    const profile = profiles.find(candidate => candidate.id === profileId)
    const modelId = profile?.model ? profile.model : undefined
    try {
      context?.bus?.emit('connections/selected', modelId ? { profileId, modelId } : { profileId })
    } catch (error) {
      warn('could not publish the selection.', error)
    }
  }

  const rest = createConnectionsRest()

  /** Switches the host's active connection and records it as recent. Used by picking and by a model save. */
  const activateProfile = async (profileId: string): Promise<boolean> => {
    const current = adapter
    if (!current) return false
    const ok = await current.activate(profileId)
    if (ok) {
      activeId = profileId
      suiteState = {
        ...suiteState,
        recentsEdited: true,
        recentProfileIds: recordRecentId(suiteState.recentProfileIds, profileId),
      }
      persistSuiteState()
      updatePanel({ settings: viewSettings(), activeProfileId: profileId })
      emitSelected(profileId)
    }
    return ok
  }

  /** Keeps the picker's profile list in step with a server-confirmed metadata write. */
  const applyServerMetadata = (profileId: string, metadata: Record<string, unknown>): void => {
    profiles = profiles.map(profile => (profile.id === profileId
      ? { ...profile, favoriteModels: metadataFavoriteModels(metadata), tagIds: metadataTagIds(metadata) }
      : profile))
    updatePanel({ profiles })
  }

  const writeMetadata = async (
    profileId: string,
    transform: (metadata: Record<string, unknown>) => Record<string, unknown>,
    action: string,
  ): Promise<ConnectionsPickerOutcome> => {
    try {
      applyServerMetadata(profileId, await rest.updateMetadata(profileId, transform))
      return { ok: true }
    } catch (error) {
      return { ok: false, message: describeConnectionsError(action, error) }
    }
  }

  const pickerActions: ConnectionsPickerRuntimeActions = {
    activate: profileId => activateProfile(profileId),
    toggleFavorite(profileId) {
      // Toggling mirrors core's list first (see mirrorCoreConnectionsPickerLists), then the Suite owns it.
      suiteState = {
        ...suiteState,
        favoritesEdited: true,
        favoriteProfileIds: toggleFavoriteId(suiteState.favoriteProfileIds, profileId),
      }
      persistSuiteState()
      pushSettings()
    },
    setVariant(next) {
      setVariant(next)
    },
    mountModels(target, view, handlers) {
      return adapter?.mountModels(target, view, handlers)
    },
    async listModels(profileId) {
      try {
        const list = await rest.listModels(profileId)
        // A problem reported with HTTP 200 (such as missing credentials) is shown as a failed read.
        if (list.error) return { ok: false, message: list.error }
        return { ok: true, models: list.models, labels: list.labels }
      } catch (error) {
        return { ok: false, message: describeConnectionsError('Could not load models', error) }
      }
    },
    async saveModel(profileId, model) {
      try {
        await rest.setModel(profileId, model)
      } catch (error) {
        return { ok: false, message: describeConnectionsError('Could not save the model', error) }
      }
      profiles = profiles.map(profile => (profile.id === profileId ? { ...profile, model } : profile))
      updatePanel({ profiles })
      const switched = await activateProfile(profileId)
      return switched ? { ok: true } : { ok: true, message: 'Model saved, but the active connection could not be switched.' }
    },
    setFavoriteModel: (profileId, model, favorite) => writeMetadata(
      profileId,
      current => withFavoriteModel(current, model, favorite),
      'Could not update favorite models',
    ),
    setTagAssigned: (profileId, tagId, assigned) => writeMetadata(
      profileId,
      current => withTagAssignment(current, tagId, assigned),
      'Could not update tags',
    ),
    openConnectionsManager() {
      adapter?.openConnectionsManager()
    },
    close() {
      closePanel()
    },
  }

  /** Lays an open panel out for the current variant: its saved rect, its size grip, then the compact fit. */
  const relayoutPanel = (current: OpenPanel): void => {
    const variant = suiteState.variant
    applyPanelRect(current, openRectFor(variant, suiteState.variantRects[variant]))
    applyVariantLayout(current)
    refitCompact(current)
  }

  const setVariant = (next: ConnectionsPickerVariant): void => {
    if (suiteState.variant === next) return
    suiteState = { ...suiteState, variant: next }
    persistSuiteState()
    const current = panel
    if (current) guard(() => relayoutPanel(current))
    pushSettings()
  }

  const openPanel = (): void => {
    if (!running || active !== 'suite' || !adapter) return
    if (panel) {
      panel.runtime?.focusSearch()
      return
    }
    const host = adapter
    try {
      const variant = suiteState.variant
      const rect = openRectFor(variant, suiteState.variantRects[variant])
      const float = host.openFloat(rect, PANEL_TOOLTIP)
      if (!float) throw new Error('FLOAT_WIDGET_UNAVAILABLE')
      const doc = float.root.ownerDocument
      const section = doc.createElement('section')
      const grip = doc.createElement('div')
      grip.className = 'connections-picker__resize'
      grip.setAttribute('aria-hidden', 'true')
      float.root.dataset.connectionsPickerFloat = ''
      // The grip sits beside the section, not inside it: the section is rebuilt on every render.
      float.root.append(section, grip)
      const opened: OpenPanel = { float, section, grip, rect, edited: false, runtime: undefined, stops: [], stopResize: () => undefined }
      panel = opened
      opened.stops.push(
        float.onDragEnd(position => commitRect({ ...position, width: opened.rect.width, height: opened.rect.height })),
        guardPanelDrag(float.root),
        watchContentSize(section, () => refitCompact(opened)),
        watchViewport(doc, () => reconcilePanelRect(opened)),
      )
      applyVariantLayout(opened)
      opened.runtime = renderConnectionsPicker({
        root: section,
        settings: viewSettings(),
        profiles,
        activeProfileId: activeId,
        actions: pickerActions,
      })
      refitCompact(opened)
    } catch (error) {
      closePanel()
      suiteFailed(error)
    }
  }

  const attachSuiteWatchers = (current: ConnectionsPickerHostAdapter): Array<() => void> => [
    current.onActiveChange(id => {
      if (adapter !== current) return
      activeId = id
      updatePanel({ activeProfileId: id })
    }),
    current.onProfilesChange(() => {
      void current.list().then(next => {
        if (adapter !== current) return
        profiles = next
        updatePanel({ profiles: next })
      }).catch(error => warn('could not refresh connections.', error))
    }),
  ]

  const startSuite = async (ctx: SuiteModuleContext): Promise<void> => {
    const host = createConnectionsPickerHostAdapter(ctx.host)
    adapter = host
    profiles = await host.list()
    activeId = host.activeProfileId()
    disposeStyles = ctx.styles.add(CONNECTIONS_PICKER_CSS, { scope: 'global' })
    stopAction = host.registerQuickToolbarAction(() => openPanel())
    stopSuiteWatchers = attachSuiteWatchers(host)
  }

  const stopSuite = (): void => {
    closePanel()
    for (const stop of stopSuiteWatchers) safeCall(stop)
    stopSuiteWatchers = []
    safeCall(stopAction)
    stopAction = undefined
    safeCall(disposeStyles)
    disposeStyles = undefined
    adapter = undefined
    profiles = []
    activeId = null
  }

  const startCore = async (): Promise<void> => {
    if (!context) return
    await core.start(context)
    active = 'core'
  }

  const stopActive = async (): Promise<void> => {
    try {
      if (active === 'suite') stopSuite()
      else if (active === 'core') await core.stop()
    } catch (error) {
      warn('could not stop the active renderer.', error)
    } finally {
      active = 'idle'
    }
  }

  const fallbackToCore = async (error: unknown): Promise<void> => {
    console.warn('[Lumiverse Suite] connections_picker: suite renderer failed; falling back to the core renderer.', error)
    forcedCore = true
    stopSuite()
    active = 'idle'
    await startCore()
  }

  /** Reports a Suite render failure raised outside a transition, such as a runtime update. */
  const suiteFailed = (error: unknown): void => {
    if (!running) return
    later(async () => {
      if (!running || active !== 'suite') return
      await fallbackToCore(error)
    }, 'could not fall back to the core renderer.')
  }

  const desiredMode = (): ActiveMode => {
    if (!canonical.enabled) return 'idle'
    return renderer === 'core' || forcedCore ? 'core' : 'suite'
  }

  const applyMode = async (): Promise<void> => {
    if (!running || !context) return
    const desired = desiredMode()
    if (desired === active) return
    await stopActive()
    if (desired === 'idle') return
    if (desired === 'core') {
      await startCore()
      return
    }
    try {
      await startSuite(context)
      active = 'suite'
    } catch (error) {
      await fallbackToCore(error)
    }
  }

  const onRendererSetting = (value: unknown): void => {
    const next = normalizeConnectionsPickerRenderer(value)
    if (next === renderer) return
    renderer = next
    forcedCore = false
    later(applyMode, 'could not switch the renderer.')
  }

  const onCoreSettings = (value: unknown): void => {
    const previousEnabled = canonical.enabled
    coreBlob = value
    canonical = normalizeConnectionsPickerSettings(value)
    suiteState = mirrorCoreConnectionsPickerLists(suiteState, canonical)
    if (canonical.enabled !== previousEnabled) {
      later(applyMode, 'could not apply the enabled state.')
      return
    }
    pushSettings()
  }

  const clearSuiteStateRetry = (): void => {
    if (suiteStateRetry !== undefined) clearTimeout(suiteStateRetry)
    suiteStateRetry = undefined
  }

  /**
   * Reads the stored Suite row. A stored row replaces the in-memory state. A missing row keeps the
   * seeded state. Resolves false when the read failed, so the row is still unknown.
   */
  const readSuiteState = async (store: SuiteSettingsAPI): Promise<boolean> => {
    const stored = await readSetting(store, CONNECTIONS_PICKER_SUITE_STATE_KEY)
    if (!stored.ok) return false
    suiteStateStored = true
    if (stored.value !== undefined) suiteState = mirrorCoreConnectionsPickerLists(normalizeConnectionsPickerSuiteState(stored.value), canonical)
    return true
  }

  /** Retries the stored-row read until it succeeds. Writes stay blocked until then. */
  const scheduleSuiteStateRead = (store: SuiteSettingsAPI): void => {
    if (suiteStateStored || suiteStateRetry !== undefined || suiteStateAttempts >= SUITE_STATE_RETRY_LIMIT) return
    suiteStateRetry = setTimeout(() => {
      suiteStateRetry = undefined
      later(async () => {
        if (!running || suiteStateStored) return
        suiteStateAttempts += 1
        if (!(await readSuiteState(store))) {
          scheduleSuiteStateRead(store)
          return
        }
        // The saved variant may differ from the seed the open panel was laid out with.
        const current = panel
        if (current) guard(() => relayoutPanel(current))
        pushSettings()
      }, 'could not read the saved picker state.')
    }, SUITE_STATE_RETRY_MS)
  }

  const stopModule = async (): Promise<void> => {
    running = false
    clearSuiteStateRetry()
    for (const stop of stopSettingsWatchers) safeCall(stop)
    stopSettingsWatchers = []
    await enqueue(stopActive).catch(error => warn('could not stop cleanly.', error))
    suiteStateStored = false
    context = undefined
    settings = undefined
  }

  return {
    id: 'connections_picker',
    async start(moduleContext?: SuiteModuleContext) {
      if (running || !moduleContext) return
      const store: SuiteSettingsAPI | undefined = moduleContext.settings
      if (!store) throw new Error('SETTINGS_API_UNAVAILABLE')
      context = moduleContext
      settings = store
      running = true
      forcedCore = false
      try {
        coreBlob = readCoreBlob(store)
        canonical = normalizeConnectionsPickerSettings(coreBlob)
        renderer = normalizeConnectionsPickerRenderer((await readSetting(store, CONNECTIONS_PICKER_RENDERER_KEY)).value)
        // The seed is only the starting point. Nothing is written here: a restart never replaces the stored row.
        suiteStateStored = false
        suiteStateAttempts = 0
        suiteState = mirrorCoreConnectionsPickerLists(seedConnectionsPickerSuiteState(coreBlob), canonical)
        if (!(await readSuiteState(store))) scheduleSuiteStateRead(store)
        stopSettingsWatchers = [
          (() => {
            try {
              return store.watch<unknown>(CONNECTIONS_PICKER_RENDERER_KEY, onRendererSetting)
            } catch (error) {
              warn('could not watch the renderer setting.', error)
              return () => undefined
            }
          })(),
          (() => {
            try {
              return store.core.watch<unknown>(CORE_SETTINGS_KEY, onCoreSettings)
            } catch (error) {
              warn('could not watch the core settings.', error)
              return () => undefined
            }
          })(),
        ]
        await enqueue(applyMode)
      } catch (error) {
        await stopModule()
        throw error
      }
    },
    async stop() {
      if (!running) return
      await stopModule()
    },
  }
}
