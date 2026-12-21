import type { SuiteHostContext } from '../../suite'
import type { PortraitDockRect } from './types'

export interface DockTile {
  readonly key: string
  readonly name: string
  readonly imageUrl: string | null
  readonly active: boolean
}

export type PointerReader = (event: { readonly clientX: number; readonly clientY: number }) => { x: number; y: number }

/** Pointer coords in layout px, so drags and menus stay aligned under UI zoom. */
export function createPointerReader(ctx: SuiteHostContext): PointerReader {
  const toLayoutPx = (value: number): number => {
    try {
      const converted = ctx.ui?.geometry?.toLayoutPx(value)
      return typeof converted === 'number' && Number.isFinite(converted) ? converted : value
    } catch {
      return value
    }
  }
  return event => {
    const { clientX, clientY } = event
    return { x: toLayoutPx(clientX), y: toLayoutPx(clientY) }
  }
}

export interface FloatHandle {
  readonly root: HTMLElement
  moveTo(x: number, y: number): void
  getPosition(): { x: number; y: number }
  setSize(width: number, height: number): void
  setVisible(visible: boolean): void
  destroy(): void
  onDragEnd(handler: (pos: { x: number; y: number }) => void): () => void
}

/** Body-mounted fallback for hosts without float widgets; drags by its surface. */
function createFallbackHandle(doc: Document, rect: PortraitDockRect, readPointer: PointerReader): FloatHandle {
  const root = doc.createElement('div')
  root.style.position = 'fixed'
  root.style.zIndex = '10850'
  let pos = { x: rect.x, y: rect.y }
  const dragEnd = new Set<(pos: { x: number; y: number }) => void>()
  const place = () => { root.style.left = `${pos.x}px`; root.style.top = `${pos.y}px` }
  place()
  root.addEventListener('pointerdown', event => {
    const target = event.target as Element | null
    if (event.button !== 0 || target?.closest('button, input, [data-spindle-float-resize-handle]')) return
    const start = readPointer(event)
    const origin = { ...pos }
    const move = (next: PointerEvent) => {
      const point = readPointer(next)
      pos = { x: origin.x + point.x - start.x, y: origin.y + point.y - start.y }
      place()
    }
    const up = () => {
      doc.removeEventListener('pointermove', move)
      doc.removeEventListener('pointerup', up)
      if (pos.x !== origin.x || pos.y !== origin.y) for (const handler of dragEnd) handler({ ...pos })
    }
    doc.addEventListener('pointermove', move)
    doc.addEventListener('pointerup', up)
  })
  doc.body.append(root)
  return {
    root,
    moveTo(x, y) { pos = { x, y }; place() },
    getPosition: () => ({ ...pos }),
    setSize(width, height) { root.style.width = `${width}px`; root.style.height = `${height}px` },
    setVisible(visible) { root.hidden = !visible },
    destroy() { dragEnd.clear(); root.remove() },
    onDragEnd(handler) { dragEnd.add(handler); return () => dragEnd.delete(handler) },
  }
}

export function createHandle(ctx: SuiteHostContext, doc: Document, rect: PortraitDockRect, label: string, readPointer: PointerReader, snapToEdge = true): FloatHandle {
  const create = ctx.ui?.createFloatWidget
  if (typeof create === 'function') {
    try {
      return create.call(ctx.ui, {
        width: rect.width,
        height: rect.height,
        initialPosition: { x: rect.x, y: rect.y },
        snapToEdge,
        chromeless: true,
        tooltip: label,
      }) as FloatHandle
    } catch {
      // Missing ui_panels grant: fall back to an extension-owned fixed layer.
    }
  }
  return createFallbackHandle(doc, rect, readPointer)
}

/** Two stacked layers so a new image fades in over the previous one once loaded. */
export function createCrossfade(doc: Document, className: string, onShown?: (image: HTMLImageElement, url: string) => void) {
  const wrap = doc.createElement('div')
  wrap.className = className
  const layers = [doc.createElement('img'), doc.createElement('img')]
  for (const layer of layers) {
    layer.className = 'lps-dock__layer'
    layer.alt = ''
    layer.draggable = false
    layer.decoding = 'async'
    wrap.append(layer)
  }
  const placeholder = doc.createElement('div')
  placeholder.className = 'lps-dock__placeholder'
  wrap.append(placeholder)
  let front = 0
  let current: string | null = null
  let token = 0
  return {
    element: wrap,
    set(url: string | null, name: string, fadeMs: number) {
      placeholder.textContent = name ? name.slice(0, 1).toUpperCase() : '?'
      placeholder.hidden = Boolean(url)
      wrap.style.setProperty('--lps-fade', `${fadeMs}ms`)
      if (url === current) return
      current = url
      const ticket = ++token
      if (!url) {
        for (const layer of layers) { layer.removeAttribute('src'); layer.dataset.visible = 'false' }
        return
      }
      const back = layers[1 - front]!
      const shown = layers[front]!
      back.alt = name
      back.onload = () => {
        if (ticket !== token) return
        back.dataset.visible = 'true'
        shown.dataset.visible = 'false'
        front = 1 - front
        onShown?.(back, url)
      }
      back.onerror = () => {
        if (ticket !== token) return
        placeholder.hidden = false
      }
      back.src = url
    },
  }
}
