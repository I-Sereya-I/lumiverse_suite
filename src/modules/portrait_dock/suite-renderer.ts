import type { SuiteModuleContext } from '../../suite'
import {
  createPortraitDockHostAdapter,
  type PortraitDockHostAdapter,
  type PortraitDockSurface,
} from './host-adapter'
import {
  getPortraitLayoutReclaim,
  isMobilePortraitViewport,
  modeForDockSide,
  portraitBounds,
  resolveBodyPortraitRect,
  resolveDockedPortraitImageRect,
  resolveDockReclaimStyle,
  resolvePortraitFitSize,
  resolvePortraitRatio,
  shouldAutoOpenPortraitForChat,
  type PortraitDockSide,
  type PortraitNaturalSize,
  type PortraitViewport,
} from './geometry'
import {
  PORTRAIT_DOCK_CANONICAL_KEY,
  PORTRAIT_DOCK_SETTINGS_KEY,
  defaultPortraitDockSettings,
  mergeLegacyPortraitDockSettings,
  normalizePortraitDockSettings,
} from './settings-model'
import { createPortraitDockRuntime, type PortraitDockRuntime } from './runtime'
import { PORTRAIT_DOCK_CSS } from './styles'
import type {
  PortraitActiveState,
  PortraitDockRect,
  PortraitDockSettings,
  PortraitPreviewRequest,
  PortraitViewModel,
} from './types'

const LAYOUT_RETRY_DELAY_MS = 50
/** Gives the host's chat body a few seconds to mount before the dock is revealed anyway. */
const MAX_LAYOUT_RETRIES = 120

export interface PortraitSuiteRenderer {
  stop(): void
}

export interface PortraitSuiteRendererOptions {
  readonly context: SuiteModuleContext
  /** Called once if the renderer fails after start. The renderer has already stopped itself. */
  readonly onFailure: (error: unknown) => void
  /** Window for viewport and preview listeners; defaults to the global window. */
  readonly view?: Window
}

type Placement = 'body' | 'side'
type ReclaimStyle = { readonly order?: number; readonly marginLeft?: number; readonly marginRight?: number }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sameSettings(left: PortraitDockSettings, right: PortraitDockSettings): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function activeKey(value: PortraitActiveState): string {
  return `${value.chatId ?? ''}|${value.characterId ?? ''}|${value.avatarImageId ?? ''}`
}

function sameElements(left: readonly Element[], right: readonly Element[]): boolean {
  return left.length === right.length && left.every((element, index) => element === right[index])
}

function naturalSizeOf(root: HTMLElement): PortraitNaturalSize | null {
  const image = root.querySelector<HTMLImageElement>('img.portrait-dock__image')
  const width = Number(image?.dataset.naturalWidth)
  const height = Number(image?.dataset.naturalHeight)
  return width > 0 && height > 0 ? { width, height } : null
}

function applyReclaim(root: HTMLElement, style: ReclaimStyle | undefined): void {
  root.style.order = style?.order === undefined ? '' : String(style.order)
  root.style.marginLeft = style?.marginLeft === undefined ? '' : `${style.marginLeft}px`
  root.style.marginRight = style?.marginRight === undefined ? '' : `${style.marginRight}px`
}

/** Floating docks and core's mobile viewports (coarse pointer or narrow layout) take the body card; everything else docks to a side. */
function placementFor(settings: PortraitDockSettings, viewport: PortraitViewport, coarsePointer: boolean): Placement {
  return settings.mode === 'floating' || isMobilePortraitViewport(viewport, coarsePointer) ? 'body' : 'side'
}

/**
 * Starts the Suite-owned portrait dock. Settings live in a private row written
 * only by the Suite; the core canonical blob is read and watched, never written.
 * Rejects if the initial render cannot mount, so the caller can fall back.
 */
