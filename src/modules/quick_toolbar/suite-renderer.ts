import { ownerDocumentOf, type ScopedHostRoot } from '../../shared/public-sdk'
import { createCustomizeSurface, type CustomizeSurfaceController } from './customize'
import type { QuickToolbarSuiteVariant } from './suite-layout'
import { createSuiteIconElement, resolveSuiteIcon } from './suite-icons'
import { countFittingWidths, splitForOverflow } from './suite-overflow'
import type { ToolbarAction } from './toolbar'

export const SUITE_MODULE_ID = 'quick_toolbar' as const
export const SUITE_OWNER_ID = 'lumiverse_suite' as const

export interface SuiteToolbarItem {
  readonly key: string
  readonly label: string
  readonly description?: string
  /** Declared icon name from the host surface; the key map covers built-in actions. */
  readonly iconName?: string
  readonly pressed: boolean
  /** Only meaningful in the customize listing; visible items are never hidden. */
  readonly hidden: boolean
}

export interface SuiteToolbarModel {
  readonly variant: QuickToolbarSuiteVariant
  /** Visible actions in persisted order. */
  readonly items: readonly SuiteToolbarItem[]
  /** Every catalog action in customize order, with its hidden flag. */
  readonly customizable: readonly SuiteToolbarItem[]
  readonly labels: boolean
  readonly density: 'comfortable' | 'compact'
  readonly rect: { readonly x: number; readonly y: number }
  /** Icon box in px for the active variant (core's `v2IconSize` for V2). */
  readonly iconSize: number
  /** Label font size in px, already clamped. */
  readonly labelTextSize: number
  /** V2 stretches the toolbar across the top dock width. */
  readonly fill: boolean
}

export interface SuiteToolbarHandlers {
  onInvoke(key: string): void
  onVisibility(key: string, visible: boolean): void
  onMove(key: string, direction: 'up' | 'down', visibleIds: readonly string[]): void
  onDragEnd(x: number, y: number): void
}

export interface SuiteToolbarView {
  readonly element: HTMLElement
  update(model: SuiteToolbarModel): void
  destroy(): void
}

/** The host geometry calls the V1 grip needs. Optional, so tests and older hosts can omit them. */
export interface SuiteToolbarGeometry {
  toLayoutPx(renderedPx: number): number
  layoutElementRect(element: Element): { readonly x: number; readonly y: number }
}

const MODULE_ATTRIBUTE = 'data-lumiverse-module'
const OVERFLOW_FALLBACK_WIDTH = 40

function own<T extends HTMLElement>(element: T): T {
  element.setAttribute(MODULE_ATTRIBUTE, SUITE_MODULE_ID)
  return element
}

function makeButton(doc: Document, className: string, label: string): HTMLButtonElement {
  const button = own(doc.createElement('button'))
  button.type = 'button'
  button.className = className
  button.setAttribute('aria-label', label)
  return button
}

function actionButton(doc: Document, item: SuiteToolbarItem, labels: boolean, iconSize: number): HTMLButtonElement {
  const button = makeButton(doc, 'lumiverse-quick-toolbar__action', item.label)
  button.setAttribute('data-quick-toolbar-action', item.key)
  button.setAttribute('aria-pressed', String(item.pressed))
  if (item.description) button.title = item.description
  const glyph = own(doc.createElement('span'))
  glyph.className = 'lumiverse-quick-toolbar__glyph'
  glyph.setAttribute('aria-hidden', 'true')
  glyph.append(createSuiteIconElement(doc, resolveSuiteIcon(item.key, item.iconName), iconSize))
  const text = own(doc.createElement('span'))
  text.className = labels ? 'lumiverse-quick-toolbar__label' : 'lumiverse-quick-toolbar__label lumiverse-quick-toolbar__label--hidden'
  text.textContent = item.label
  button.append(glyph, text)
  return button
}

function toCustomizeActions(items: readonly SuiteToolbarItem[]): ToolbarAction[] {
  return items.map(item => ({
    id: item.key,
    label: item.label,
    description: item.description,
    keywords: [],
    disabled: item.hidden,
  }))
}

/**
 * Builds the Suite-owned toolbar DOM for a host mount root. The view performs no host calls:
 * every user intent is reported through `handlers`, and the owner decides what to persist.
 * Its layout observer watches only the toolbar strip inside that mount root. `geometry` is the
 * host's layout API; the grip uses it so drags stay correct under a zoomed layer.
 */
