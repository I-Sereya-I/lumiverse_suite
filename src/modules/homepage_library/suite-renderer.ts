/**
 * Suite-owned renderer for the homepage character library.
 *
 * Renders the library itself, so the landing page no longer depends on core's
 * `mountHostSurface`. Query, paging and preview behaviour follow the core hook: a
 * debounced search, tag and sort filters, the All / This Chat / Favorites / Shared
 * scopes, infinite paging with stale-response protection, and a preview panel with
 * image fitting. Host access goes through the public Spindle context only: state
 * selectors, events, surface invocations and private settings. The only network calls
 * are the same-origin REST calls in `api.ts`.
 */
import type { SpindleHostActionParams, SpindleHostSurfaceRef } from 'lumiverse-spindle-types'
import { requireScopedHostRoot, type ScopedHostRoot } from '../../shared/public-sdk'
import type { SuiteHostContext, SuiteModuleContext } from '../../suite'
import {
  HOMEPAGE_LIBRARY_PANEL_STATE_KEY,
  normalizeHomepagePanelState,
  type HomepageLibrarySettings,
  type HomepagePanelState,
} from './types'
import {
  createHomepageLibraryApi,
  isHomepageAbortError,
  type HomepageCharacterSummary,
  type HomepageLibraryApi,
  type HomepagePreview,
  type HomepageTagCount,
} from './api'
import {
  applyCharacterPage,
  buildHomepageSummaryParams,
  clampHomepagePanelImageHeight,
  clampHomepagePanelWidth,
  createCharacterPageState,
  exhaustedCharacterPageState,
  fitHomepagePreviewImageSize,
  fitHomepagePreviewPaneWidth,
  getHomepageAvatarUrl,
  getHomepageCardMetadata,
  getHomepageCompactFooterMaxHeight,
  getHomepageGridMetrics,
  getHomepagePreviewAvailableImageHeightWithGrowth,
  getHomepagePreviewStableFrameWidth,
  getHomepageTagColorRgb,
  getHomepageTagRowsMaxHeight,
  getHomepageVisibleTags,
  HOMEPAGE_CHARACTER_PAGE_SIZE,
  HOMEPAGE_FILTER_LABELS,
  HOMEPAGE_FILTER_ORDER,
  HOMEPAGE_MOBILE_MEDIA_QUERY,
  HOMEPAGE_PANEL_IMAGE_HEIGHT_MAX,
  HOMEPAGE_PANEL_IMAGE_HEIGHT_MIN,
  HOMEPAGE_PREVIEW_DESKTOP_GUTTER,
  HOMEPAGE_PREVIEW_METADATA_MIN_CONTENT_WIDTH,
  HOMEPAGE_PREVIEW_MOBILE_GUTTER,
  HOMEPAGE_PROFILE_TAG_LIMIT,
  HOMEPAGE_SEARCH_DEBOUNCE_MS,
  HOMEPAGE_SORT_OPTIONS,
  homepageQueryKey,
  nextPageOffset,
  resolveHomepageSelectedId,
  resolveHomepageSortField,
  scaleHomepagePreviewImageWidth,
  shouldLoadMore,
  type CharacterPageState,
  type HomepageFilter,
  type HomepagePreviewImageSize,
  type HomepageSortDirection,
  type HomepageSummaryParams,
} from './suite-model'
import { createHomepageIcon, type HomepageIconName } from './suite-icons'
import { HOMEPAGE_SUITE_CSS } from './suite-styles'

export interface HomepageSuiteRenderer {
  readonly renderer: 'suite'
  /** Apply canonical display settings without remounting. */
  update(settings: HomepageLibrarySettings): void
  /** Fetch the next page when the query has one. The sentinel calls this too. */
  loadMore(): void
  stop(): void
}

export interface StartHomepageSuiteRendererOptions {
  readonly context: SuiteModuleContext
  /** The suite-owned root inside the landing mount. The renderer builds its DOM under it. */
  readonly root: ScopedHostRoot
  readonly settings: HomepageLibrarySettings
  /** Called once if the renderer fails after start. The renderer is already torn down. */
  readonly onFailure: (error: unknown) => void
  readonly api?: HomepageLibraryApi
  readonly view?: Window
  readonly debounceMs?: number
}

type Dispose = () => void

const PREVIEW_TITLE_ID = 'homepage-character-preview-title'
const SETTINGS_ANCHOR_ID = 'homepage-character-library-settings'
const LIBRARY_EVENTS = ['CHARACTER_CREATED', 'CHARACTER_EDITED', 'CHARACTER_DELETED', 'CHARACTER_LIBRARY_CHANGED'] as const
const RECENCY_EVENTS = ['MESSAGE_SENT', 'CHAT_CREATED', 'CHAT_CHANGED', 'CHAT_DELETED', 'CHAT_FORKED'] as const
const PREVIEW_FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'

/** A sentinel or size observer. It is only ever attached to elements inside the suite-owned mount root. */
interface ObserverHandle {
  observe(target: Element): void
  disconnect(): void
}

/** Built from the mount root's own window. Nothing is looked up on the document. */
function sentinelObserverFor(root: ScopedHostRoot, onVisible: () => void): ObserverHandle | undefined {
  const ObserverCtor = root.ownerDocument.defaultView?.IntersectionObserver
  if (typeof ObserverCtor !== 'function') return undefined
  return new ObserverCtor(entries => {
    if (entries.some(entry => entry.isIntersecting)) onVisible()
  }, { rootMargin: '400px' })
}

function sizeObserverFor(root: ScopedHostRoot, onResize: () => void): ObserverHandle | undefined {
  const ObserverCtor = root.ownerDocument.defaultView?.ResizeObserver
  if (typeof ObserverCtor !== 'function') return undefined
  return new ObserverCtor(() => onResize())
}

interface PageBackground {
  readonly color: string
  readonly image: string
  readonly gridImage: string
  readonly gridPosition: string
  readonly gridSize: string
  readonly gridRepeat: string
  readonly gridOpacity: string
}

type SurfaceOutcome = 'ok' | 'unavailable' | 'failed'

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : String(error)
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function normalizeFavorites(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index])
}

function clearChildren(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild)
}

function element<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/**
 * A button with a leading icon and an optional text label. Icon-only buttons omit the label
 * and carry their own aria-label. The icon is aria-hidden, so the label is the accessible name.
 */
function iconButton(
  doc: Document,
  icon: HomepageIconName,
  size: number,
  className?: string,
  label?: string,
): HTMLButtonElement {
  const button = element(doc, 'button', className)
  button.type = 'button'
  button.append(createHomepageIcon(doc, icon, size))
  if (label !== undefined) button.append(doc.createTextNode(label))
  return button
}