export async function startPortraitSuiteRenderer(options: PortraitSuiteRendererOptions): Promise<PortraitSuiteRenderer> {
  const { context } = options
  const api = context.settings
  if (!api) throw new Error('SETTINGS_API_UNAVAILABLE')
  const host: PortraitDockHostAdapter = createPortraitDockHostAdapter(context.host, options.view)

  let running = false
  let started = false
  let failed = false
  let settings: PortraitDockSettings = defaultPortraitDockSettings()
  let displayRect: PortraitDockRect = { ...settings.rect }
  let closedChatId: string | null = null
  let currentActive: PortraitActiveState = { chatId: null, characterId: null, avatarImageId: null }
  let resolved: PortraitViewModel | null = null
  let manualPreview: PortraitViewModel | null = null
  let portraitToken = 0
  let lastCanonical: unknown
  let surface: PortraitDockSurface | undefined
  let surfacePlacement: Placement | undefined
  let runtime: PortraitDockRuntime | undefined
  let dragDispose: (() => void) | undefined
  let stopLayoutWatch: (() => void) | undefined
  let observed: readonly Element[] = []
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let retries = 0
  let disposeStyle: (() => void) | undefined
  const disposers: Array<() => void> = []

  const persist = (): void => {
    api.set(PORTRAIT_DOCK_SETTINGS_KEY, settings).catch(() => undefined)
  }

  const shownModel = (): PortraitViewModel | null => manualPreview ?? resolved

  const displaySettings = (): PortraitDockSettings => ({ ...settings, rect: { ...displayRect } })

  const teardownSurface = (): void => {
    if (retryTimer !== undefined) {
      clearTimeout(retryTimer)
      retryTimer = undefined
    }
    retries = 0
    stopLayoutWatch?.()
    stopLayoutWatch = undefined
    observed = []
    dragDispose?.()
    dragDispose = undefined
    runtime?.destroy()
    runtime = undefined
    surface?.destroy()
    surface = undefined
    surfacePlacement = undefined
  }

  const stop = (): void => {
    if (!running) return
    running = false
    for (const dispose of disposers.splice(0)) {
      try { dispose() } catch { /* each subscription tears down independently */ }
    }
    teardownSurface()
    disposeStyle?.()
    disposeStyle = undefined
  }

  const fail = (error: unknown): void => {
    if (failed) return
    failed = true
    stop()
    options.onFailure(error)
  }

  /** Synchronous errors throw during start so the caller can fall back; later ones fail the renderer. */
  const guard = <Args extends unknown[]>(handler: (...args: Args) => void) => (...args: Args): void => {
    if (!running) return
    if (!started) {
      handler(...args)
      return
    }
    try {
      handler(...args)
    } catch (error) {
      fail(error)
    }
  }

  const viewport = (): PortraitViewport => host.readViewport()

  /** Pushes the shown model and re-fits: a different image has a different natural size. */
  const showModel = (): void => {
    runtime?.update(shownModel())
    guard(layout)()
  }

  const refreshPortrait = async (): Promise<void> => {
    const token = ++portraitToken
    const active = currentActive
    const next = await host.resolvePortrait(active)
    if (!running || token !== portraitToken) return
    resolved = next
    showModel()
  }

  const scheduleLayoutRetry = (): boolean => {
    if (retries >= MAX_LAYOUT_RETRIES) return false
    retries += 1
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      guard(layout)()
    }, LAYOUT_RETRY_DELAY_MS)
    return true
  }

  /** Re-anchors when the chat body, column or content resizes. Re-arms only when the measured elements change. */
  const observe = (elements: readonly HTMLElement[]): void => {
    if (sameElements(observed, elements)) return
    stopLayoutWatch?.()
    stopLayoutWatch = undefined
    observed = [...elements]
    stopLayoutWatch = host.watchLayout(elements, () => guard(layout)())
  }

  /**
   * Body placements (floating, narrow or coarse-pointer viewports) take core's non-docked card:
   * a fitted size anchored to the default side unless a user-sized rect keeps its saved position.
   * Side docks anchor to their lane and reclaim the chat column. The fit comes from the natural
   * size and stays transient; it is never written back to settings.
   */
  function layout(): void {
    if (!surface || !runtime) return
    const root = surface.root
    const view = viewport()
    const bounds = portraitBounds(settings, view)
    const fitSize = resolvePortraitFitSize(settings, bounds, naturalSizeOf(root))
    if (surfacePlacement === 'body') {
      applyReclaim(root, undefined)
      displayRect = resolveBodyPortraitRect(settings, fitSize, view)
      root.style.visibility = ''
      runtime.updateSettings(displaySettings())
      return
    }
    const side: PortraitDockSide = settings.mode === 'side-left' ? 'left' : 'right'
    const measured = host.measureSideLayout(root)
    if (!measured) {
      if (scheduleLayoutRetry()) return
      // The chat body never appeared; reveal the dock anchored to its side rather than hide it.
      applyReclaim(root, undefined)
      displayRect = resolveDockedPortraitImageRect(fitSize, settings.rect, side, bounds, view)
      root.style.visibility = ''
      runtime.updateSettings(displaySettings())
      return
    }
    displayRect = resolveDockedPortraitImageRect(fitSize, settings.rect, side, bounds, view)
    applyReclaim(
      root,
      resolveDockReclaimStyle(side, getPortraitLayoutReclaim(measured.bodyWidth, measured.contentWidth, displayRect.width)),
    )
    root.style.visibility = ''
    retries = 0
    observe(measured.elements)
    runtime.updateSettings(displaySettings())
  }

  const ensureSurface = (): void => {
    const placement = placementFor(settings, viewport(), host.readCoarsePointer())
    if (surface && surfacePlacement === placement) return
    teardownSurface()
    const created = host.createSurface(settings.mode, placement === 'body')
    if (!created) throw new Error('PORTRAIT_SUITE_MOUNT_UNAVAILABLE')
    surface = created
    surfacePlacement = placement
    created.root.dataset.placement = placement
    if (placement === 'side') created.root.style.visibility = 'hidden'
    const root = created.root
    runtime = createPortraitDockRuntime({
      root,
      settings: displaySettings(),
      onSettingsChange: guard((next: PortraitDockSettings) => {
        if (settings.open && !next.open) closedChatId = currentActive.chatId
        commit(next)
      }),
      availableSize: viewport,
      onNaturalSize: () => guard(layout)(),
      document: root.ownerDocument,
    })
    dragDispose = host.bindGeometry(root, {
      settings: displaySettings,
      aspectRatio: () => resolvePortraitRatio(naturalSizeOf(root)),
      freeform: () => surfacePlacement === 'body',
      onCommit: guard((rect: PortraitDockRect, dockSide?: PortraitDockSide) => {
        const mode = dockSide ? modeForDockSide(dockSide) : settings.mode
        commit({ ...settings, mode, rect })
      }),
    })
    runtime.update(shownModel())
    void refreshPortrait().catch(fail)
  }

  function apply(): void {
    if (!running) return
    if (!settings.enabled) {
      teardownSurface()
      return
    }
    ensureSurface()
    layout()
  }

  /** Every change is persisted to the private row, then the surface is reconciled. */
  function commit(next: PortraitDockSettings): void {
    settings = normalizePortraitDockSettings(next)
    persist()
    apply()
  }

  const handleActive = guard((active: PortraitActiveState): void => {
    const changed = activeKey(active) !== activeKey(currentActive)
    currentActive = active
    if (changed) {
      manualPreview = null
      void refreshPortrait().catch(fail)
    }
    const wantOpen = shouldAutoOpenPortraitForChat(active.chatId, closedChatId, settings.open)
    if (wantOpen !== settings.open) commit({ ...settings, open: wantOpen })
  })

  const handleCanonical = guard((value: unknown): void => {
    const previous = lastCanonical
    lastCanonical = value
    if (!isRecord(value)) return
    const merged = mergeLegacyPortraitDockSettings(settings, previous, value)
    if (sameSettings(merged, settings)) return
    commit(merged)
  })

  const handleViewport = guard((): void => {
    if (settings.enabled) apply()
  })

  const handlePreview = (request: PortraitPreviewRequest): boolean => {
    if (!running || !started || !settings.enabled || !surface) return false
    try {
      manualPreview = {
        chatId: currentActive.chatId ?? '',
        characterId: currentActive.characterId ?? '',
        name: request.caption ?? 'Preview',
        imageUrl: request.imageUrl,
        source: request.source ?? 'preview',
      }
      showModel()
      if (!settings.open) commit({ ...settings, open: true })
      return true
    } catch (error) {
      fail(error)
      return false
    }
  }

  // Initial state: the private row is authoritative once it exists. The first
  // run imports the canonical blob once. `enabled` always follows core.
  const saved = await api.get<unknown>(PORTRAIT_DOCK_SETTINGS_KEY)
  let canonical: unknown
  try {
    canonical = api.core.get<unknown>(PORTRAIT_DOCK_CANONICAL_KEY)
  } catch {
    // Legacy hosts reject unknown canonical keys; the private row remains usable.
    canonical = undefined
  }
  lastCanonical = canonical
  let initial = saved === undefined
    ? mergeLegacyPortraitDockSettings(defaultPortraitDockSettings(), undefined, canonical)
    : normalizePortraitDockSettings(saved)
  if (isRecord(canonical) && typeof canonical.enabled === 'boolean') {
    initial = normalizePortraitDockSettings({ ...initial, enabled: canonical.enabled })
  }
  settings = initial
  displayRect = { ...settings.rect }
  if (saved === undefined) persist()

  disposeStyle = context.styles?.add(PORTRAIT_DOCK_CSS, { scope: 'global' })
  running = true

  try {
    try {
      disposers.push(api.core.watch<unknown>(PORTRAIT_DOCK_CANONICAL_KEY, value => handleCanonical(value)))
    } catch {
      // Legacy hosts without canonical settings keep the private row only.
    }
    disposers.push(host.subscribeActive(active => handleActive(active)))
    disposers.push(host.subscribeViewport(() => handleViewport()))
    disposers.push(host.subscribePreview(request => handlePreview(request)))
    apply()
    handleActive(host.readActive())
  } catch (error) {
    stop()
    throw error
  }

  started = true
  return { stop }
}