export function createSuiteToolbarView(
  mount: ScopedHostRoot,
  handlers: SuiteToolbarHandlers,
  geometry?: SuiteToolbarGeometry,
): SuiteToolbarView {
  const doc = ownerDocumentOf(mount)
  if (!doc) throw new Error('QUICK_TOOLBAR_DOCUMENT_UNAVAILABLE')
  const root = own(doc.createElement('div'))
  root.setAttribute('data-spindle-ext', SUITE_OWNER_ID)
  root.setAttribute('data-spindle-ext-id', SUITE_OWNER_ID)
  root.setAttribute('data-component', 'QuickToolbar')
  root.setAttribute('role', 'toolbar')
  root.setAttribute('aria-label', 'Quick toolbar')

  const strip = own(doc.createElement('div'))
  strip.className = 'lumiverse-quick-toolbar__strip'

  let grip: HTMLButtonElement | undefined
  let dragState: { pointerId: number; offsetX: number; offsetY: number } | undefined
  let position = { x: 0, y: 0 }

  const overflowButton = makeButton(doc, 'lumiverse-quick-toolbar__overflow', 'Show more actions')
  overflowButton.setAttribute('aria-haspopup', 'menu')
  overflowButton.setAttribute('aria-expanded', 'false')
  overflowButton.hidden = true

  const menu = own(doc.createElement('div'))
  menu.className = 'lumiverse-quick-toolbar__menu'
  menu.setAttribute('role', 'menu')
  menu.hidden = true

  const customizeButton = makeButton(doc, 'lumiverse-quick-toolbar__customize-open', 'Customize toolbar')
  customizeButton.textContent = 'Edit'

  let destroyed = false
  let actionButtons: HTMLButtonElement[] = []
  let labelsShown = true

  const customize: CustomizeSurfaceController = createCustomizeSurface({
    actions: [],
    document: doc,
    onToggle: (action, enabled) => handlers.onVisibility(action.id, enabled),
    onMove: (action, direction, visibleIds) => handlers.onMove(action.id, direction, visibleIds),
  })

  const closeMenu = () => {
    menu.hidden = true
    overflowButton.setAttribute('aria-expanded', 'false')
  }

  const layout = () => {
    if (destroyed) return
    for (const button of actionButtons) button.hidden = false
    const available = strip.clientWidth - (customizeButton.offsetWidth || 0)
    const widths = actionButtons.map(button => button.offsetWidth)
    const fit = countFittingWidths(widths, available, overflowButton.offsetWidth || OVERFLOW_FALLBACK_WIDTH)
    const split = splitForOverflow(actionButtons, fit)
    for (const button of split.overflow) button.hidden = true
    overflowButton.hidden = split.overflow.length === 0
    overflowButton.textContent = `+${split.overflow.length}`
    menu.replaceChildren(...split.overflow.map(button => {
      const item = own(doc.createElement('button'))
      item.type = 'button'
      item.className = 'lumiverse-quick-toolbar__menu-item'
      item.setAttribute('role', 'menuitem')
      item.setAttribute('data-quick-toolbar-action', button.getAttribute('data-quick-toolbar-action') ?? '')
      item.setAttribute('aria-pressed', button.getAttribute('aria-pressed') ?? 'false')
      item.textContent = button.getAttribute('aria-label') ?? ''
      item.addEventListener('click', () => {
        closeMenu()
        handlers.onInvoke(item.getAttribute('data-quick-toolbar-action') ?? '')
      })
      return item
    }))
    if (split.overflow.length === 0) closeMenu()
  }

  const onOutsidePointer = (event: Event) => {
    if (menu.hidden) return
    const target = event.target as Node | null
    if (target && (menu.contains(target) || overflowButton.contains(target))) return
    closeMenu()
  }
  const onWindowResize = () => layout()
  doc.addEventListener('pointerdown', onOutsidePointer)
  const win = doc.defaultView
  win?.addEventListener('resize', onWindowResize)
  const ResizeObserverCtor = win?.ResizeObserver
  const observer = ResizeObserverCtor ? new ResizeObserverCtor(() => layout()) : undefined
  observer?.observe(strip)

  overflowButton.addEventListener('click', () => {
    menu.hidden = !menu.hidden
    overflowButton.setAttribute('aria-expanded', String(!menu.hidden))
  })
  customizeButton.addEventListener('click', () => customize.open())

  strip.append(overflowButton, customizeButton)
  root.append(strip, menu, customize.element)

  const attachHandlers = (button: HTMLButtonElement) => {
    button.addEventListener('click', () => {
      handlers.onInvoke(button.getAttribute('data-quick-toolbar-action') ?? '')
    })
  }

  const applyPosition = () => {
    root.style.left = `${position.x}px`
    root.style.top = `${position.y}px`
  }

  /**
   * Pointer coordinates are rendered px; the toolbar position is layout px. Without the host
   * geometry helpers there is no safe conversion, so the drag is not started.
   */
  const layoutPoint = (event: PointerEvent): { x: number; y: number } | undefined => {
    if (!geometry) return undefined
    const { clientX, clientY } = event
    return { x: geometry.toLayoutPx(clientX), y: geometry.toLayoutPx(clientY) }
  }

  /** Layout origin of the toolbar, which the grab offset is measured from. Falls back to the saved position. */
  const layoutOrigin = (): { x: number; y: number } => {
    try {
      const rect = geometry?.layoutElementRect(root)
      if (rect) return { x: rect.x, y: rect.y }
    } catch { /* no measurable root; the saved position is where it is laid out */ }
    return position
  }

  const update = (model: SuiteToolbarModel) => {
    if (destroyed) return
    root.classList.toggle('lumiverse-quick-toolbar--v2', model.variant === 'v2')
    root.classList.toggle('lumiverse-quick-toolbar--v1', model.variant === 'v1')
    root.classList.toggle('lumiverse-quick-toolbar--compact', model.density === 'compact')
    root.classList.toggle('lumiverse-quick-toolbar--fill', model.fill)
    root.setAttribute('data-quick-toolbar-variant', model.variant)
    root.style.setProperty('--lumiverse-quick-toolbar-icon-size', `${model.iconSize}px`)
    root.style.setProperty('--lumiverse-quick-toolbar-label-size', `${model.labelTextSize}px`)
    labelsShown = model.labels
    position = { x: model.rect.x, y: model.rect.y }
    if (model.variant === 'v1') {
      if (!grip) {
        grip = makeButton(doc, 'lumiverse-quick-toolbar__grip', 'Move quick toolbar')
        grip.textContent = '::'
        grip.addEventListener('pointerdown', event => {
          const pointer = layoutPoint(event)
          if (!pointer) return
          const origin = layoutOrigin()
          dragState = { pointerId: event.pointerId, offsetX: pointer.x - origin.x, offsetY: pointer.y - origin.y }
          grip?.setPointerCapture?.(event.pointerId)
        })
        grip.addEventListener('pointermove', event => {
          if (!dragState || dragState.pointerId !== event.pointerId) return
          const pointer = layoutPoint(event)
          if (!pointer) return
          position = { x: Math.max(0, pointer.x - dragState.offsetX), y: Math.max(0, pointer.y - dragState.offsetY) }
          applyPosition()
        })
        const endDrag = (event: PointerEvent) => {
          if (!dragState || dragState.pointerId !== event.pointerId) return
          dragState = undefined
          handlers.onDragEnd(position.x, position.y)
        }
        grip.addEventListener('pointerup', endDrag)
        grip.addEventListener('pointercancel', endDrag)
        strip.prepend(grip)
      }
      applyPosition()
    } else {
      grip?.remove()
      grip = undefined
      dragState = undefined
      root.style.left = ''
      root.style.top = ''
    }

    actionButtons = model.items.map(item => {
      const button = actionButton(doc, item, labelsShown, model.iconSize)
      attachHandlers(button)
      return button
    })
    strip.querySelectorAll('.lumiverse-quick-toolbar__action').forEach(node => node.remove())
    for (const button of actionButtons) strip.insertBefore(button, overflowButton)
    customize.setActions(toCustomizeActions(model.customizable))
    layout()
  }

  const destroy = () => {
    if (destroyed) return
    destroyed = true
    doc.removeEventListener('pointerdown', onOutsidePointer)
    win?.removeEventListener('resize', onWindowResize)
    observer?.disconnect()
    customize.destroy()
    root.remove()
    actionButtons = []
  }

  return { element: root, update, destroy }
}
