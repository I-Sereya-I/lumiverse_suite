import type { PortraitDockMode, PortraitDockRect, PortraitDockSettings } from './types'

/**
 * Pure layout math for the Suite-owned portrait dock. Ported from core
 * `PortraitDock.tsx` and `lib/rotatedRectMath.ts`; every value here is in
 * layout px (the `--lumiverse-ui-scale` space), never rendered px.
 */

export interface PortraitViewport {
  readonly width: number
  readonly height: number
}

export interface PortraitBounds {
  readonly minWidth: number
  readonly minHeight: number
  readonly maxWidth: number
  readonly maxHeight: number
}

export interface PortraitSize {
  readonly width: number
  readonly height: number
}

export interface PortraitNaturalSize {
  readonly width: number
  readonly height: number
}

export type PortraitFitMode = 'available' | 'natural' | 'smaller'
export type PortraitDockSide = 'left' | 'right'
export type PortraitResizeHandle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

export const PORTRAIT_VIEWPORT_PAD = 12
export const PORTRAIT_CHAT_GAP = -20
export const PORTRAIT_SMALLER_SCALE = 0.72
export const PORTRAIT_DEFAULT_RATIO = 1
export const PORTRAIT_SNAP_THRESHOLD = 12
export const PORTRAIT_DEFAULT_RECT: PortraitDockRect = { x: 0, y: 0, width: 360, height: 520 }

