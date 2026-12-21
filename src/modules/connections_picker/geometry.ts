import type { ConnectionsPickerRect, ConnectionsPickerVariant } from './types'

export interface ConnectionsPickerBounds {
  readonly minWidth: number
  readonly minHeight: number
  readonly maxWidth?: number
  readonly maxHeight?: number
}

export interface ConnectionsPickerViewport {
  readonly width: number
  readonly height: number
}

/**
 * The element the compact variant hangs off, in layout px. `height` is optional so
 * callers that only know the top edge still get the above-the-anchor placement.
 */
export interface ConnectionsPickerAnchor {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height?: number
}

/** Per-variant size bounds, mirrored from core's PICKER_BOUNDS. */
export const CONNECTIONS_PICKER_BOUNDS: Readonly<Record<ConnectionsPickerVariant, ConnectionsPickerBounds>> = Object.freeze({
  A: { minWidth: 360, minHeight: 220, maxHeight: 380 },
  B: { minWidth: 680, minHeight: 480 },
  C: { minWidth: 820, minHeight: 520 },
})

/** Starting geometry for each variant before the user has moved or resized it. */
export const CONNECTIONS_PICKER_DEFAULT_RECTS: Readonly<Record<ConnectionsPickerVariant, ConnectionsPickerRect>> = Object.freeze({
  A: { x: 0, y: 0, width: 520, height: 360 },
  B: { x: 0, y: 0, width: 860, height: 560 },
  C: { x: 0, y: 0, width: 1120, height: 680 },
})

/**
 * Fits a rect inside the viewport and its variant bounds. `center` ignores the
 * stored position and centres the rect, used for a variant's first open.
 * Port of core `resolveConnectionsPickerRect`.
 */
export function fitVariantRect(
  rect: ConnectionsPickerRect,
  variant: ConnectionsPickerVariant,
  viewport: ConnectionsPickerViewport,
  center: boolean,
): ConnectionsPickerRect {
  const bounds = CONNECTIONS_PICKER_BOUNDS[variant]
  const maxWidth = Math.min(bounds.maxWidth ?? viewport.width, viewport.width)
  const maxHeight = Math.min(bounds.maxHeight ?? viewport.height, viewport.height)
  const width = Math.min(Math.max(rect.width, bounds.minWidth), Math.max(0, maxWidth))
  const height = Math.min(Math.max(rect.height, bounds.minHeight), Math.max(0, maxHeight))
  const x = center
    ? Math.max(0, Math.round((viewport.width - width) / 2))
    : Math.min(Math.max(rect.x, 0), Math.max(0, viewport.width - width))
  const y = center
    ? Math.max(0, Math.round((viewport.height - height) / 2))
    : Math.min(Math.max(rect.y, 0), Math.max(0, viewport.height - height))
  return { x, y, width, height }
}

/**
 * Places the compact variant above its anchor, matching the anchor's width and
 * centring on it. Port of core `resolveAnchoredConnectionsPickerRect`. When there
 * is no room above and the anchor's height is known, the panel drops below the
 * anchor instead; with no room either way it clamps to the top edge like core.
 */
export function anchorVariantRect(
  rect: ConnectionsPickerRect,
  viewport: ConnectionsPickerViewport,
  anchor: ConnectionsPickerAnchor,
): ConnectionsPickerRect {
  const clamped = fitVariantRect({ ...rect, width: anchor.width }, 'A', viewport, false)
  const x = Math.min(
    Math.max(0, Math.round(anchor.left + (anchor.width - clamped.width) / 2)),
    Math.max(0, viewport.width - clamped.width),
  )
  const above = Math.round(anchor.top - clamped.height)
  const below = Math.round(anchor.top + (anchor.height ?? 0))
  const fitsBelow = anchor.height !== undefined && below + clamped.height <= viewport.height
  const y = above < 0 && fitsBelow
    ? below
    : Math.min(Math.max(0, above), Math.max(0, viewport.height - clamped.height))
  return { ...clamped, x, y }
}

/** Resolves the rect a variant should open with. */
export function resolveOpenRect(input: {
  readonly variant: ConnectionsPickerVariant
  readonly remembered: ConnectionsPickerRect | undefined
  readonly viewport: ConnectionsPickerViewport
  readonly anchor: ConnectionsPickerAnchor | undefined
}): ConnectionsPickerRect {
  const base = input.remembered ?? CONNECTIONS_PICKER_DEFAULT_RECTS[input.variant]
  if (input.variant === 'A' && input.anchor) return anchorVariantRect(base, input.viewport, input.anchor)
  return fitVariantRect(base, input.variant, input.viewport, input.remembered === undefined)
}

/**
 * Resizes a panel from its bottom-right corner by a layout-px delta. Width and height are
 * clamped to the variant bounds and to the space left in the viewport from the origin.
 */
export function resizeVariantRect(
  start: ConnectionsPickerRect,
  dx: number,
  dy: number,
  variant: ConnectionsPickerVariant,
  viewport: ConnectionsPickerViewport,
): ConnectionsPickerRect {
  const bounds = CONNECTIONS_PICKER_BOUNDS[variant]
  const maxWidth = Math.min(bounds.maxWidth ?? Number.POSITIVE_INFINITY, Math.max(bounds.minWidth, viewport.width - start.x))
  const maxHeight = Math.min(bounds.maxHeight ?? Number.POSITIVE_INFINITY, Math.max(bounds.minHeight, viewport.height - start.y))
  const width = Math.min(Math.max(Math.round(start.width + dx), bounds.minWidth), maxWidth)
  const height = Math.min(Math.max(Math.round(start.height + dy), bounds.minHeight), maxHeight)
  return { x: start.x, y: start.y, width, height }
}

export function sameRect(left: ConnectionsPickerRect | undefined, right: ConnectionsPickerRect | undefined): boolean {
  return left !== undefined
    && right !== undefined
    && left.x === right.x
    && left.y === right.y
    && left.width === right.width
    && left.height === right.height
}
