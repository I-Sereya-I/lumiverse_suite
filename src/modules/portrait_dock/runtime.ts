import type { PortraitDockMode, PortraitDockSettings, PortraitViewModel } from './types'
import {
  fitPortraitSize,
  portraitBounds,
  resolvePortraitRatio,
  type PortraitFitMode,
  type PortraitNaturalSize,
} from './geometry'
import { createPortraitIcon, type PortraitIconName } from './icons'

export interface PortraitDockRuntimeOptions {
  readonly root: HTMLElement
  readonly settings: PortraitDockSettings
  readonly onSettingsChange: (settings: PortraitDockSettings) => void
  /** Layout-px viewport. Bounds the fits requested from the controls and the size menu. */
  readonly availableSize?: () => { readonly width: number; readonly height: number } | undefined
  /**
   * Called once a loaded image's natural size is recorded (or its load fails) so the renderer can
   * re-fit. The runtime never persists a fit on load; that fit is transient, as in core.
   */
  readonly onNaturalSize?: () => void
  readonly document?: Document
}

export interface PortraitDockRuntime {
  update(viewModel: PortraitViewModel | null): void
  updateSettings(settings: PortraitDockSettings): void
  destroy(): void
}

const MODES: readonly PortraitDockMode[] = ['floating', 'side-left', 'side-right']
const RESIZE_HANDLES = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const
const MODULE_ID = 'portrait_dock'

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback
}

function nonNegative(value: number, fallback: number): number {
  return Math.max(0, finite(value, fallback))
}

function pixels(value: number, fallback: number): string {
  return `${nonNegative(value, fallback)}px`
}

function cloneSettings(settings: PortraitDockSettings): PortraitDockSettings {
  return { ...settings, rect: { ...settings.rect } }
}

function cloneViewModel(viewModel: PortraitViewModel | null): PortraitViewModel | null {
  return viewModel ? { ...viewModel } : null
}

interface LoadedImageDimensions {
  readonly key: string
  readonly naturalWidth: number
  readonly naturalHeight: number
}

function modeLabel(mode: PortraitDockMode): string {
  if (mode === 'side-left') return 'Dock left'
  if (mode === 'side-right') return 'Dock right'
  return 'Float / undock'
}

function actionElement(target: EventTarget | null, root: HTMLElement): HTMLElement | undefined {
  let node = target as Node | null
  while (node && node !== root) {
    if (node.nodeType === 1) {
      const element = node as HTMLElement
      if (element.hasAttribute('data-portrait-action')) return element
    }
    node = node.parentNode
  }
  return undefined
}

function setDatasetValue(element: HTMLElement, key: string, value: string | undefined): void {
  if (value === undefined) delete element.dataset[key]
  else element.dataset[key] = value
}