function finite(value: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function resolvePortraitRatio(natural: PortraitNaturalSize | null | undefined): number {
  if (!natural || !(natural.height > 0)) return PORTRAIT_DEFAULT_RATIO
  const ratio = natural.width / natural.height
  return Number.isFinite(ratio) && ratio > 0 ? ratio : PORTRAIT_DEFAULT_RATIO
}

/**
 * Bounds for the dock in layout px. An unknown viewport (0) keeps the raw
 * settings bounds instead of collapsing them to a negative window.
 */
export function portraitBounds(
  settings: Pick<PortraitDockSettings, 'minWidth' | 'minHeight' | 'maxWidth' | 'maxHeight'>,
  viewport: PortraitViewport,
): PortraitBounds {
  const pad = PORTRAIT_VIEWPORT_PAD * 2
  const usableWidth = viewport.width > 0 ? viewport.width - pad : Number.POSITIVE_INFINITY
  const usableHeight = viewport.height > 0 ? viewport.height - pad : Number.POSITIVE_INFINITY
  return {
    minWidth: Math.min(settings.minWidth, usableWidth),
    minHeight: Math.min(settings.minHeight, usableHeight),
    maxWidth: Math.max(settings.minWidth, Math.min(settings.maxWidth, usableWidth)),
    maxHeight: Math.max(settings.minHeight, Math.min(settings.maxHeight, usableHeight)),
  }
}

/** Keeps a rect inside the viewport and inside the min/max size bounds. */
export function clampPortraitRect(
  rect: PortraitDockRect,
  bounds: PortraitBounds,
  viewport: PortraitViewport,
): PortraitDockRect {
  const vw = Math.max(1, finite(viewport.width, 1))
  const vh = Math.max(1, finite(viewport.height, 1))
  const minW = Math.min(Math.max(0, finite(bounds.minWidth, 0)), vw)
  const minH = Math.min(Math.max(0, finite(bounds.minHeight, 0)), vh)
  const maxW = Math.min(Math.max(minW, finite(bounds.maxWidth, vw)), vw)
  const maxH = Math.min(Math.max(minH, finite(bounds.maxHeight, vh)), vh)
  const width = clampNumber(finite(rect.width, minW), minW, maxW)
  const height = clampNumber(finite(rect.height, minH), minH, maxH)
  return {
    x: clampNumber(finite(rect.x, 0), 0, Math.max(0, vw - width)),
    y: clampNumber(finite(rect.y, 0), 0, Math.max(0, vh - height)),
    width,
    height,
  }
}

/** Snaps a floating rect flush to any viewport edge it is within `threshold` of. */
export function snapPortraitRectToEdges(
  rect: PortraitDockRect,
  viewport: PortraitViewport,
  threshold = PORTRAIT_SNAP_THRESHOLD,
): PortraitDockRect {
  const maxX = Math.max(0, viewport.width - rect.width)
  const maxY = Math.max(0, viewport.height - rect.height)
  let { x, y } = rect
  if (x <= threshold) x = 0
  else if (maxX - x <= threshold) x = maxX
  if (y <= threshold) y = 0
  else if (maxY - y <= threshold) y = maxY
  return { ...rect, x, y }
}

/** Fit a portrait to the viewport, natural size, or 72% of either. Port of core `fitPortraitSize`. */
export function fitPortraitSize(
  ratio: number,
  bounds: PortraitBounds,
  mode: PortraitFitMode,
  natural: PortraitNaturalSize | null,
): PortraitSize {
  const useNatural = mode === 'natural' && natural !== null
  const targetWidth = useNatural ? natural.width : bounds.maxWidth
  const targetHeight = useNatural ? natural.height : bounds.maxHeight
  let width = Math.min(bounds.maxWidth, targetWidth)
  let height = Math.round(width / ratio)

  if (height > Math.min(bounds.maxHeight, targetHeight)) {
    height = Math.min(bounds.maxHeight, targetHeight)
    width = Math.round(height * ratio)
  }

  if (mode === 'smaller') {
    width = Math.round(width * PORTRAIT_SMALLER_SCALE)
    height = Math.round(height * PORTRAIT_SMALLER_SCALE)
  }

  const minScale = Math.max(bounds.minWidth / Math.max(1, width), bounds.minHeight / Math.max(1, height), 1)
  width = Math.round(width * minScale)
  height = Math.round(height * minScale)

  const maxScale = Math.min(bounds.maxWidth / Math.max(1, width), bounds.maxHeight / Math.max(1, height), 1)
  width = Math.round(width * maxScale)
  height = Math.round(height * maxScale)

  return {
    width: Math.max(bounds.minWidth, Math.min(bounds.maxWidth, width)),
    height: Math.max(bounds.minHeight, Math.min(bounds.maxHeight, height)),
  }
}

/** Docked portraits take the viewport bottom edge minus padding. */
export function portraitBottomY(height: number, viewportHeight: number): number {
  return Math.max(PORTRAIT_VIEWPORT_PAD, viewportHeight - height - PORTRAIT_VIEWPORT_PAD)
}

export function placePortraitRect(
  size: PortraitSize,
  side: PortraitDockSide,
  viewport: PortraitViewport,
): PortraitDockRect {
  const x = side === 'left'
    ? PORTRAIT_VIEWPORT_PAD
    : Math.max(PORTRAIT_VIEWPORT_PAD, viewport.width - size.width - PORTRAIT_VIEWPORT_PAD)
  return { x, y: portraitBottomY(size.height, viewport.height), width: size.width, height: size.height }
}

/** Anchor a docked portrait to its side, keeping the saved lane (`y`) when given. */
export function placeDockedPortraitRect(
  size: PortraitSize,
  side: PortraitDockSide,
  bounds: PortraitBounds,
  viewport: PortraitViewport,
  y?: number,
): PortraitDockRect {
  const anchored = placePortraitRect(size, side, viewport)
  return clampPortraitRect({ ...anchored, ...(y === undefined ? {} : { y }) }, bounds, viewport)
}

export function isDefaultPortraitRect(rect: PortraitDockRect): boolean {
  return rect.x === PORTRAIT_DEFAULT_RECT.x
    && rect.y === PORTRAIT_DEFAULT_RECT.y
    && rect.width === PORTRAIT_DEFAULT_RECT.width
    && rect.height === PORTRAIT_DEFAULT_RECT.height
}

/**
 * First paint after reload: an untouched default rect takes the fitted size,
 * a user-sized rect keeps its saved size, and both are re-anchored to the side.
 */
export function resolveDockedPortraitImageRect(
  fitSize: PortraitSize,
  savedRect: PortraitDockRect,
  side: PortraitDockSide,
  bounds: PortraitBounds,
  viewport: PortraitViewport,
): PortraitDockRect {
  const size = isDefaultPortraitRect(savedRect) ? fitSize : savedRect
  return placeDockedPortraitRect(size, side, bounds, viewport, savedRect.y)
}

/** Core `MOBILE_VIEWPORT_BREAKPOINT` (`frontend/src/lib/mobile.ts`). */
export const PORTRAIT_MOBILE_MAX_WIDTH = 600

/** Core `isMobileViewportOrDevice`: a coarse primary pointer or a narrow layout viewport. Unknown widths are not mobile. */
export function isMobilePortraitViewport(viewport: PortraitViewport, coarsePointer: boolean): boolean {
  return coarsePointer || (viewport.width > 0 && viewport.width <= PORTRAIT_MOBILE_MAX_WIDTH)
}

/**
 * First-paint size, port of core's image-load fit: the natural size when the dock opens at
 * original size, otherwise the available size. Before the natural size is known, the saved
 * rect is clamped to bounds, so an unloaded image never fills the viewport.
 */
export function resolvePortraitFitSize(
  settings: Pick<PortraitDockSettings, 'openAtOriginalSize' | 'rect'>,
  bounds: PortraitBounds,
  natural: PortraitNaturalSize | null,
): PortraitSize {
  if (!natural) {
    return {
      width: clampNumber(finite(settings.rect.width, bounds.minWidth), bounds.minWidth, bounds.maxWidth),
      height: clampNumber(finite(settings.rect.height, bounds.minHeight), bounds.minHeight, bounds.maxHeight),
    }
  }
  return fitPortraitSize(
    resolvePortraitRatio(natural),
    bounds,
    settings.openAtOriginalSize ? 'natural' : 'available',
    natural,
  )
}

/**
 * Narrow-viewport and floating first paint, port of core's non-docked branch. A user-sized rect
 * keeps its saved position; an untouched rect takes the fitted size anchored to the default side.
 * Always clamped to the viewport and the min/max bounds.
 */
export function resolveBodyPortraitRect(
  settings: Pick<PortraitDockSettings, 'minWidth' | 'minHeight' | 'maxWidth' | 'maxHeight' | 'rect' | 'rememberSizePosition' | 'defaultDockSide'>,
  fitSize: PortraitSize,
  viewport: PortraitViewport,
): PortraitDockRect {
  const bounds = portraitBounds(settings, viewport)
  if (settings.rememberSizePosition && !isDefaultPortraitRect(settings.rect)) {
    return clampPortraitRect(settings.rect, bounds, viewport)
  }
  return clampPortraitRect(placePortraitRect(fitSize, settings.defaultDockSide, viewport), bounds, viewport)
}

/** Port of core `getPortraitLayoutReclaim`: how far the chat column must pull under a docked portrait. */
export function getPortraitLayoutReclaim(
  bodyWidth: number,
  chatContentWidth: number,
  portraitWidth: number,
): number {
  const contentWidth = Math.min(bodyWidth, chatContentWidth)
  const naturalGutter = Math.max(0, (bodyWidth - contentWidth) / 2)
  const reservedWidth = Math.min(
    portraitWidth,
    Math.max(0, 2 * (portraitWidth + PORTRAIT_CHAT_GAP - naturalGutter)),
  )
  return Math.max(0, portraitWidth - reservedWidth)
}

/** The negative margin always lands on the dock's inner side. */
export function resolveDockReclaimStyle(
  side: PortraitDockSettings['dockSide'],
  reclaim: number,
): { readonly order?: number; readonly marginLeft?: number; readonly marginRight?: number } {
  const inset = -Math.max(0, reclaim)
  if (side === 'left') return { order: -1, marginRight: inset }
  if (side === 'right') return { marginLeft: inset }
  return {}
}

/** A docked drag transfers sides when the portrait crosses the viewport midpoint. */
export function resolveDockSideForRect(
  rect: { readonly x: number; readonly width: number },
  viewport: { readonly width: number },
): PortraitDockSide {
  return rect.x + rect.width / 2 < viewport.width / 2 ? 'left' : 'right'
}

/** A user close suppresses same-chat auto-open until the chat changes. */
export function shouldAutoOpenPortraitForChat(
  activeChatId: string | null,
  closedChatId: string | null,
  open: boolean,
): boolean {
  return Boolean(activeChatId) && (open || closedChatId !== activeChatId)
}

/** A floating rect clamped into the viewport and, when enabled, snapped to its edges. */
export function resolveFloatingPortraitRect(
  rect: PortraitDockRect,
  settings: Pick<PortraitDockSettings, 'minWidth' | 'minHeight' | 'maxWidth' | 'maxHeight' | 'snapToEdge'>,
  viewport: PortraitViewport,
): PortraitDockRect {
  const clamped = clampPortraitRect(rect, portraitBounds(settings, viewport), viewport)
  return settings.snapToEdge ? snapPortraitRectToEdges(clamped, viewport) : clamped
}

export function modeForDockSide(side: PortraitDockSide): PortraitDockMode {
  return side === 'left' ? 'side-left' : 'side-right'
}

/**
 * Resizes from one handle by a layout-px delta. Port of core
 * `resizeRectFromHandle`; `aspectRatio > 0` locks width:height.
 */
export function resizePortraitRect(
  start: PortraitDockRect,
  handle: PortraitResizeHandle,
  dx: number,
  dy: number,
  bounds: PortraitBounds,
  aspectRatio = 0,
): PortraitDockRect {
  const west = handle.includes('w')
  const east = handle.includes('e')
  const north = handle.includes('n')
  const south = handle.includes('s')
  const widthDelta = west ? -dx : east ? dx : 0
  const heightDelta = north ? -dy : south ? dy : 0
  const minW = Math.max(0, bounds.minWidth)
  const minH = Math.max(0, bounds.minHeight)
  const maxW = Math.max(minW, bounds.maxWidth)
  const maxH = Math.max(minH, bounds.maxHeight)
  const ratio = aspectRatio > 0 ? aspectRatio : 0

  let width = clampNumber(start.width + widthDelta, minW, maxW)
  let height = clampNumber(start.height + heightDelta, minH, maxH)
  if (ratio > 0 && (widthDelta || heightDelta)) {
    if (widthDelta) {
      height = clampNumber(width / ratio, minH, maxH)
      width = clampNumber(height * ratio, minW, maxW)
    } else {
      width = clampNumber(height * ratio, minW, maxW)
      height = clampNumber(width / ratio, minH, maxH)
    }
  }

  let x = west ? start.x + start.width - width : start.x
  let y = north ? start.y + start.height - height : start.y
  if (ratio > 0 && widthDelta && !heightDelta) y = start.y + (start.height - height) / 2
  if (ratio > 0 && heightDelta && !widthDelta) x = start.x + (start.width - width) / 2
  return { x, y, width, height }
}
