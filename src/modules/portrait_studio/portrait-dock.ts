import type { SuiteHostContext } from '../../suite'
import { createCrossfade, createHandle, createPointerReader, type DockTile } from './dock'
import type { DockLayoutSettings, DockSide, GroupDockLayout, PortraitDockRect } from './types'

/**
 * Portrait dock modelled on the native character portrait dock: same hover toolbar,
 * context menu, eight resize handles, and layout preferences. It lives in a host
 * float widget, so "docked" holds it against a viewport edge rather than reflowing
 * the chat column. The persona dock shows one portrait; the group dock can add a
 * strip with every member.
 */

export interface PortraitDockState {
  readonly tiles: readonly DockTile[]
  readonly layout: GroupDockLayout
  readonly visible: boolean
  readonly crossfadeMs: number
  readonly settings: DockLayoutSettings
  /** Changes when a different subject opens, re-running the open-time sizing preferences. */
  readonly openKey: string
}

export interface PortraitDockOptions {
  readonly ctx: SuiteHostContext
  readonly id: 'persona' | 'group'
  /** e.g. "Persona portrait"; used for labels and menus. */
  readonly label: string
  readonly defaultRect: PortraitDockRect
  readonly onChange: (patch: Partial<DockLayoutSettings>) => void
  readonly onEdit: (tileKey: string | null) => void
  readonly onClose: () => void
}

export interface PortraitDock {
  render(state: PortraitDockState): void
  isHovered(): boolean
  destroy(): void
}

type FitMode = 'smaller' | 'natural' | 'available'
type ResizeDirection = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

const EDGE_GAP = 12
/** Matches the native dock: the chat column may come this close (negative = overlap) to a docked portrait. */
const CHAT_GAP = -20
/** At or below this width a docked portrait floats instead, as the native dock goes mobile. */
const NARROW_VIEWPORT = 720
const SNAP_DISTANCE = 28
const SMALLER_SCALE = 0.72
const RESIZE_DIRECTIONS: readonly ResizeDirection[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']

const SVG_NS = 'http://www.w3.org/2000/svg'
type IconShape = readonly [tag: string, attributes: Readonly<Record<string, string>>]
const path = (d: string): IconShape => ['path', { d }]
/** Lucide icon geometry (ISC), matching the native dock toolbar. */
const ICONS: Readonly<Record<string, readonly IconShape[]>> = {
  pin: [path('M12 17v5'), path('M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z')],
  pinOff: [path('M12 17v5'), path('M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89'), path('m2 2 20 20'), path('M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11')],
  lock: [['circle', { cx: '12', cy: '16', r: '1' }], ['rect', { x: '3', y: '10', width: '18', height: '12', rx: '2' }], path('M7 10V7a5 5 0 0 1 10 0v3')],
  ratio: [['rect', { x: '6', y: '2', width: '12', height: '20', rx: '2' }], ['rect', { x: '2', y: '6', width: '20', height: '12', rx: '2' }]],
  float: [path('M21 9V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10c0 1.1.9 2 2 2h4'), ['rect', { x: '12', y: '13', width: '10', height: '7', rx: '2' }]],
  dockRight: [['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2' }], path('M15 3v18')],
  dockLeft: [['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2' }], path('M9 3v18')],
  smaller: [['polyline', { points: '4 14 10 14 10 20' }], ['polyline', { points: '20 10 14 10 14 4' }], ['line', { x1: '14', x2: '21', y1: '10', y2: '3' }], ['line', { x1: '3', x2: '10', y1: '21', y2: '14' }]],
  available: [['polyline', { points: '15 3 21 3 21 9' }], ['polyline', { points: '9 21 3 21 3 15' }], ['line', { x1: '21', x2: '14', y1: '3', y2: '10' }], ['line', { x1: '3', x2: '10', y1: '21', y2: '14' }]],
  edit: [path('M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z'), path('m15 5 4 4')],
  close: [path('M18 6 6 18'), path('m6 6 12 12')],
}

