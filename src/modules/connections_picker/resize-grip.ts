import type { ConnectionsPickerRect } from './types'

export interface ResizeGripOptions {
  readonly grip: HTMLElement
  /** The rect in layout px at the moment a drag starts. */
  readonly readRect: () => ConnectionsPickerRect
  /** Layout-px rect for a layout-px drag delta, already clamped to the variant bounds. */
  readonly resized: (start: ConnectionsPickerRect, dx: number, dy: number) => ConnectionsPickerRect
  /** Converts a rendered-px pointer delta to layout px. */
  readonly toLayoutPx: (renderedPx: number) => number
  /** Fired on every move so the host float follows the drag. */
  readonly onChange: (rect: ConnectionsPickerRect) => void
  /** Fired once on release with the final rect, for persistence. */
  readonly onCommit: (rect: ConnectionsPickerRect) => void
}

interface ActiveDrag {
  readonly pointerId: number | undefined
  readonly originX: number
  readonly originY: number
  readonly start: ConnectionsPickerRect
  latest: ConnectionsPickerRect
}

/**
 * Resizes a panel from its bottom-right grip. The host's own resize controller is not
 * used: the published type and the real host signature disagree on it. This drag uses
 * only `toLayoutPx` and the float's `setSize`, both verified against the host.
 */
export function attachResizeGrip(options: ResizeGripOptions): () => void {
  const grip = options.grip
  const doc = grip.ownerDocument
  let drag: ActiveDrag | undefined

  const stopTracking = (): void => {
    doc.removeEventListener('pointermove', onMove)
    doc.removeEventListener('pointerup', onUp)
    doc.removeEventListener('pointercancel', onCancel)
  }

  function onMove(event: PointerEvent): void {
    const current = drag
    if (!current || event.pointerId !== current.pointerId) return
    const { clientX, clientY } = event
    const next = options.resized(
      current.start,
      options.toLayoutPx(clientX - current.originX),
      options.toLayoutPx(clientY - current.originY),
    )
    current.latest = next
    options.onChange(next)
  }

  function onUp(event: PointerEvent): void {
    const current = drag
    if (!current || event.pointerId !== current.pointerId) return
    drag = undefined
    stopTracking()
    options.onCommit(current.latest)
  }

  function onCancel(event: PointerEvent): void {
    const current = drag
    if (!current || event.pointerId !== current.pointerId) return
    drag = undefined
    stopTracking()
  }

  const onDown = (event: PointerEvent): void => {
    if (event.button !== 0 || drag) return
    const { clientX, clientY, pointerId } = event
    const start = options.readRect()
    drag = { pointerId, originX: clientX, originY: clientY, start, latest: start }
    event.preventDefault()
    doc.addEventListener('pointermove', onMove)
    doc.addEventListener('pointerup', onUp)
    doc.addEventListener('pointercancel', onCancel)
  }

  grip.addEventListener('pointerdown', onDown)
  return () => {
    grip.removeEventListener('pointerdown', onDown)
    drag = undefined
    stopTracking()
  }
}