export async function startHomepageSuiteRenderer(
  options: StartHomepageSuiteRendererOptions,
): Promise<HomepageSuiteRenderer> {
  const root = requireScopedHostRoot(options.root, 'HOMEPAGE_SUITE_ROOT_UNAVAILABLE')
  const doc = root.ownerDocument
  const view = options.view ?? doc.defaultView ?? undefined
  if (!view) throw new Error('HOMEPAGE_SUITE_DOM_UNAVAILABLE')

  const context = options.context
  const host: SuiteHostContext = context.host
  const api = options.api ?? createHomepageLibraryApi()
  const debounceMs = options.debounceMs ?? HOMEPAGE_SEARCH_DEBOUNCE_MS
  const cleanups: Dispose[] = []
  let stopped = false
  let settings = options.settings

  // Private panel state (width, image height, pin, last selection) layered over the canonical blob.
  let panel: HomepagePanelState = {}

  // Query and paging state, mirroring the core hook refs.
  let filter: HomepageFilter = 'all'
  let search = ''
  let debouncedSearch = ''
  let selectedTag = ''
  let sortField: HomepageLibrarySettings['defaultSort'] = settings.defaultSort
  let sortDirection: HomepageSortDirection = 'desc'
  let tags: HomepageTagCount[] = []
  let tagOptionsStale = true
  let activeChatId: string | null = null
  let favorites: string[] = []
  let pageState: CharacterPageState<HomepageCharacterSummary> = createCharacterPageState<HomepageCharacterSummary>()
  let shown: readonly HomepageCharacterSummary[] = []
  let hasMore = false
  let queryKey: string | null = null
  let settledKey: string | null = null
  let queryParams: HomepageSummaryParams = {}
  let firstLoading = false
  let moreLoading = false
  let firstError: string | null = null
  let actionError: string | null = null
  let firstController: AbortController | undefined
  let moreController: AbortController | undefined
  let debounceTimer: ReturnType<typeof setTimeout> | undefined

  // Preview state.
  let panelOpen = true
  let previewData: HomepagePreview | null = null
  let previewLoading = false
  let previewController: AbortController | undefined
  let previewFetchedFor: string | null | undefined
  let openingId: string | null = null
  let livePanelWidth: number | null = null
  let liveImageHeight: number | null = null
  let autoImage: HomepagePreviewImageSize | null = null
  let previewChromeWidth = 0
  let lastAvatarUrl: string | null = null
  let isMobile = false
  let pageBackground: PageBackground | null = null
  let mobileReturnFocus: HTMLElement | null = null
  let mobileFocusKey: string | null = null
  let fitFrame: unknown = undefined

  // DOM references.
  let libraryEl: HTMLElement | undefined
  let searchInput: HTMLInputElement | undefined
  let settingsButton: HTMLButtonElement | undefined
  let filterButtons = new Map<HomepageFilter, HTMLButtonElement>()
  let tagSelect: HTMLSelectElement | undefined
  let sortSelect: HTMLSelectElement | undefined
  let directionButton: HTMLButtonElement | undefined
  let statusEl: HTMLElement | undefined
  let bodyEl: HTMLElement | undefined
  let gridEl: HTMLElement | undefined
  let tailEl: HTMLElement | undefined
  let cardEls = new Map<string, HTMLButtonElement>()
  let asideEl: HTMLElement | undefined
  let previewFrameEl: HTMLElement | undefined
  let previewImageEl: HTMLImageElement | undefined
  let previewMetaEl: HTMLElement | undefined
  let previewBodyEl: HTMLElement | undefined
  let imageHeightInput: HTMLInputElement | undefined
  let imageHeightValue: HTMLElement | undefined
  let closeButtonEl: HTMLButtonElement | undefined
  let openButtonEl: HTMLButtonElement | undefined
  let resizeObserver: ObserverHandle | undefined
  let sentinelObserver: ObserverHandle | undefined
  let disposeStyle: Dispose | undefined
  let dragCleanup: Dispose | undefined

  const fail = (error: unknown): void => {
    if (stopped) return
    teardown()
    options.onFailure(error)
  }

  const listen = (
    target: EventTarget,
    type: string,
    handler: (event: Event) => void,
    listenerOptions?: AddEventListenerOptions,
  ): void => {
    const wrapped = (event: Event) => {
      try {
        handler(event)
      } catch (error) {
        fail(error)
      }
    }
    target.addEventListener(type, wrapped, listenerOptions)
  }

  /** Listeners on the window or host objects outlive the DOM, so they are removed on teardown. */
  const listenGlobal = (target: EventTarget, type: string, handler: (event: Event) => void): void => {
    const wrapped = (event: Event) => {
      try {
        handler(event)
      } catch (error) {
        fail(error)
      }
    }
    target.addEventListener(type, wrapped)
    cleanups.push(() => target.removeEventListener(type, wrapped))
  }

  const frame = (callback: () => void): unknown => {
    if (typeof view.requestAnimationFrame === 'function') return view.requestAnimationFrame(() => callback())
    return setTimeout(callback, 0)
  }

  const cancelFrame = (id: unknown): void => {
    if (id === undefined) return
    if (typeof view.cancelAnimationFrame === 'function') view.cancelAnimationFrame(id as number)
    else clearTimeout(id as ReturnType<typeof setTimeout>)
  }

  const teardown = (): void => {
    if (stopped) return
    stopped = true
    if (debounceTimer !== undefined) clearTimeout(debounceTimer)
    debounceTimer = undefined
    firstController?.abort()
    moreController?.abort()
    previewController?.abort()
    cancelFrame(fitFrame)
    fitFrame = undefined
    sentinelObserver?.disconnect()
    resizeObserver?.disconnect()
    for (const dispose of cleanups.splice(0).reverse()) {
      try { dispose() } catch { /* best effort */ }
    }
    try { disposeStyle?.() } catch { /* host may already have disposed it */ }
    disposeStyle = undefined
    libraryEl?.remove()
  }

  const effective = () => ({
    panelWidth: panel.panelWidth ?? settings.panelWidth,
    panelImageHeight: panel.panelImageHeight ?? settings.panelImageHeight,
    panelPinned: panel.panelPinned ?? settings.panelPinned,
    lastSelectedCharacterId: panel.lastSelectedCharacterId !== undefined
      ? panel.lastSelectedCharacterId
      : settings.lastSelectedCharacterId,
  })

  const selectedId = (): string | null => resolveHomepageSelectedId(effective().lastSelectedCharacterId, shown)

  const persistPanel = (patch: HomepagePanelState): void => {
    panel = { ...panel, ...patch }
    const store = context.settings
    if (!store || typeof store.set !== 'function') return
    void Promise.resolve()
      .then(() => store.set(HOMEPAGE_LIBRARY_PANEL_STATE_KEY, panel))
      .catch(error => console.error('[Lumiverse Suite] homepage_library panel state write failed.', error))
  }

  const invokeSurface = async (
    ref: SpindleHostSurfaceRef,
    params?: SpindleHostActionParams,
  ): Promise<SurfaceOutcome> => {
    const surfaces = host.host.surfaces
    if (!surfaces) return 'unavailable'
    try {
      await surfaces.invoke(ref, params)
      return 'ok'
    } catch (error) {
      console.error('[HomepageCharacterLibrary] Host surface invocation failed:', ref, error)
      return 'failed'
    }
  }

  const reportSurfaceOutcome = (outcome: SurfaceOutcome, message: string): void => {
    if (outcome === 'unavailable') actionError = 'This action is not available in this host.'
    else if (outcome === 'failed') actionError = message
    renderStatus()
  }

  const navigateToChat = async (chatId: string): Promise<void> => {
    const outcome = await invokeSurface({ kind: 'route', id: '/chat/:chatId' }, { chatId })
    if (outcome === 'unavailable') {
      view.location.assign(`/chat/${encodeURIComponent(chatId)}`)
      return
    }
    if (outcome === 'failed') actionError = 'Could not open the chat.'
  }

  const readPageBackground = (): PageBackground => {
    const defaults: PageBackground = {
      color: 'transparent',
      image: 'none',
      gridImage: 'none',
      gridPosition: '0 0',
      gridSize: 'auto',
      gridRepeat: 'repeat',
      gridOpacity: '0',
    }
    try {
      // Only the page body is read. Core's landing grid is not scraped from the document.
      const bodyStyle = view.getComputedStyle(doc.body)
      return {
        ...defaults,
        color: bodyStyle.backgroundColor || defaults.color,
        image: bodyStyle.backgroundImage || defaults.image,
      }
    } catch {
      return defaults
    }
  }

  const viewportSize = (): { width: number; height: number } => {
    try {
      const size = host.ui.geometry?.layoutViewportSize()
      if (size && Number.isFinite(size.width)) return size
    } catch { /* fall through to the window */ }
    return { width: view.innerWidth, height: view.innerHeight }
  }

  /** Pointer coordinates are rendered px; panel widths are layout px. Identity when the host has no geometry API. */
  const layoutPx = (renderedPx: number): number => {
    try {
      const geometry = host.ui.geometry
      if (typeof geometry?.toLayoutPx === 'function') return geometry.toLayoutPx(renderedPx)
    } catch { /* fall through to the rendered value */ }
    return renderedPx
  }

  /** Layout height of an element. `offsetHeight` is the layout-px fallback when the host has no geometry API. */
  const layoutHeightOf = (element: HTMLElement): number => {
    try {
      const height = host.ui.geometry?.layoutElementRect(element).height
      if (typeof height === 'number' && Number.isFinite(height)) return height
    } catch { /* fall through to the element's layout box */ }
    return element.offsetHeight
  }

  /* ----------------------------------------------------------------- data flow */

  const currentQueryKey = (): string => homepageQueryKey({
    search: debouncedSearch,
    tag: selectedTag,
    sortField: resolveHomepageSortField(settings.defaultFilter, sortField),
    sortDirection,
    filter,
    chatId: activeChatId,
    favoriteIds: favorites,
  })

  const commit = (next: CharacterPageState<HomepageCharacterSummary>): void => {
    pageState = next
    shown = next.characters as readonly HomepageCharacterSummary[]
    hasMore = !next.exhausted
    renderGrid()
    renderStatus()
    syncPreviewFetch()
  }

  const requestFirstPage = (): void => {
    if (stopped) return
    const key = currentQueryKey()
    if (key === settledKey) return
    const queryChanged = key !== queryKey
    queryKey = key
    const generation = queryChanged ? pageState.generation + 1 : pageState.generation

    moreController?.abort()
    moreController = undefined
    moreLoading = false

    if (filter === 'this-chat' && !activeChatId) {
      firstController?.abort()
      firstController = undefined
      firstLoading = false
      firstError = null
      settledKey = key
      commit(exhaustedCharacterPageState<HomepageCharacterSummary>(generation))
      return
    }

    queryParams = buildHomepageSummaryParams({
      search: debouncedSearch,
      tag: selectedTag,
      sortField: resolveHomepageSortField(settings.defaultFilter, sortField),
      sortDirection,
      filter,
      chatId: activeChatId,
      favoriteIds: favorites,
      limit: HOMEPAGE_CHARACTER_PAGE_SIZE,
    })
    if (queryChanged) pageState = createCharacterPageState<HomepageCharacterSummary>(generation)

    firstController?.abort()
    const controller = new AbortController()
    firstController = controller
    firstLoading = true
    firstError = null
    renderStatus()
    renderTail()

    api.listSummaries({ ...queryParams, offset: nextPageOffset(pageState) }, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return
        const next = applyCharacterPage(pageState, {
          generation,
          data: result.data,
          total: result.total,
          pageSize: HOMEPAGE_CHARACTER_PAGE_SIZE,
        })
        if (next === pageState) return
        settledKey = key
        commit(next)
      })
      .catch(error => {
        if (controller.signal.aborted || isHomepageAbortError(error)) return
        queryKey = null
        firstError = error instanceof Error ? error.message : 'Failed to load character library'
        renderStatus()
      })
      .finally(() => {
        if (controller.signal.aborted || stopped) return
        firstLoading = false
        firstController = undefined
        renderStatus()
        renderTail()
      })
  }

  const loadMore = (): void => {
    if (stopped) return
    const state = pageState
    if (!shouldLoadMore(state, { loading: firstLoading, loadingMore: moreLoading })) return
    const generation = state.generation
    moreLoading = true
    renderTail()
    const controller = new AbortController()
    moreController = controller

    api.listSummaries({ ...queryParams, offset: nextPageOffset(state) }, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return
        const next = applyCharacterPage(pageState, {
          generation,
          data: result.data,
          total: result.total,
          pageSize: HOMEPAGE_CHARACTER_PAGE_SIZE,
        })
        if (next === pageState) return
        commit(next)
      })
      .catch(error => {
        if (!isHomepageAbortError(error)) console.error('[HomepageCharacterLibrary] Failed to load more characters:', error)
      })
      .finally(() => {
        if (stopped || pageState.generation !== generation) return
        moreLoading = false
        moreController = undefined
        renderTail()
      })
  }

  const invalidate = (): void => {
    if (stopped) return
    settledKey = null
    queryKey = null
    requestFirstPage()
  }

  const retry = (): void => {
    queryKey = null
    firstError = null
    requestFirstPage()
  }

  const loadTags = (): void => {
    api.listTags()
      .then(next => {
        if (stopped) return
        tags = next
        tagOptionsStale = true
        renderControls()
      })
      .catch(error => console.error('[HomepageCharacterLibrary] Failed to load tags:', error))
  }

  /* -------------------------------------------------------------------- preview */

  const syncPreviewFetch = (): void => {
    if (stopped) return
    const id = panelOpen ? selectedId() : null
    if (id === previewFetchedFor) return
    previewFetchedFor = id
    previewController?.abort()
    previewController = undefined
    previewData = null
    previewLoading = false
    if (!id) {
      renderPreview()
      return
    }
    const controller = new AbortController()
    previewController = controller
    previewLoading = true
    renderPreview()
    api.getPreview(id, controller.signal)
      .then(next => {
        if (controller.signal.aborted || stopped) return
        previewData = next
      })
      .catch(error => {
        if (!controller.signal.aborted && !isHomepageAbortError(error)) {
          console.error('[HomepageCharacterLibrary] Failed to load preview:', error)
        }
      })
      .finally(() => {
        if (controller.signal.aborted || stopped) return
        previewLoading = false
        renderPreview()
      })
  }

  const selectCharacter = (id: string): void => {
    panelOpen = true
    persistPanel({ lastSelectedCharacterId: id })
    updateSelectionVisuals()
    syncPreviewFetch()
  }

  const handleCardSelect = (id: string): void => {
    if (isMobile) {
      const active = doc.activeElement as HTMLElement | null
      if (active && typeof active.focus === 'function') mobileReturnFocus = active
      pageBackground = readPageBackground()
    }
    selectCharacter(id)
  }

  const closePanel = (): void => {
    if (!panelOpen) return
    panelOpen = false
    syncPreviewFetch()
  }

  const openCharacterChat = async (character: HomepageCharacterSummary): Promise<void> => {
    if (stopped || openingId) return
    openingId = character.id
    actionError = null
    selectCharacter(character.id)
    refreshOpenButton()
    try {
      const target = previewData && previewData.character.id === character.id
        ? previewData
        : await api.getPreview(character.id)
      if (stopped) return
      if (target.open_chat_id) {
        await navigateToChat(target.open_chat_id)
        return
      }
      const chat = await api.createChat(character.id, '')
      if (stopped) return
      await navigateToChat(chat.id)
    } catch (error) {
      if (stopped) return
      console.error('[HomepageCharacterLibrary] Failed to open chat:', error)
      actionError = messageOf(error)
      renderStatus()
    } finally {
      openingId = null
      if (!stopped) refreshOpenButton()
    }
  }

  const editCharacter = async (id: string): Promise<void> => {
    actionError = null
    const outcome = await invokeSurface({ kind: 'modal', id: 'character_editor' }, { id })
    reportSurfaceOutcome(outcome, 'Could not open the character editor.')
  }

  const openLorebook = async (bookId: string): Promise<void> => {
    actionError = null
    const outcome = await invokeSurface({ kind: 'modal', id: 'world_book_editor' }, { id: bookId })
    reportSurfaceOutcome(outcome, 'Could not open the lorebook editor.')
  }

  const openSettings = async (): Promise<void> => {
    actionError = null
    const outcome = await invokeSurface(
      { kind: 'settings_tab', id: 'productivity' },
      { anchorId: SETTINGS_ANCHOR_ID },
    )
    reportSurfaceOutcome(outcome, 'Could not open the library settings.')
  }

  const refreshOpenButton = (): void => {
    const button = openButtonEl
    if (!button) return
    button.disabled = previewLoading || openingId === button.dataset.characterId
  }

  /** Keep the grid's selected card in step without rebuilding the grid. */
  const updateSelectionVisuals = (): void => {
    const id = selectedId()
    for (const [characterId, card] of cardEls) {
      const selected = characterId === id
      card.dataset.selected = String(selected)
      card.setAttribute('aria-pressed', String(selected))
    }
  }

  /* ----------------------------------------------------------- layout and fit */

  const applyGridVars = (): void => {
    if (!libraryEl) return
    const metrics = getHomepageGridMetrics(settings)
    const style = libraryEl.style
    style.setProperty('--character-card-width', `${metrics.cardMinWidth}px`)
    style.setProperty('--character-image-height', `${metrics.imageHeight}px`)
    style.setProperty('--character-tags-max-height', `${getHomepageTagRowsMaxHeight(settings.tagRows)}px`)
    style.setProperty(
      '--character-footer-max-height',
      `${getHomepageCompactFooterMaxHeight(settings.tagRows, settings.visibleMetadata.includes('description'))}px`,
    )
    style.setProperty('--character-grid-gap', `${metrics.gap}px`)
    if (gridEl) gridEl.dataset.viewMode = settings.viewMode
  }

  const requestedImageHeight = (): number => liveImageHeight ?? effective().panelImageHeight

  const applyLayoutVars = (): void => {
    const eff = effective()
    const panelWidth = livePanelWidth ?? eff.panelWidth
    const imageHeight = autoImage?.height ?? requestedImageHeight()
    const imageWidth = autoImage
      ? scaleHomepagePreviewImageWidth(imageHeight, autoImage.aspectRatio, autoImage.width)
      : null
    const previewAutoWidth = fitHomepagePreviewPaneWidth({
      imageWidth: autoImage?.stableWidth ?? null,
      metadataMinWidth: HOMEPAGE_PREVIEW_METADATA_MIN_CONTENT_WIDTH,
      chromeWidth: previewChromeWidth,
      manualMaxWidth: panelWidth,
    })
    const layoutWidth = eff.panelPinned ? previewAutoWidth : panelWidth
    bodyEl?.style.setProperty('--hl-panel-width', `${panelWidth}px`)
    bodyEl?.style.setProperty('--hl-layout-width', `${layoutWidth}px`)
    asideEl?.style.setProperty('--hl-preview-auto-width', `${previewAutoWidth}px`)
    previewFrameEl?.style.setProperty('--hl-preview-image-width', imageWidth ? `${imageWidth}px` : '100%')
    if (imageHeightInput) imageHeightInput.value = String(requestedImageHeight())
    if (imageHeightValue) imageHeightValue.textContent = `${requestedImageHeight()}px`
  }

  const fitPreviewImage = (): void => {
    const body = previewBodyEl
    const frameNode = previewFrameEl
    const image = previewImageEl
    const metadata = previewMetaEl
    const aside = asideEl
    if (!body || !frameNode || !image || !metadata || !aside || !image.complete) return

    const constrained = isMobile || effective().panelPinned
    const asideStyle = view.getComputedStyle(aside)
    const chromeWidth = [
      asideStyle.paddingLeft,
      asideStyle.paddingRight,
      asideStyle.borderLeftWidth,
      asideStyle.borderRightWidth,
    ].reduce((total, value) => total + (Number.parseFloat(value) || 0), 0)
    const viewportWidth = viewportSize().width
    const gutter = isMobile ? HOMEPAGE_PREVIEW_MOBILE_GUTTER : HOMEPAGE_PREVIEW_DESKTOP_GUTTER
    const stableFrameWidth = getHomepagePreviewStableFrameWidth({
      panelMaxWidth: livePanelWidth ?? effective().panelWidth,
      layoutViewportWidth: viewportWidth,
      gutter,
      chromeWidth,
    })
    const rowGap = Number.parseFloat(view.getComputedStyle(body).rowGap) || 0
    const maximumPreviewHeight = Number.parseFloat(asideStyle.maxHeight)
    const availableHeight = constrained
      ? getHomepagePreviewAvailableImageHeightWithGrowth(
          layoutHeightOf(body),
          layoutHeightOf(metadata),
          rowGap,
          layoutHeightOf(aside),
          maximumPreviewHeight,
        )
      : undefined
    const nextSize = fitHomepagePreviewImageSize({
      frameWidth: constrained ? stableFrameWidth : (body.clientWidth || frameNode.clientWidth),
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      availableHeight,
      preferredMaxHeight: requestedImageHeight(),
      absoluteMaxHeight: HOMEPAGE_PANEL_IMAGE_HEIGHT_MAX,
    })
    if (nextSize === null) return
    previewChromeWidth = chromeWidth
    const current = autoImage
    if (
      current
      && current.width === nextSize.width
      && current.height === nextSize.height
      && current.aspectRatio === nextSize.aspectRatio
      && current.stableWidth === nextSize.stableWidth
    ) {
      return
    }
    autoImage = nextSize
    applyLayoutVars()
  }

  const scheduleFit = (): void => {
    if (stopped || fitFrame !== undefined) return
    fitFrame = frame(() => {
      fitFrame = undefined
      if (!stopped) fitPreviewImage()
    })
  }

  /* -------------------------------------------------------------------- render */

  const renderControls = (): void => {
    if (stopped) return
    for (const item of HOMEPAGE_FILTER_ORDER) {
      filterButtons.get(item)?.setAttribute('aria-pressed', String(filter === item))
    }
    if (tagSelect && tagOptionsStale) {
      clearChildren(tagSelect)
      tagSelect.append(element(doc, 'option', undefined, 'All tags'))
      tagSelect.options[0].value = ''
      for (const { tag, count } of tags) {
        const option = element(doc, 'option', undefined, `${tag} (${count})`)
        option.value = tag
        tagSelect.append(option)
      }
      tagOptionsStale = false
    }
    if (tagSelect && tagSelect.value !== selectedTag) tagSelect.value = selectedTag
    if (sortSelect && sortSelect.value !== sortField) sortSelect.value = sortField
    if (directionButton) {
      directionButton.textContent = sortDirection === 'asc' ? 'Ascending' : 'Descending'
      directionButton.disabled = sortField === 'shuffle'
    }
  }

  const renderStatus = (): void => {
    if (stopped || !statusEl) return
    clearChildren(statusEl)
    if (firstError) {
      const row = element(doc, 'div', 'hl-state')
      row.dataset.state = 'error'
      row.setAttribute('role', 'alert')
      row.append(element(doc, 'span', undefined, firstError))
      const retryButton = element(doc, 'button', 'hl-btn', 'Retry')
      retryButton.type = 'button'
      listen(retryButton, 'click', retry)
      row.append(retryButton)
      statusEl.append(row)
    }
    if (actionError) {
      const row = element(doc, 'div', 'hl-state', actionError)
      row.dataset.state = 'error'
      row.setAttribute('role', 'alert')
      statusEl.append(row)
    }
    if (firstLoading && shown.length === 0) {
      const row = element(doc, 'div', 'hl-state', 'Loading characters...')
      row.dataset.state = 'loading'
      row.setAttribute('role', 'status')
      statusEl.append(row)
    }
    if (!firstLoading && !firstError && filter === 'this-chat' && !activeChatId) {
      const row = element(doc, 'div', 'hl-state', 'No active chat is selected.')
      row.dataset.state = 'empty'
      statusEl.append(row)
    }
  }

  const renderTail = (): void => {
    if (stopped || !tailEl) return
    clearChildren(tailEl)
    if (moreLoading) {
      const row = element(doc, 'div', 'hl-loading-more', 'Loading more characters...')
      row.setAttribute('role', 'status')
      tailEl.append(row)
    }
    if (!firstLoading && !firstError && shown.length === 0) {
      if (filter === 'this-chat' && activeChatId) {
        const row = element(doc, 'div', 'hl-state', 'The active chat has no available characters.')
        row.dataset.state = 'empty'
        tailEl.append(row)
      } else if (!(filter === 'this-chat' && !activeChatId)) {
        const row = element(doc, 'div', 'hl-state', 'No characters match the current library filters.')
        row.dataset.state = 'empty'
        tailEl.append(row)
      }
    }
    if (hasMore && shown.length > 0) {
      sentinelObserver?.disconnect()
      sentinelObserver = undefined
      const observer = sentinelObserverFor(root, () => loadMore())
      if (observer) {
        const sentinel = element(doc, 'div', 'hl-sentinel')
        sentinel.setAttribute('aria-hidden', 'true')
        tailEl.append(sentinel)
        observer.observe(sentinel)
        sentinelObserver = observer
      } else {
        const more = element(doc, 'button', 'hl-btn', 'Load more characters')
        more.type = 'button'
        more.disabled = firstLoading || moreLoading
        listen(more, 'click', loadMore)
        tailEl.append(more)
      }
    }
  }

  const renderGrid = (): void => {
    if (stopped || !gridEl || !tailEl) return
    applyGridVars()
    clearChildren(gridEl)
    cardEls = new Map()
    const id = selectedId()
    for (const character of shown) {
      const card = buildCard(character, id)
      cardEls.set(character.id, card)
      gridEl.append(card)
    }
    gridEl.append(tailEl)
    renderTail()
  }

  const buildCard = (character: HomepageCharacterSummary, selectedCharacterId: string | null): HTMLButtonElement => {
    const visible = settings.visibleMetadata
    const showCreator = visible.includes('creator')
    const showDescription = visible.includes('description')
    const showTags = visible.includes('tags')
    const metadata = getHomepageCardMetadata(character)
    const tagInfo = getHomepageVisibleTags(metadata.tags, settings.maxVisibleTags, settings.tagRows)
    const selected = character.id === selectedCharacterId

    const card = element(doc, 'button', 'hl-card')
    card.type = 'button'
    card.dataset.selected = String(selected)
    card.dataset.footerMode = settings.footerMode
    card.dataset.nameBackground = String(settings.showNameBackground)
    card.setAttribute('aria-label', `Preview ${character.name}`)
    card.setAttribute('aria-pressed', String(selected))

    const imageFrame = element(doc, 'span', 'hl-image-frame')
    const image = element(doc, 'img')
    image.src = getHomepageAvatarUrl(character.id, character.image_id)
    image.alt = character.name
    image.loading = 'lazy'
    imageFrame.append(image)

    const footer = element(doc, 'span', 'hl-card-footer')
    footer.append(element(doc, 'span', 'hl-card-name', character.name))
    if (showCreator && metadata.creator) footer.append(element(doc, 'span', 'hl-card-meta', metadata.creator))
    if (showDescription && character.preview_description) {
      footer.append(element(doc, 'span', 'hl-card-description', character.preview_description))
    }
    if (settings.tagRows > 0 && showTags && tagInfo.visibleTags.length > 0) {
      const tagRow = element(doc, 'span', 'hl-tags')
      for (const tag of tagInfo.visibleTags) {
        const chip = element(doc, 'span', 'hl-tag', tag)
        chip.title = tag
        chip.style.setProperty('--tag-rgb', getHomepageTagColorRgb(tag))
        tagRow.append(chip)
      }
      if (tagInfo.hiddenTagCount > 0) tagRow.append(element(doc, 'span', 'hl-tag-overflow', `+${tagInfo.hiddenTagCount}`))
      footer.append(tagRow)
    }

    card.append(imageFrame, footer)
    listen(card, 'click', () => handleCardSelect(character.id))
    listen(card, 'dblclick', () => { void openCharacterChat(character) })
    return card
  }

  const renderControlsAndStatus = (): void => {
    renderControls()
    renderStatus()
  }

  const buildBackdrop = (background: PageBackground): HTMLElement => {
    const backdrop = element(doc, 'div', 'hl-backdrop')
    backdrop.setAttribute('aria-hidden', 'true')
    const layer = element(doc, 'span', 'hl-backdrop-layer')
    layer.style.left = '0'
    layer.style.top = '0'
    layer.style.width = '100%'
    layer.style.height = '100%'
    layer.style.backgroundColor = background.color
    layer.style.backgroundImage = background.image
    backdrop.append(layer)
    return backdrop
  }

  const onPreviewKeyDown = (event: KeyboardEvent): void => {
    if (isMobile && event.key === 'Escape') {
      event.preventDefault()
      closePanel()
      return
    }
    if (event.key !== 'Tab' || !isMobile || !asideEl) return
    const focusable = Array.from(asideEl.querySelectorAll<HTMLElement>(PREVIEW_FOCUSABLE))
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = doc.activeElement
    if (event.shiftKey && active === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const beginResize = (event: Event): void => {
    const { clientX } = event as Event & { clientX: number }
    event.preventDefault()
    dragCleanup?.()
    const startX = layoutPx(clientX)
    const startWidth = effective().panelWidth
    let latest = startWidth
    let pending: unknown = undefined
    const onMove = (move: Event) => {
      const { clientX: moveX } = move as Event & { clientX: number }
      latest = clampHomepagePanelWidth(startWidth + startX - layoutPx(moveX))
      if (pending !== undefined) return
      pending = frame(() => {
        pending = undefined
        livePanelWidth = latest
        applyLayoutVars()
      })
    }
    const onUp = () => {
      dragCleanup?.()
      cancelFrame(pending)
      livePanelWidth = null
      persistPanel({ panelWidth: latest })
      applyLayoutVars()
      scheduleFit()
    }
    view.addEventListener('pointermove', onMove)
    view.addEventListener('pointerup', onUp)
    dragCleanup = () => {
      view.removeEventListener('pointermove', onMove)
      view.removeEventListener('pointerup', onUp)
      dragCleanup = undefined
    }
    cleanups.push(() => dragCleanup?.())
  }

  const commitImageHeight = (value: number): void => {
    const next = clampHomepagePanelImageHeight(value)
    if (liveImageHeight === null && next === effective().panelImageHeight) return
    liveImageHeight = null
    persistPanel({ panelImageHeight: next })
    applyLayoutVars()
    scheduleFit()
  }

  const buildPreview = (character: HomepageCharacterSummary): HTMLElement => {
    const eff = effective()
    const aside = element(doc, 'aside', 'hl-preview')
    aside.dataset.pinned = String(eff.panelPinned)
    if (isMobile) {
      aside.setAttribute('role', 'dialog')
      aside.setAttribute('aria-modal', 'true')
      aside.setAttribute('aria-labelledby', PREVIEW_TITLE_ID)
      const background = pageBackground ?? readPageBackground()
      pageBackground = background
      aside.append(buildBackdrop(background))
      aside.style.setProperty('--hl-grid-image', background.gridImage)
      aside.style.setProperty('--hl-grid-position', background.gridPosition)
      aside.style.setProperty('--hl-grid-size', background.gridSize)
      aside.style.setProperty('--hl-grid-repeat', background.gridRepeat)
      aside.style.setProperty('--hl-grid-opacity', background.gridOpacity)
    }
    listen(aside, 'keydown', event => onPreviewKeyDown(event as KeyboardEvent))

    const handle = element(doc, 'div', 'hl-resize-handle')
    handle.setAttribute('aria-hidden', 'true')
    listen(handle, 'pointerdown', beginResize)
    aside.append(handle)

    const controls = element(doc, 'div', 'hl-preview-controls')
    // Pinned shows the pin glyph and unpinned the crossed-out one, matching core's preview controls.
    const pinButton = iconButton(doc, eff.panelPinned ? 'pin' : 'pin-off', 15)
    pinButton.setAttribute('aria-label', eff.panelPinned ? 'Unpin preview' : 'Pin preview')
    pinButton.title = eff.panelPinned ? 'Unpin preview' : 'Pin preview'
    listen(pinButton, 'click', () => {
      persistPanel({ panelPinned: !effective().panelPinned })
      renderPreview()
      scheduleFit()
    })
    const closeButton = iconButton(doc, 'x', 16)
    closeButton.setAttribute('aria-label', 'Close preview')
    closeButton.title = 'Close preview'
    listen(closeButton, 'click', closePanel)
    closeButtonEl = closeButton
    controls.append(pinButton, closeButton)
    aside.append(controls)

    const body = element(doc, 'div', 'hl-preview-body')
    previewBodyEl = body
    const frameNode = element(doc, 'div', 'hl-preview-image-frame')
    previewFrameEl = frameNode
    const image = element(doc, 'img')
    image.src = getHomepageAvatarUrl(character.id, character.image_id)
    image.alt = character.name
    listen(image, 'load', scheduleFit)
    previewImageEl = image
    frameNode.append(image)

    const metadata = element(doc, 'div', 'hl-preview-metadata')
    previewMetaEl = metadata
    metadata.append(buildImageHeightControl())

    const header = element(doc, 'div', 'hl-preview-header')
    const titles = element(doc, 'div')
    const title = element(doc, 'h3', undefined, character.name)
    title.id = PREVIEW_TITLE_ID
    titles.append(title)
    if (settings.visibleMetadata.includes('creator') && character.creator) {
      titles.append(element(doc, 'p', undefined, character.creator))
    }
    const edit = iconButton(doc, 'pen-line', 14, 'hl-btn hl-btn-ghost hl-edit-btn', 'Edit')
    edit.title = 'Edit character'
    listen(edit, 'click', () => { void editCharacter(character.id) })
    header.append(titles, edit)
    metadata.append(header)

    const showDescription = settings.visibleMetadata.includes('description')
    const showTags = settings.visibleMetadata.includes('tags')
    const showLorebooks = settings.visibleMetadata.includes('lorebooks')
    const showLastChat = settings.visibleMetadata.includes('lastChat')
    const matched = previewData && previewData.character.id === character.id ? previewData : null
    const description = matched?.character.preview_description || character.preview_description || ''
    if (showDescription && description) {
      metadata.append(element(doc, 'p', 'hl-preview-description', description))
    }

    const tagSummary = getHomepageVisibleTags(character.tags, HOMEPAGE_PROFILE_TAG_LIMIT, 1)
    const showPreviewTags = showTags && (
      character.has_alternate_greetings || tagSummary.visibleTags.length > 0 || tagSummary.hiddenTagCount > 0
    )
    if (showPreviewTags) {
      const row = element(doc, 'div', 'hl-preview-tags')
      if (character.has_alternate_greetings) row.append(element(doc, 'span', undefined, 'Alt greetings'))
      if (showTags) {
        for (const tag of tagSummary.visibleTags) {
          const chip = element(doc, 'span', 'hl-preview-tag', tag)
          chip.style.setProperty('--tag-rgb', getHomepageTagColorRgb(tag))
          row.append(chip)
        }
        if (tagSummary.hiddenTagCount > 0) row.append(element(doc, 'span', undefined, `+${tagSummary.hiddenTagCount}`))
      }
      metadata.append(row)
    }

    if (previewLoading && (showLorebooks || showLastChat)) {
      metadata.append(element(doc, 'div', 'hl-state', 'Loading preview...'))
    }
    if (!previewLoading && matched) {
      if (showLorebooks) {
        const section = element(doc, 'div', 'hl-preview-section')
        section.append(element(doc, 'h4', undefined, 'Lorebooks'))
        if (matched.lorebooks.length > 0) {
          const list = element(doc, 'div', 'hl-lorebooks')
          for (const book of matched.lorebooks) {
            const bookButton = element(doc, 'button', undefined, book.name)
            bookButton.type = 'button'
            listen(bookButton, 'click', () => { void openLorebook(book.id) })
            list.append(bookButton)
          }
          section.append(list)
        } else {
          section.append(element(doc, 'p', undefined, 'No attached lorebooks'))
        }
        metadata.append(section)
      }
      if (showLastChat) {
        const section = element(doc, 'div', 'hl-preview-section')
        section.append(element(doc, 'h4', undefined, 'Last chat'))
        if (matched.last_chat) {
          const lastChat = element(doc, 'div', 'hl-last-chat')
          lastChat.append(element(doc, 'strong', undefined, matched.last_chat.name || character.name))
          lastChat.append(element(doc, 'p', undefined, matched.last_chat.last_message_preview || 'No messages yet'))
          section.append(lastChat)
        } else {
          section.append(element(doc, 'p', undefined, 'No existing chat'))
        }
        metadata.append(section)
      }
    }

    body.append(frameNode, metadata)
    aside.append(body)

    const open = iconButton(doc, 'message-square', 15, 'hl-btn-primary hl-open-chat', matched?.open_chat_id ? 'Open in chat' : 'Start chat')
    openButtonEl = open
    open.dataset.characterId = character.id
    open.disabled = previewLoading || openingId === character.id
    listen(open, 'click', () => { void openCharacterChat(character) })
    aside.append(open)
    return aside
  }

  const buildImageHeightControl = (): HTMLElement => {
    const label = element(doc, 'label', 'hl-image-height')
    label.append(element(doc, 'span', undefined, 'Image H'))
    const input = element(doc, 'input')
    input.type = 'range'
    input.min = String(HOMEPAGE_PANEL_IMAGE_HEIGHT_MIN)
    input.max = String(HOMEPAGE_PANEL_IMAGE_HEIGHT_MAX)
    input.value = String(requestedImageHeight())
    imageHeightInput = input
    listen(input, 'input', () => {
      liveImageHeight = clampHomepagePanelImageHeight(Number(input.value))
      applyLayoutVars()
      scheduleFit()
    })
    for (const type of ['pointerup', 'keyup', 'blur', 'change']) {
      listen(input, type, () => commitImageHeight(Number(input.value)))
    }
    const value = element(doc, 'span', undefined, `${requestedImageHeight()}px`)
    imageHeightValue = value
    label.append(input, value)
    return label
  }

  const renderPreview = (): void => {
    if (stopped || !bodyEl) return
    const id = panelOpen ? selectedId() : null
    const character = id ? shown.find(item => item.id === id) : undefined
    bodyEl.dataset.panelOpen = String(Boolean(character))
    resizeObserver?.disconnect()
    resizeObserver = undefined

    if (!character) {
      asideEl?.remove()
      asideEl = undefined
      previewFrameEl = undefined
      previewImageEl = undefined
      previewMetaEl = undefined
      previewBodyEl = undefined
      imageHeightInput = undefined
      imageHeightValue = undefined
      openButtonEl = undefined
      closeButtonEl = undefined
      syncMobileFocus(null)
      return
    }

    const url = getHomepageAvatarUrl(character.id, character.image_id)
    if (url !== lastAvatarUrl) {
      autoImage = null
      lastAvatarUrl = url
    }
    const previous = asideEl
    const next = buildPreview(character)
    if (previous) previous.replaceWith(next)
    else bodyEl.append(next)
    asideEl = next

    if (previewBodyEl && previewMetaEl) {
      const observer = sizeObserverFor(root, () => scheduleFit())
      if (observer) {
        observer.observe(previewBodyEl)
        observer.observe(previewMetaEl)
        resizeObserver = observer
      }
    }
    applyLayoutVars()
    if (previewImageEl?.complete) scheduleFit()
    syncMobileFocus(character.id)
  }

  /** Move focus into the mobile dialog when it opens or changes character, and back out when it closes. */
  const syncMobileFocus = (characterId: string | null): void => {
    const key = isMobile && panelOpen && characterId ? characterId : null
    if (key && key !== mobileFocusKey) {
      mobileFocusKey = key
      const target = closeButtonEl
      frame(() => { if (!stopped) target?.focus() })
      return
    }
    if (!key && mobileFocusKey) {
      mobileFocusKey = null
      const returnTo = mobileReturnFocus
      mobileReturnFocus = null
      returnTo?.focus?.()
    }
  }

  const buildShell = (): void => {
    const library = element(doc, 'div', 'hl-library')
    library.dataset.component = 'HomepageCharacterLibrary'
    library.dataset.renderer = 'suite'
    library.setAttribute('role', 'region')
    library.setAttribute('aria-label', 'Character library')
    libraryEl = library

    const header = element(doc, 'div', 'hl-header')
    const titles = element(doc, 'div')
    titles.append(
      element(doc, 'h2', undefined, 'Character Library'),
      element(doc, 'p', undefined, 'Browse, preview, and open characters without entering management.'),
    )
    const searchField = element(doc, 'label', 'hl-search-field')
    const input = element(doc, 'input', 'hl-search')
    input.type = 'search'
    input.placeholder = 'Search names, tags, creators...'
    input.setAttribute('aria-label', 'Search characters')
    input.value = search
    searchInput = input
    searchField.append(createHomepageIcon(doc, 'search', 14), input)
    listen(input, 'input', () => {
      search = input.value
      if (debounceTimer !== undefined) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        debounceTimer = undefined
        debouncedSearch = search
        requestFirstPage()
      }, debounceMs)
    })

    const settingsBtn = iconButton(doc, 'settings', 15, 'hl-btn hl-settings-btn', 'Settings')
    settingsBtn.title = 'Homepage character library settings'
    settingsButton = settingsBtn
    listen(settingsBtn, 'click', () => { void openSettings() })
    header.append(titles, searchField, settingsBtn)

    const controls = element(doc, 'div', 'hl-controls')
    const filters = element(doc, 'div', 'hl-filters')
    filters.setAttribute('role', 'group')
    filters.setAttribute('aria-label', 'Character filter')
    filterButtons = new Map()
    for (const item of HOMEPAGE_FILTER_ORDER) {
      const button = element(doc, 'button', 'hl-filter', HOMEPAGE_FILTER_LABELS[item])
      button.type = 'button'
      button.setAttribute('aria-pressed', String(filter === item))
      listen(button, 'click', () => {
        if (filter === item) return
        filter = item
        renderControls()
        requestFirstPage()
      })
      filterButtons.set(item, button)
      filters.append(button)
    }

    const tagField = element(doc, 'select', 'hl-select')
    tagField.setAttribute('aria-label', 'Filter by tag')
    tagSelect = tagField
    listen(tagField, 'change', () => {
      selectedTag = tagField.value
      requestFirstPage()
    })

    const sortSelectEl = element(doc, 'select', 'hl-select')
    sortSelectEl.setAttribute('aria-label', 'Sort characters by')
    for (const option of HOMEPAGE_SORT_OPTIONS) {
      const node = element(doc, 'option', undefined, option.label)
      node.value = option.value
      sortSelectEl.append(node)
    }
    sortSelect = sortSelectEl
    listen(sortSelectEl, 'change', () => {
      sortField = sortSelectEl.value as typeof sortField
      if (sortField === 'most_chats') sortDirection = 'desc'
      renderControls()
      requestFirstPage()
    })

    const direction = element(doc, 'button', 'hl-btn')
    direction.type = 'button'
    directionButton = direction
    listen(direction, 'click', () => {
      sortDirection = sortDirection === 'asc' ? 'desc' : 'asc'
      renderControls()
      requestFirstPage()
    })
    controls.append(filters, tagField, sortSelectEl, direction)

    const status = element(doc, 'div', 'hl-status')
    statusEl = status

    const body = element(doc, 'div', 'hl-body')
    bodyEl = body
    const grid = element(doc, 'div', 'hl-grid')
    grid.dataset.viewMode = settings.viewMode
    gridEl = grid
    const tail = element(doc, 'div', 'hl-tail')
    tailEl = tail
    grid.append(tail)
    body.append(grid)

    library.append(header, controls, status, body)
    root.append(library)
    applyGridVars()
    body.dataset.panelOpen = 'false'
  }

  const subscribeHost = (): void => {
    const subscribeState = <T,>(selector: string, listener: (value: T) => void): void => {
      try {
        const stop = host.state?.subscribe<T>(selector, listener)
        if (typeof stop === 'function') cleanups.push(stop as Dispose)
      } catch {
        // Older hosts without selectors simply do not push changes.
      }
    }
    const readState = <T,>(selector: string): T | undefined => {
      try {
        return host.state?.get<T>(selector)
      } catch {
        return undefined
      }
    }

    activeChatId = readActiveChatId(readState)
    favorites = normalizeFavorites(readState<unknown>('characters.favorites'))

    subscribeState<unknown>('chat.active', value => {
      const next = chatIdOf(value)
      if (next === activeChatId) return
      activeChatId = next
      requestFirstPage()
    })
    subscribeState<unknown>('characters.favorites', value => {
      const next = normalizeFavorites(value)
      if (sameList(next, favorites)) return
      favorites = next
      requestFirstPage()
    })

    for (const name of [...LIBRARY_EVENTS, ...RECENCY_EVENTS]) {
      try {
        const stop = host.events.on(name, () => {
          if ((RECENCY_EVENTS as readonly string[]).includes(name)
            && !['recent', 'most_chats'].includes(resolveHomepageSortField(settings.defaultFilter, sortField))) {
            return
          }
          invalidate()
        })
        if (typeof stop === 'function') cleanups.push(stop as Dispose)
      } catch {
        // Events are best effort; the grid still refreshes on the next query.
      }
    }

    const mediaQuery = typeof view.matchMedia === 'function' ? view.matchMedia(HOMEPAGE_MOBILE_MEDIA_QUERY) : null
    isMobile = mediaQuery?.matches ?? false
    if (mediaQuery) {
      const onChange = () => {
        const next = mediaQuery.matches
        if (next === isMobile) return
        isMobile = next
        renderPreview()
      }
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', onChange)
        cleanups.push(() => mediaQuery.removeEventListener('change', onChange))
      }
    }

    listenGlobal(view, 'resize', scheduleFit)
  }

  const readActiveChatId = (readState: <T>(selector: string) => T | undefined): string | null => {
    const fromState = readState<{ chatId?: unknown }>('chat.active')
    if (fromState !== undefined) return chatIdOf(fromState)
    try {
      return stringOrNull(host.getActiveChat().chatId)
    } catch {
      return null
    }
  }

  const chatIdOf = (value: unknown): string | null => {
    if (!value || typeof value !== 'object') return null
    return stringOrNull((value as { chatId?: unknown }).chatId)
  }

  const loadPanelState = async (): Promise<void> => {
    const store = context.settings
    if (!store || typeof store.get !== 'function') return
    try {
      panel = normalizeHomepagePanelState(await store.get<unknown>(HOMEPAGE_LIBRARY_PANEL_STATE_KEY))
    } catch {
      panel = {}
    }
  }

  // Styles are owned by the renderer so switching back to core removes them.
  const addStyle = context.styles?.add
  if (typeof addStyle === 'function') {
    const dispose = addStyle.call(context.styles, HOMEPAGE_SUITE_CSS, { scope: 'global' })
    disposeStyle = typeof dispose === 'function' ? dispose : undefined
  }

  try {
    buildShell()
    await loadPanelState()
    if (stopped) throw new Error('HOMEPAGE_SUITE_STOPPED_DURING_START')
    subscribeHost()
    renderControlsAndStatus()
    renderGrid()
    syncPreviewFetch()
    loadTags()
    requestFirstPage()
  } catch (error) {
    teardown()
    throw error
  }

  return {
    renderer: 'suite',
    update(next) {
      if (stopped) return
      settings = next
      applyGridVars()
      renderGrid()
      renderControls()
      syncPreviewFetch()
      renderPreview()
    },
    loadMore,
    stop() {
      teardown()
    },
  }
}