function isElement(value: unknown): value is HTMLElement {
  return typeof value === 'object' && value !== null
    && typeof Reflect.get(value, 'append') === 'function'
    && typeof Reflect.get(value, 'closest') === 'function'
}

function icon(doc: Document, name: keyof typeof ICONS): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg')
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) {
    svg.setAttribute(key, value)
  }
  for (const [tag, attributes] of ICONS[name] ?? []) {
    const shape = doc.createElementNS(SVG_NS, tag)
    for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, value)
    svg.append(shape)
  }
  return svg
}

export function createPortraitDock(options: PortraitDockOptions): PortraitDock {
  const { ctx, label } = options
  const lower = label.toLowerCase()
  const doc = globalThis.document
  const readPointer = createPointerReader(ctx)
  let settings: DockLayoutSettings | null = null
  let rect: PortraitDockRect = { ...options.defaultRect }
  let natural: { width: number; height: number } | null = null
  let loadedUrl: string | null = null
  let activeUrl: string | null = null
  let activeKey: string | null = null
  let pendingNaturalFit = false
  let lastOpenKey: string | null = null
  let hovered = false
  let shown = false

  const handle = createHandle(ctx, doc, rect, label, readPointer, false)
  handle.setVisible(false)

  const root = doc.createElement('aside')
  root.className = 'lps-pdock'
  root.dataset.lumiverseModule = 'portrait_studio'
  root.dataset.dock = options.id
  const stage = createCrossfade(doc, 'lps-pdock__stage', (image, url) => {
    if (image.naturalWidth > 0 && image.naturalHeight > 0) natural = { width: image.naturalWidth, height: image.naturalHeight }
    loadedUrl = url
    if (pendingNaturalFit && url === activeUrl) {
      pendingNaturalFit = false
      fit('natural')
    }
  })
  const strip = doc.createElement('div')
  strip.className = 'lps-dock__members'
  strip.hidden = true
  const toolbar = doc.createElement('div')
  toolbar.className = 'lps-pdock__controls'
  toolbar.setAttribute('role', 'toolbar')
  toolbar.setAttribute('aria-label', `${label} dock controls`)

  const controlButtons = new Map<string, HTMLButtonElement>()
  for (const action of ['pin', 'aspect', 'side', 'smaller', 'natural', 'available', 'edit', 'close']) {
    const element = doc.createElement('button')
    element.type = 'button'
    element.dataset.action = action
    controlButtons.set(action, element)
    toolbar.append(element)
  }

  const handles = RESIZE_DIRECTIONS.map(direction => {
    const element = doc.createElement('button')
    element.type = 'button'
    element.className = `lps-pdock__resize lps-pdock__resize--${direction}`
    element.dataset.direction = direction
    // Tells the host float widget not to start a move from this handle.
    element.dataset.spindleFloatResizeHandle = 'true'
    element.setAttribute('aria-label', `Resize ${lower} dock ${direction}`)
    return element
  })
  root.append(stage.element, strip, toolbar, ...handles)
  handle.root.append(root)

  // ---- geometry -----------------------------------------------------------------
  const viewport = (): { width: number; height: number } => {
    try {
      const size = ctx.ui?.geometry?.layoutViewportSize()
      if (size && size.width > 0 && size.height > 0) return size
    } catch {
      // Older hosts: fall through to the window size.
    }
    return { width: globalThis.innerWidth || 1280, height: globalThis.innerHeight || 800 }
  }

  /** Size limits from the dock settings, never larger than the viewport. */
  const limits = () => {
    const view = viewport()
    const maxWidth = Math.max(80, Math.min(settings?.maxWidth ?? 720, view.width - EDGE_GAP * 2))
    const maxHeight = Math.max(80, Math.min(settings?.maxHeight ?? 900, view.height - EDGE_GAP * 2))
    return {
      view,
      maxWidth,
      maxHeight,
      minWidth: Math.min(settings?.minWidth ?? 140, maxWidth),
      minHeight: Math.min(settings?.minHeight ?? 140, maxHeight),
    }
  }

  // ---- hosting --------------------------------------------------------------------
  // Same split as the native dock: a docked portrait joins the chat body's flex row through
  // the chat_surface_side mount (pinned flush to its edge, chat column held back as the native dock does); a
  // floating portrait, or any portrait on a narrow screen, rides a host float widget.
  let host: 'float' | 'side' = 'float'
  let sideMount: HTMLElement | null = null
  let handleVisible = false

  const acquireSideMount = (): HTMLElement | null => {
    if (sideMount?.isConnected) return sideMount
    try {
      const mount: unknown = ctx.ui?.mount?.('chat_surface_side')
      sideMount = isElement(mount) ? mount : null
    } catch {
      sideMount = null
    }
    return sideMount
  }

  const setHandleVisible = (visible: boolean) => {
    if (visible === handleVisible) return
    handleVisible = visible
    handle.setVisible(visible)
  }

  // Holds the chat column back by the width the portrait may not overlap, like the native
  // dock's flow box. The portrait itself is pinned to the body edge, so another docked
  // portrait in the same row (the native one) can never push it off the edge.
  const lane = doc.createElement('div')
  lane.className = 'lps-pdock-lane'
  lane.dataset.dock = options.id
  lane.setAttribute('aria-hidden', 'true')

  const attach = (side: DockSide) => {
    const mount = side !== 'floating' && viewport().width > NARROW_VIEWPORT ? acquireSideMount() : null
    if (mount) {
      if (root.parentElement !== mount) mount.append(root)
      if (lane.parentElement !== mount) mount.append(lane)
      host = 'side'
    } else {
      if (root.parentElement !== handle.root) handle.root.append(root)
      lane.remove()
      host = 'float'
    }
    root.dataset.host = host
    setHandleVisible(shown && host === 'float')
  }

  const layoutRect = (element: Element): { width: number; height: number } | null => {
    try {
      const box = ctx.ui?.geometry?.layoutElementRect(element)
      return box && box.width > 0 ? box : null
    } catch {
      return null
    }
  }

  const chatBody = (): HTMLElement | null =>
    host === 'side' ? root.closest<HTMLElement>('[data-lumiverse-surface="chat-body"]') : null

  /** The native dock's reservation: the part of the portrait the chat column's empty gutter cannot absorb. */
  let reserved = 0
  const measureReserved = (portraitWidth: number) => {
    const body = chatBody()
    if (!body) {
      reserved = 0
      return
    }
    const bodyBox = layoutRect(body)
    // An unmeasured body holds the current value rather than squeezing the chat.
    if (!bodyBox) return
    const inner = body.querySelector<HTMLElement>(':scope > [data-lumiverse-surface="chat-column"] > [data-lumiverse-surface="chat-column-inner"]')
    const custom = Number.parseFloat(inner?.style.getPropertyValue('--lumiverse-chat-content-width') ?? '')
    const content = Math.min(bodyBox.width, Number.isFinite(custom) && custom > 0 ? custom : bodyBox.width)
    const gutter = Math.max(0, (bodyBox.width - content) / 2)
    reserved = Math.round(Math.min(portraitWidth, Math.max(0, 2 * (portraitWidth + CHAT_GAP - gutter))))
  }

  const place = (next: PortraitDockRect, side: DockSide): PortraitDockRect => {
    const { view, maxWidth, maxHeight, minWidth, minHeight } = limits()
    const width = Math.round(Math.min(maxWidth, Math.max(minWidth, next.width)))
    const height = Math.round(Math.min(maxHeight, Math.max(minHeight, next.height)))
    // A docked portrait's y is its offset inside the chat body, as in the native dock.
    const body = side === 'floating' ? null : chatBody()
    const laneHeight = (body ? layoutRect(body)?.height : undefined) ?? view.height
    const y = Math.round(Math.min(Math.max(0, laneHeight - height), Math.max(0, next.y)))
    const x = side === 'left'
      ? 0
      : side === 'right'
        ? Math.max(0, view.width - width)
        : Math.round(Math.min(Math.max(0, view.width - width), Math.max(0, next.x)))
    return { x, y, width, height }
  }

  // The host wraps extension content in an auto-height root, so the dock carries its own size.
  let box = { ...rect }
  const apply = (next: PortraitDockRect, side: DockSide = settings?.side ?? 'floating') => {
    attach(side)
    root.style.width = `${next.width}px`
    root.style.height = `${next.height}px`
    if (host === 'side') {
      measureReserved(next.width)
      root.style.top = `${next.y}px`
      root.style.left = side === 'left' ? '0px' : ''
      root.style.right = side === 'right' ? '0px' : ''
      lane.style.width = `${reserved}px`
      // Outermost in the row, so the chat (and any native dock) sits inside it.
      lane.style.order = side === 'left' ? '-2' : '2'
    } else {
      root.style.top = ''
      root.style.left = ''
      root.style.right = ''
      if (next.width !== box.width || next.height !== box.height) handle.setSize(next.width, next.height)
      if (next.x !== box.x || next.y !== box.y) handle.moveTo(next.x, next.y)
      box = { ...next }
    }
    rect = next
  }
  root.style.width = `${rect.width}px`
  root.style.height = `${rect.height}px`

  const commitRect = (next: PortraitDockRect) => {
    const placed = place(next, settings?.side ?? 'floating')
    apply(placed)
    options.onChange({ rect: placed })
  }

  function fit(mode: FitMode) {
    const { maxWidth, maxHeight } = limits()
    const source = natural ?? { width: rect.width, height: rect.height }
    const ratio = source.width / Math.max(1, source.height)
    const capWidth = mode === 'natural' ? Math.min(source.width, maxWidth) : maxWidth
    const capHeight = mode === 'natural' ? Math.min(source.height, maxHeight) : maxHeight
    let width = capWidth
    let height = width / ratio
    if (height > capHeight) {
      height = capHeight
      width = height * ratio
    }
    if (mode === 'smaller') {
      width *= SMALLER_SCALE
      height *= SMALLER_SCALE
    }
    commitRect({ ...rect, width: Math.round(width), height: Math.round(height) })
  }

  const setSide = (side: DockSide) => {
    const placed = place(rect, side)
    apply(placed, side)
    options.onChange({ side, rect: placed })
  }

  const resetLayout = () => {
    const side = settings?.defaultSide ?? 'left'
    const placed = place(options.defaultRect, side)
    apply(placed, side)
    options.onChange({ rect: placed, side, pinned: false, aspectLocked: settings?.defaultAspectLock ?? true })
  }

  // ---- toolbar & menu -----------------------------------------------------------
  const setControl = (action: string, iconName: keyof typeof ICONS | null, text: string, glyph?: string) => {
    const element = controlButtons.get(action)
    if (!element) return
    element.title = text
    element.setAttribute('aria-label', text)
    element.replaceChildren(iconName ? icon(doc, iconName) : doc.createTextNode(glyph ?? ''))
  }

  const renderControls = (current: DockLayoutSettings) => {
    const floating = current.side === 'floating'
    setControl('pin', current.pinned ? 'pin' : 'pinOff', current.pinned ? 'Unpin portrait' : 'Pin portrait')
    setControl('aspect', current.aspectLocked ? 'lock' : 'ratio', current.aspectLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio')
    setControl(
      'side',
      floating ? (current.defaultSide === 'right' ? 'dockRight' : 'dockLeft') : 'float',
      floating ? `Dock portrait ${current.defaultSide}` : 'Float portrait',
    )
    setControl('smaller', 'smaller', 'Fit smaller')
    setControl('natural', null, 'Original size', '1x')
    setControl('available', 'available', 'Fit available')
    setControl('edit', 'edit', 'Edit portrait images')
    setControl('close', 'close', `Close ${lower} dock`)
    root.dataset.pinned = String(current.pinned)
    root.dataset.side = current.side
    root.dataset.hoverControls = String(current.hoverControls)
    root.style.setProperty('--lps-control-size', `${current.hoverControlSize}px`)
    root.style.setProperty('--lps-dock-opacity', String(current.opacity))
    root.style.setProperty('--lps-frame-opacity', `${Math.round(current.frameOpacity * 100)}%`)
    root.dataset.frame = current.frameOpacity <= 0 ? 'none' : current.frameOpacity < 1 ? 'faded' : 'shown'
  }

  const runAction = (action: string | null | undefined) => {
    const current = settings
    if (!current || !action) return
    switch (action) {
      case 'pin': options.onChange({ pinned: !current.pinned }); break
      case 'aspect': options.onChange({ aspectLocked: !current.aspectLocked }); break
      case 'side': setSide(current.side === 'floating' ? current.defaultSide : 'floating'); break
      case 'dock-left': setSide('left'); break
      case 'dock-right': setSide('right'); break
      case 'float': setSide('floating'); break
      case 'smaller': fit('smaller'); break
      case 'natural': fit('natural'); break
      case 'available': fit('available'); break
      case 'reset': resetLayout(); break
      case 'hover-controls': options.onChange({ hoverControls: !current.hoverControls }); break
      case 'docked-drag': options.onChange({ dockedDrag: current.dockedDrag === 'switch-side' ? 'keep-side' : 'switch-side' }); break
      case 'edit': options.onEdit(activeKey); break
      case 'close': options.onClose(); break
    }
  }

  const openMenu = async (event: MouseEvent) => {
    const show = ctx.ui?.showContextMenu
    const current = settings
    if (typeof show !== 'function' || !current) return
    event.preventDefault()
    event.stopPropagation()
    const result = await show.call(ctx.ui, {
      position: readPointer(event),
      items: [
        { key: 'natural', label: 'Restore original size' },
        { key: 'available', label: 'Fit to available space' },
        { key: 'aspect', label: current.aspectLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio', active: current.aspectLocked },
        { key: 'divider-layout', label: '', type: 'divider' },
        { key: 'reset', label: 'Reset position' },
        { key: 'dock-left', label: 'Dock left', active: current.side === 'left' },
        { key: 'dock-right', label: 'Dock right', active: current.side === 'right' },
        { key: 'float', label: 'Float / undock', active: current.side === 'floating' },
        { key: 'docked-drag', label: 'Dragging switches sides', active: current.dockedDrag === 'switch-side' },
        { key: 'divider-prefs', label: '', type: 'divider' },
        { key: 'pin', label: current.pinned ? 'Unpin portrait' : 'Pin portrait', active: current.pinned },
        { key: 'hover-controls', label: current.hoverControls ? 'Hide hover controls' : 'Show hover controls', active: current.hoverControls },
        { key: 'edit', label: 'Edit portrait images' },
        { key: 'divider-close', label: '', type: 'divider' },
        { key: 'close', label: `Close ${lower}` },
      ],
    }).catch(() => ({ selectedKey: null }))
    runAction(result.selectedKey)
  }

  // ---- pointer handling ---------------------------------------------------------
  /** A docked drag moves the portrait along its lane and, like the native dock, can move it to the other side. */
  const dropDocked = (x: number, y: number, origin: PortraitDockRect) => {
    const side = settings?.side ?? 'floating'
    let next: DockSide = side
    if (side !== 'floating' && settings?.dockedDrag === 'switch-side') {
      next = x + origin.width / 2 < viewport().width / 2 ? 'left' : 'right'
    }
    const placed = place({ ...origin, x, y }, next)
    apply(placed, next)
    options.onChange(next === side ? { rect: placed } : { side: next, rect: placed })
  }

  const onPointerDown = (event: PointerEvent) => {
    // A pinned dock stays put: a prevented press is ignored by the host float drag.
    if (settings?.pinned) {
      event.preventDefault()
      return
    }
    // Floating docks are moved by the host float widget; docked ones move themselves.
    if (host !== 'side' || event.button !== 0) return
    if ((event.target as Element | null)?.closest('button')) return
    event.preventDefault()
    const start = readPointer(event)
    const origin = { ...rect }
    const startX = place(origin, settings?.side ?? 'left').x
    let dx = 0
    let dy = 0
    const move = (next: PointerEvent) => {
      const point = readPointer(next)
      dx = point.x - start.x
      dy = point.y - start.y
      root.style.transform = `translate(${dx}px, ${dy}px)`
    }
    const up = () => {
      doc.removeEventListener('pointermove', move)
      doc.removeEventListener('pointerup', up)
      doc.removeEventListener('pointercancel', up)
      root.style.transform = ''
      if (dx !== 0 || dy !== 0) dropDocked(startX + dx, origin.y + dy, origin)
    }
    doc.addEventListener('pointermove', move)
    doc.addEventListener('pointerup', up)
    doc.addEventListener('pointercancel', up)
  }
  const onClick = (event: MouseEvent) => {
    const target = (event.target as Element | null)?.closest<HTMLElement>('[data-action], [data-member]')
    if (!target || !root.contains(target)) return
    event.stopPropagation()
    if (target.dataset.member) options.onEdit(target.dataset.member)
    else runAction(target.dataset.action)
  }
  const onContextMenu = (event: MouseEvent) => { void openMenu(event) }
  const onEnter = () => { hovered = true }
  const onLeave = () => { hovered = false }

  const onResizeStart = (event: PointerEvent) => {
    const direction = (event.currentTarget as HTMLElement | null)?.dataset.direction as ResizeDirection | undefined
    if (event.button !== 0 || !direction || settings?.pinned) return
    event.preventDefault()
    event.stopPropagation()
    const start = readPointer(event)
    const origin = { ...rect }
    const ratio = origin.width / Math.max(1, origin.height)
    const { maxWidth, maxHeight, minWidth, minHeight } = limits()
    const horizontal = direction.includes('e') || direction.includes('w')
    const move = (next: PointerEvent) => {
      const point = readPointer(next)
      const dx = point.x - start.x
      const dy = point.y - start.y
      let width = origin.width + (direction.includes('e') ? dx : direction.includes('w') ? -dx : 0)
      let height = origin.height + (direction.includes('s') ? dy : direction.includes('n') ? -dy : 0)
      if (settings?.aspectLocked) {
        if (horizontal) height = width / ratio
        else width = height * ratio
      }
      width = Math.round(Math.min(maxWidth, Math.max(minWidth, width)))
      height = Math.round(Math.min(maxHeight, Math.max(minHeight, height)))
      apply({
        x: direction.includes('w') ? origin.x + origin.width - width : origin.x,
        y: direction.includes('n') ? origin.y + origin.height - height : origin.y,
        width,
        height,
      })
    }
    const up = () => {
      doc.removeEventListener('pointermove', move)
      doc.removeEventListener('pointerup', up)
      doc.removeEventListener('pointercancel', up)
      if (rect.width !== origin.width || rect.height !== origin.height || rect.x !== origin.x || rect.y !== origin.y) commitRect(rect)
    }
    doc.addEventListener('pointermove', move)
    doc.addEventListener('pointerup', up)
    doc.addEventListener('pointercancel', up)
  }

  root.addEventListener('pointerdown', onPointerDown)
  root.addEventListener('click', onClick)
  root.addEventListener('contextmenu', onContextMenu)
  root.addEventListener('pointerenter', onEnter)
  root.addEventListener('pointerleave', onLeave)
  for (const element of handles) element.addEventListener('pointerdown', onResizeStart)
  // The lane reservation and lane height follow the window, like the native dock's observers.
  const onWindowResize = () => {
    // Re-fit from the saved rect, not the last fitted one, so a squeeze (DevTools opening)
    // undoes itself when the window grows back.
    if (shown && settings) apply(place(settings.rect, settings.side), settings.side)
  }
  globalThis.addEventListener?.('resize', onWindowResize)

  const stopDrag = handle.onDragEnd(pos => {
    let x = Math.round(pos.x)
    let y = Math.round(pos.y)
    if (settings?.snapToEdge && settings.side === 'floating') {
      const view = viewport()
      if (x < SNAP_DISTANCE) x = EDGE_GAP
      else if (x + rect.width > view.width - SNAP_DISTANCE) x = view.width - rect.width - EDGE_GAP
      if (y < SNAP_DISTANCE) y = EDGE_GAP
      else if (y + rect.height > view.height - SNAP_DISTANCE) y = view.height - rect.height - EDGE_GAP
    }
    // A docked portrait only floats on narrow screens; it still keeps or switches its side.
    if (settings && settings.side !== 'floating') dropDocked(x, y, rect)
    else commitRect({ ...rect, x, y })
  })

  // ---- members strip --------------------------------------------------------------
  const memberViews = new Map<string, { element: HTMLButtonElement; image: ReturnType<typeof createCrossfade> }>()
  const renderMembers = (tiles: readonly DockTile[], activeTileKey: string, show: boolean, fadeMs: number) => {
    strip.hidden = !show
    root.dataset.layout = show ? 'members' : 'speaker'
    if (!show) return
    const keep = new Set<string>()
    for (const tile of tiles) {
      keep.add(tile.key)
      let view = memberViews.get(tile.key)
      if (!view) {
        const element = doc.createElement('button')
        element.type = 'button'
        element.className = 'lps-dock__member'
        element.dataset.member = tile.key
        const image = createCrossfade(doc, 'lps-dock__member-image')
        element.append(image.element)
        view = { element, image }
        memberViews.set(tile.key, view)
      }
      view.element.dataset.active = String(tile.key === activeTileKey)
      view.element.title = `${tile.name}: edit portrait images`
      view.element.setAttribute('aria-label', view.element.title)
      view.image.set(tile.imageUrl, tile.name, fadeMs)
      strip.append(view.element)
    }
    for (const [key, view] of memberViews) {
      if (keep.has(key)) continue
      view.element.remove()
      memberViews.delete(key)
    }
  }

  return {
    render(state) {
      settings = state.settings
      const visible = state.visible && state.tiles.length > 0
      const opening = visible && !shown
      if (visible !== shown) {
        shown = visible
        if (!visible) {
          setHandleVisible(false)
          if (host === 'side') {
            root.remove()
            lane.remove()
          }
        }
      }
      if (!visible) return
      const active = state.tiles.find(tile => tile.active) ?? state.tiles[0]!
      activeKey = active.key
      activeUrl = active.imageUrl
      root.setAttribute('aria-label', `${active.name} portrait dock`)
      renderControls(state.settings)

      if (opening || state.openKey !== lastOpenKey) {
        lastOpenKey = state.openKey
        if (state.settings.openAtOriginalSize) pendingNaturalFit = true
        if (!state.settings.rememberSizePosition) {
          const side = state.settings.defaultSide
          const placed = place(options.defaultRect, side)
          const current = state.settings.rect
          if (placed.x !== current.x || placed.y !== current.y || placed.width !== current.width || placed.height !== current.height || side !== state.settings.side) {
            apply(placed, side)
            // The settings change re-renders this dock with the reset layout.
            options.onChange({ rect: placed, side, aspectLocked: state.settings.defaultAspectLock })
            return
          }
        }
      }

      apply(place(state.settings.rect, state.settings.side), state.settings.side)
      stage.set(active.imageUrl, active.name, state.crossfadeMs)
      renderMembers(state.tiles, active.key, state.tiles.length > 1 && state.layout === 'members', state.crossfadeMs)
      if (pendingNaturalFit && natural && loadedUrl === activeUrl) {
        pendingNaturalFit = false
        fit('natural')
      }
    },
    isHovered: () => hovered,
    destroy() {
      stopDrag()
      globalThis.removeEventListener?.('resize', onWindowResize)
      root.remove()
      lane.remove()
      root.removeEventListener('pointerdown', onPointerDown)
      root.removeEventListener('click', onClick)
      root.removeEventListener('contextmenu', onContextMenu)
      root.removeEventListener('pointerenter', onEnter)
      root.removeEventListener('pointerleave', onLeave)
      for (const element of handles) element.removeEventListener('pointerdown', onResizeStart)
      memberViews.clear()
      try { handle.destroy() } catch { /* host cleanup is best effort */ }
    },
  }
}