export function createPortraitDockRuntime(options: PortraitDockRuntimeOptions): PortraitDockRuntime {
  const root = options.root
  const document = options.document ?? root.ownerDocument
  let settings = cloneSettings(options.settings)
  let viewModel: PortraitViewModel | null = null
  let imageFailed = false
  let renderedImageKey: string | null = null
  const naturalImageCache = new Map<string, LoadedImageDimensions>()
  let loadedImage: LoadedImageDimensions | null = null
  let destroyed = false
  let fitMode: PortraitFitMode = settings.openAtOriginalSize ? 'natural' : 'available'

  root.replaceChildren()
  root.dataset.lumiverseModule = MODULE_ID
  root.setAttribute('role', 'region')
  root.setAttribute('aria-label', 'Portrait dock')

  const surface = document.createElement('section')
  surface.className = 'portrait-dock__surface'
  surface.setAttribute('role', 'dialog')
  surface.setAttribute('aria-label', 'Portrait dock')

  const header = document.createElement('header')
  header.className = 'portrait-dock__header'
  header.dataset.dragHandle = 'true'
  header.dataset.dragSurface = 'true'

  const name = document.createElement('h2')
  name.className = 'portrait-dock__name'
  name.textContent = 'No active character'

  const controls = document.createElement('div')
  controls.className = 'portrait-dock__controls'
  controls.setAttribute('role', 'toolbar')
  controls.setAttribute('aria-label', 'Portrait dock controls')

  const makeControl = (label: string, action: string): HTMLButtonElement => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'portrait-dock__control'
    button.dataset.portraitAction = action
    button.dataset.action = action
    button.setAttribute('aria-label', label)
    button.title = label
    return button
  }

  // Core's control set and order: pin, aspect lock, float/dock, fit smaller, 1x, fit available, close.
  const pinButton = makeControl('Pin portrait dock', 'pin')
  const aspectButton = makeControl('Lock portrait aspect ratio', 'aspect-lock')
  const floatButton = makeControl('Float portrait over chat and dialogs', 'float')
  const smallerButton = makeControl('Fit portrait dock to 72 percent size', 'fit-to-smaller')
  const naturalButton = makeControl('Use natural portrait size', 'fit-to-natural')
  const naturalLabel = document.createElement('span')
  naturalLabel.setAttribute('aria-hidden', 'true')
  naturalLabel.textContent = '1x'
  naturalButton.append(naturalLabel)
  const availableButton = makeControl('Fit portrait dock to available space', 'fit-to-available')
  const closeButton = makeControl('Close portrait dock', 'close')
  controls.append(
    pinButton,
    aspectButton,
    floatButton,
    smallerButton,
    naturalButton,
    availableButton,
    closeButton,
  )
  header.append(name, controls)

  const figure = document.createElement('figure')
  figure.className = 'portrait-dock__figure'
  figure.setAttribute('aria-label', 'No active character')

  const image = document.createElement('img')
  image.className = 'portrait-dock__image'
  image.alt = 'Portrait unavailable'
  image.decoding = 'async'
  image.loading = 'lazy'
  image.hidden = true
  image.draggable = false

  const placeholder = document.createElement('div')
  placeholder.className = 'portrait-dock__placeholder'
  placeholder.dataset.placeholder = 'true'
  placeholder.setAttribute('role', 'img')
  placeholder.setAttribute('aria-label', 'No portrait available')
  placeholder.textContent = 'No portrait available'

  const caption = document.createElement('figcaption')
  caption.className = 'portrait-dock__caption'
  figure.append(image, placeholder, caption)

  // Right-click menu: the size fits and the placement choices core keeps in its context menu.
  const sizeMenu = document.createElement('div')
  sizeMenu.className = 'portrait-dock__size-menu'
  sizeMenu.dataset.portraitSizeMenu = 'true'
  sizeMenu.id = 'portrait-dock-size-menu'
  sizeMenu.setAttribute('role', 'menu')
  sizeMenu.setAttribute('aria-label', 'Portrait size')
  sizeMenu.hidden = true

  const makeMenuItem = (label: string, action: string, mode?: PortraitDockMode): HTMLButtonElement => {
    const button = makeControl(label, action)
    button.className = 'portrait-dock__size-menu-item'
    button.setAttribute('role', 'menuitem')
    if (mode) {
      button.dataset.mode = mode
      button.dataset.modeOption = mode
    }
    return button
  }

  const sizeMenuButtons = [
    makeMenuItem('Use natural size', 'fit-to-natural'),
    makeMenuItem('Fit to available space', 'fit-to-available'),
    makeMenuItem('Use 72 percent size', 'fit-to-smaller'),
  ]
  const modeMenuButtons = MODES.map(mode => makeMenuItem(modeLabel(mode), 'mode', mode))
  const menuDivider = document.createElement('div')
  menuDivider.setAttribute('role', 'separator')
  sizeMenu.append(...sizeMenuButtons, menuDivider, ...modeMenuButtons)

  const resizeHandles = document.createElement('div')
  resizeHandles.className = 'portrait-dock__resize-handles'
  resizeHandles.setAttribute('aria-label', 'Resize portrait dock')
  const handles = RESIZE_HANDLES.map(direction => {
    const handle = document.createElement('button')
    handle.type = 'button'
    handle.className = 'portrait-dock__resize-handle'
    handle.dataset.resizeHandle = direction
    handle.dataset.direction = direction
    handle.setAttribute('aria-label', `Resize portrait dock ${direction}`)
    handle.tabIndex = 0
    resizeHandles.append(handle)
    return handle
  })

  surface.append(header, figure, sizeMenu, resizeHandles)
  root.append(surface)

  const setIcon = (button: HTMLElement, icon: PortraitIconName, size: number): void => {
    const key = `${icon}:${size}`
    if (button.dataset.icon === key) return
    button.dataset.icon = key
    button.replaceChildren(createPortraitIcon(document, icon, size))
  }

  const applySettings = (): void => {
    const mode = settings.mode
    const iconSize = nonNegative(settings.hoverControlSize, 0)
    root.dataset.enabled = String(settings.enabled)
    root.dataset.mode = mode
    root.dataset.open = String(settings.open)
    root.dataset.pinned = String(settings.pinned)
    root.dataset.openAtOriginalSize = String(settings.openAtOriginalSize)
    root.dataset.fit = fitMode
    root.dataset.rememberSizePosition = String(settings.rememberSizePosition)
    root.dataset.snapToEdge = String(settings.snapToEdge)
    root.dataset.hoverControls = String(settings.hoverControls)
    root.dataset.aspectRatioLocked = String(settings.aspectRatioLocked)
    root.dataset.hoverControlSize = String(iconSize)
    if (mode === 'floating') root.dataset.dockRequest = 'floating'
    else delete root.dataset.dockRequest

    surface.dataset.mode = mode
    surface.dataset.open = String(settings.open)
    surface.dataset.pinned = String(settings.pinned)

    const rect = settings.rect
    const x = finite(rect.x, 0)
    const y = finite(rect.y, 0)
    const width = nonNegative(rect.width, settings.minWidth)
    const height = nonNegative(rect.height, settings.minHeight)
    // Placement reads these variables: body placements position with them, side placements use
    // width, height and the lane y. Min and max are enforced in layout px by the geometry module.
    root.style.setProperty('--portrait-dock-x', `${x}px`)
    root.style.setProperty('--portrait-dock-y', `${y}px`)
    root.style.setProperty('--portrait-dock-width', `${width}px`)
    root.style.setProperty('--portrait-dock-height', `${height}px`)
    root.style.setProperty('--portrait-dock-hover-control-size', pixels(settings.hoverControlSize, 0))
    if (mode === 'floating') {
      root.style.left = `${x}px`
      root.style.top = `${y}px`
      root.style.width = `${width}px`
      root.style.height = `${height}px`
    } else {
      root.style.removeProperty('left')
      root.style.removeProperty('top')
      root.style.removeProperty('width')
      root.style.removeProperty('height')
    }

    // Core hides the whole control strip when hover controls are off; the size menu stays reachable.
    controls.hidden = !settings.hoverControls

    const pinned = settings.pinned
    pinButton.setAttribute('aria-label', pinned ? 'Unpin portrait dock' : 'Pin portrait dock')
    pinButton.title = pinButton.getAttribute('aria-label') ?? ''
    pinButton.setAttribute('aria-pressed', String(pinned))
    setIcon(pinButton, pinned ? 'pin' : 'pin-off', iconSize)

    const aspectLocked = settings.aspectRatioLocked
    aspectButton.setAttribute('aria-label', aspectLocked ? 'Unlock portrait aspect ratio' : 'Lock portrait aspect ratio')
    aspectButton.title = aspectButton.getAttribute('aria-label') ?? ''
    aspectButton.setAttribute('aria-pressed', String(aspectLocked))
    aspectButton.dataset.active = String(aspectLocked)
    setIcon(aspectButton, aspectLocked ? 'lock-keyhole' : 'ratio', iconSize)

    const floating = mode === 'floating'
    const floatLabel = floating
      ? `Dock portrait ${settings.defaultDockSide}`
      : 'Float portrait over chat and dialogs'
    floatButton.setAttribute('aria-label', floatLabel)
    floatButton.title = floatLabel
    setIcon(floatButton, floating ? 'panel-right' : 'picture-in-picture-2', iconSize)

    setIcon(smallerButton, 'minimize-2', iconSize)
    smallerButton.setAttribute('aria-pressed', String(fitMode === 'smaller'))
    smallerButton.dataset.active = String(fitMode === 'smaller')
    naturalButton.setAttribute('aria-pressed', String(fitMode === 'natural'))
    naturalButton.dataset.active = String(fitMode === 'natural')
    setIcon(availableButton, 'maximize-2', iconSize)
    availableButton.setAttribute('aria-pressed', String(fitMode === 'available'))
    availableButton.dataset.active = String(fitMode === 'available')
    setIcon(closeButton, 'x', iconSize)

    for (const button of modeMenuButtons) {
      const selected = button.dataset.mode === mode
      button.setAttribute('aria-pressed', String(selected))
      button.dataset.active = String(selected)
    }
    for (const handle of handles) handle.dataset.active = String(settings.open)
  }

  const applyViewModel = (): void => {
    const current = viewModel
    const imageKey = current?.imageUrl.trim() || null
    name.textContent = current?.name || 'No active character'
    const hasImage = Boolean(imageKey && !imageFailed)
    image.hidden = !hasImage
    placeholder.hidden = hasImage
    if (hasImage && current && imageKey) {
      if (renderedImageKey !== imageKey) {
        image.removeAttribute('data-natural-width')
        image.removeAttribute('data-natural-height')
        image.src = current.imageUrl
        renderedImageKey = imageKey
      }
      image.alt = current.name || 'Portrait'
      caption.textContent = current.name || 'Portrait'
      figure.dataset.state = 'ready'
      figure.setAttribute('aria-label', current.name || 'No active character')
      surface.setAttribute('aria-label', `${current.name || 'Portrait'} portrait dock`)
      setDatasetValue(root, 'chatId', current.chatId)
      setDatasetValue(root, 'characterId', current.characterId)
      setDatasetValue(root, 'source', current.source)
    } else {
      image.removeAttribute('src')
      image.removeAttribute('data-natural-width')
      image.removeAttribute('data-natural-height')
      renderedImageKey = null
      image.alt = current?.name || 'Portrait unavailable'
      caption.textContent = current?.name || 'No active character'
      figure.dataset.state = 'placeholder'
      figure.setAttribute('aria-label', current?.name || 'No active character')
      surface.setAttribute('aria-label', current?.name ? `${current.name} portrait dock` : 'Portrait dock')
      setDatasetValue(root, 'chatId', current?.chatId)
      setDatasetValue(root, 'characterId', current?.characterId)
      setDatasetValue(root, 'source', current?.source)
    }
    root.dataset.hasPortrait = String(hasImage)
  }

  const emitSettings = (next: PortraitDockSettings): void => {
    if (destroyed) return
    settings = cloneSettings(next)
    applySettings()
    options.onSettingsChange(cloneSettings(settings))
  }

  const readAvailableSize = () => {
    try { return options.availableSize?.() } catch { return undefined }
  }

  const closeSizeMenu = (): void => {
    sizeMenu.hidden = true
  }

  const cachedDimensions = (key: string | null): LoadedImageDimensions | null => {
    if (!key) return null
    return naturalImageCache.get(key) ?? null
  }

  const rememberNaturalDimensions = (dimensions: LoadedImageDimensions): LoadedImageDimensions => {
    const cached = naturalImageCache.get(dimensions.key)
    if (cached) return cached
    naturalImageCache.set(dimensions.key, dimensions)
    return dimensions
  }

  const naturalForCurrentImage = (): PortraitNaturalSize | null => {
    const key = viewModel?.imageUrl.trim() || null
    if (!key || !loadedImage || loadedImage.key !== key) return null
    return { width: loadedImage.naturalWidth, height: loadedImage.naturalHeight }
  }

  /** Explicit user fits: the same geometry the renderer uses, bounded by the live viewport. */
  const applyFit = (nextFitMode: PortraitFitMode): void => {
    const natural = naturalForCurrentImage()
    const ratioSource = natural ?? { width: settings.rect.width, height: settings.rect.height }
    const bounds = portraitBounds(settings, readAvailableSize() ?? { width: 0, height: 0 })
    const size = fitPortraitSize(resolvePortraitRatio(ratioSource), bounds, nextFitMode, natural)
    fitMode = nextFitMode
    emitSettings({
      ...settings,
      rect: { ...settings.rect, width: size.width, height: size.height },
      openAtOriginalSize: nextFitMode === 'natural',
    })
    closeSizeMenu()
  }

  const onClick = (event: MouseEvent): void => {
    if (destroyed) return
    const control = actionElement(event.target, root)
    if (!control) return
    const action = control.dataset.portraitAction
    if (action === 'close') {
      if (settings.open) emitSettings({ ...settings, open: false })
      return
    }
    if (action === 'pin') {
      emitSettings({ ...settings, pinned: !settings.pinned })
      return
    }
    if (action === 'aspect-lock') {
      emitSettings({ ...settings, aspectRatioLocked: !settings.aspectRatioLocked })
      return
    }
    if (action === 'float') {
      // Core's toggle: a docked portrait floats; a floating one returns to its default side.
      const next: PortraitDockMode = settings.mode === 'floating'
        ? (settings.defaultDockSide === 'left' ? 'side-left' : 'side-right')
        : 'floating'
      emitSettings({ ...settings, mode: next })
      return
    }
    if (action === 'fit-to-natural' || action === 'fit-to-available' || action === 'fit-to-smaller') {
      applyFit(action === 'fit-to-natural' ? 'natural' : action === 'fit-to-smaller' ? 'smaller' : 'available')
      return
    }
    if (action === 'mode') {
      const mode = control.dataset.mode
      if (MODES.includes(mode as PortraitDockMode) && mode !== settings.mode) {
        emitSettings({ ...settings, mode: mode as PortraitDockMode })
      }
      closeSizeMenu()
    }
  }

  const onContextMenu = (event: MouseEvent): void => {
    if (destroyed || !settings.open) return
    event.preventDefault()
    sizeMenu.hidden = false
    sizeMenuButtons[0]?.focus()
  }

  const onDocumentPointerDown = (event: Event): void => {
    if (!sizeMenu.hidden && !sizeMenu.contains(event.target as Node | null)) closeSizeMenu()
  }

  const onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') closeSizeMenu()
  }

  const onImageLoad = (): void => {
    if (destroyed || !viewModel || imageFailed) return
    const key = viewModel.imageUrl.trim()
    if (!key || renderedImageKey !== key) return
    const naturalWidth = finite(image.naturalWidth, 0)
    const naturalHeight = finite(image.naturalHeight, 0)
    if (naturalWidth <= 0 || naturalHeight <= 0) return
    loadedImage = rememberNaturalDimensions({ key, naturalWidth, naturalHeight })
    image.dataset.naturalWidth = String(loadedImage.naturalWidth)
    image.dataset.naturalHeight = String(loadedImage.naturalHeight)
    options.onNaturalSize?.()
  }

  const onImageError = (): void => {
    if (destroyed || !viewModel) return
    imageFailed = true
    loadedImage = cachedDimensions(viewModel.imageUrl.trim())
    closeSizeMenu()
    image.removeAttribute('data-natural-width')
    image.removeAttribute('data-natural-height')
    applyViewModel()
    options.onNaturalSize?.()
  }

  root.addEventListener('click', onClick)
  surface.addEventListener('contextmenu', onContextMenu)
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onDocumentKeyDown)
  image.addEventListener('load', onImageLoad)
  image.addEventListener('error', onImageError)
  applySettings()
  applyViewModel()

  return {
    update(nextViewModel) {
      if (destroyed) return
      const next = cloneViewModel(nextViewModel)
      const previousKey = viewModel?.imageUrl.trim() || null
      const nextKey = next?.imageUrl.trim() || null
      if (previousKey !== nextKey) {
        closeSizeMenu()
        loadedImage = cachedDimensions(nextKey)
        renderedImageKey = null
        image.removeAttribute('data-natural-width')
        image.removeAttribute('data-natural-height')
      }
      viewModel = next
      imageFailed = false
      applyViewModel()
    },
    updateSettings(nextSettings) {
      if (destroyed) return
      const originalModeChanged = settings.openAtOriginalSize !== nextSettings.openAtOriginalSize
      settings = cloneSettings(nextSettings)
      if (originalModeChanged) fitMode = settings.openAtOriginalSize ? 'natural' : 'available'
      applySettings()
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      root.removeEventListener('click', onClick)
      surface.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('pointerdown', onDocumentPointerDown)
      document.removeEventListener('keydown', onDocumentKeyDown)
      image.removeEventListener('load', onImageLoad)
      image.removeEventListener('error', onImageError)
      root.replaceChildren()
      for (const attribute of [
        'data-enabled',
        'data-mode',
        'data-open',
        'data-pinned',
        'data-open-at-original-size',
        'data-fit',
        'data-snap-to-edge',
        'data-remember-size-position',
        'data-hover-controls',
        'data-aspect-ratio-locked',
        'data-hover-control-size',
        'data-dock-request',
        'data-has-portrait',
        'data-chat-id',
        'data-character-id',
        'data-source',
      ]) root.removeAttribute(attribute)
      for (const property of [
        'left',
        'top',
        'width',
        'height',
        '--portrait-dock-x',
        '--portrait-dock-y',
        '--portrait-dock-width',
        '--portrait-dock-height',
        '--portrait-dock-hover-control-size',
      ]) root.style.removeProperty(property)
    },
  }
}
