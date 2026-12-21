import { buildSettingPath } from '../../shared/settings'
import { CORE_DEFAULT_SENTINELS, CORE_DESIGN_DEFAULT_IDS, CORE_SETTINGS_ROOT_VIEW } from './core-ids'
import { reorderWithinFiltered } from './models'
import { normalizeQuickToolbarSettings } from './settings-model'
import { suiteIconSize } from './suite-icons'

/**
 * Core's canonical blob is read-only for extensions, so Suite-authored edits
 * (order, hidden set, V1 position) live in this private overlay row.
 */
export const QUICK_TOOLBAR_SUITE_LAYOUT_KEY = buildSettingPath('quick_toolbar', 'suiteLayout')
export const QUICK_TOOLBAR_CORE_SETTINGS_KEY = 'quickToolbarSettings'

/** Core's label size bounds (quickToolbarDock.ts clampLabelSize). */
export const TOOLBAR_LABEL_SIZE_MIN = 9
export const TOOLBAR_LABEL_SIZE_MAX = 18
/** Core's default label size (the default of `v2LabelTextSize` and `labelTextSize`). */
const DEFAULT_LABEL_TEXT_SIZE = 11
/** Core's default V2 icon box (the default of `v2IconSize`). */
const DEFAULT_V2_ICON_SIZE = 28

export interface QuickToolbarSuiteLayout {
  readonly actionOrder?: readonly string[]
  readonly hiddenActionIds?: readonly string[]
  readonly rect?: { readonly x: number; readonly y: number }
}

export type QuickToolbarSuiteVariant = 'v1' | 'v2'

export interface QuickToolbarSuiteRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface QuickToolbarSuiteState {
  readonly enabled: boolean
  readonly variant: QuickToolbarSuiteVariant
  /** Core renders its own docked toolbar. The Suite does not stand down; it hides core's root while mounted. */
  readonly coreDocked: boolean
  readonly order: readonly string[]
  readonly hidden: readonly string[]
  readonly rect: QuickToolbarSuiteRect
  readonly orientation: 'horizontal' | 'vertical'
  readonly v1Labels: boolean
  readonly v2Labels: boolean
  readonly density: 'comfortable' | 'compact'
  /** Icon box in px: `v2IconSize` for V2, the V1 bar size otherwise. */
  readonly iconSize: number
  /** Label font size in px, clamped to core's 9 to 18 range. */
  readonly labelTextSize: number
  /** V2 stretches across the top dock width (core's `fillTopDockWidth`). */
  readonly fillTopDock: boolean
}

export type QuickToolbarLayoutChange =
  | { readonly type: 'visibility'; readonly key: string; readonly visible: boolean; readonly catalogKeys: readonly string[] }
  | { readonly type: 'move'; readonly key: string; readonly direction: 'up' | 'down'; readonly visibleIds: readonly string[]; readonly catalogKeys: readonly string[] }
  | { readonly type: 'rect'; readonly x: number; readonly y: number }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function idList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  return [...new Set(value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))]
}

/** Field-by-field validation; malformed fields are dropped, never coerced. */
export function normalizeSuiteLayout(value: unknown): QuickToolbarSuiteLayout | undefined {
  if (!isRecord(value)) return undefined
  const layout: { actionOrder?: string[]; hiddenActionIds?: string[]; rect?: { x: number; y: number } } = {}
  const actionOrder = idList(value.actionOrder)
  const hiddenActionIds = idList(value.hiddenActionIds)
  if (actionOrder) layout.actionOrder = actionOrder
  if (hiddenActionIds) layout.hiddenActionIds = hiddenActionIds
  if (isRecord(value.rect) && isFiniteNumber(value.rect.x) && isFiniteNumber(value.rect.y)) {
    layout.rect = { x: value.rect.x, y: value.rect.y }
  }
  return layout
}

function arraysEqual(values: readonly unknown[], expected: readonly string[]): boolean {
  return values.length === expected.length && values.every((value, index) => value === expected[index])
}

function uniqueIds(values: readonly unknown[]): string[] {
  return [...new Set(values.filter((value): value is string => typeof value === 'string' && value.trim().length > 0))]
}

/**
 * Core's stored-list rule. An empty list, or one equal to a list core shipped earlier,
 * means "never customised", so core shows its design defaults instead.
 */
function storedIdsOrDefaults(value: unknown): string[] {
  const raw: readonly unknown[] = Array.isArray(value) ? value : []
  if (raw.length === 0 || CORE_DEFAULT_SENTINELS.some(list => arraysEqual(raw, list))) return [...CORE_DESIGN_DEFAULT_IDS]
  return uniqueIds(raw)
}

/**
 * Core's visible and ordered ids, resolved from the canonical blob exactly as core does.
 * Order is `iconOrder` (falling back to `visibleTabIds` when that is not a list). Ids that are
 * visible but missing from the order are appended. Hidden is the ordered set minus the visible set.
 */
export function resolveCoreToolbarIds(source: Record<string, unknown>): { order: string[]; hidden: string[] } {
  const visible = storedIdsOrDefaults(source.visibleTabIds)
  const orderSource = Array.isArray(source.iconOrder) ? source.iconOrder : source.visibleTabIds
  const order = storedIdsOrDefaults(orderSource)
  const ordered = new Set(order)
  for (const id of visible) {
    if (ordered.has(id)) continue
    ordered.add(id)
    order.push(id)
  }
  const visibleSet = new Set(visible)
  return { order, hidden: order.filter(id => !visibleSet.has(id)) }
}

function positiveOr(value: unknown, fallback: number): number {
  return isFiniteNumber(value) && value > 0 ? value : fallback
}

/** Core's label clamp. A missing value takes the default, not the floor. */
export function clampLabelSize(value: unknown): number {
  const size = isFiniteNumber(value) ? value : DEFAULT_LABEL_TEXT_SIZE
  return Math.min(TOOLBAR_LABEL_SIZE_MAX, Math.max(TOOLBAR_LABEL_SIZE_MIN, size))
}

/**
 * Resolve the effective Suite toolbar state. The canonical core blob supplies
 * defaults (variant, placement, visible ids, order, orientation, sizes); the Suite
 * overlay wins only for the fields the Suite has actually edited.
 */
export function resolveQuickToolbarSuiteState(canonical: unknown, overlay?: QuickToolbarSuiteLayout): QuickToolbarSuiteState {
  const source: Record<string, unknown> = isRecord(canonical) ? canonical : {}
  const base = normalizeQuickToolbarSettings(source)
  const core = resolveCoreToolbarIds(source)
  const overlayRect = overlay?.rect
  const variant = base.variant
  return {
    enabled: base.enabled,
    variant,
    coreDocked: source.quickToolbarPlacement === 'chat_top_dock',
    order: overlay?.actionOrder ? [...overlay.actionOrder] : core.order,
    hidden: overlay?.hiddenActionIds ? [...overlay.hiddenActionIds] : core.hidden,
    rect: {
      x: overlayRect ? overlayRect.x : base.rect.x,
      y: overlayRect ? overlayRect.y : base.rect.y,
      width: base.rect.width,
      height: base.rect.height,
    },
    orientation: base.v1.orientation,
    v1Labels: base.v1.showLabels,
    v2Labels: source.v2LabelVisible !== false && source.v2IconOnly !== true,
    density: base.v2.density,
    iconSize: suiteIconSize(variant, positiveOr(source.v2IconSize, DEFAULT_V2_ICON_SIZE)),
    labelTextSize: clampLabelSize(variant === 'v2' ? source.v2LabelTextSize : source.labelTextSize),
    fillTopDock: variant === 'v2' && source.fillTopDockWidth !== false,
  }
}

/** The settings-root alias key, dropped while the settings:<view> action for the same view is visible. */
const SETTINGS_ROOT_KEY = 'settings'
const SETTINGS_VIEW_KEY = `settings:${CORE_SETTINGS_ROOT_VIEW}`

/**
 * Visible actions in persisted order. Ids the host does not provide are skipped, not dropped from the order.
 * As in core, the catalog-root Settings action is dropped when a settings action opens the same view.
 */
export function visibleActionKeys(state: QuickToolbarSuiteState, catalogKeys: readonly string[]): string[] {
  const known = new Set(catalogKeys)
  const hidden = new Set(state.hidden)
  const keys = state.order.filter(key => known.has(key) && !hidden.has(key))
  return keys.includes(SETTINGS_VIEW_KEY) ? keys.filter(key => key !== SETTINGS_ROOT_KEY) : keys
}

/** Customize listing order: known order first, then catalog ids the order has never seen. */
export function customizeActionKeys(state: QuickToolbarSuiteState, catalogKeys: readonly string[]): string[] {
  const known = state.order.filter(key => catalogKeys.includes(key))
  return [...known, ...catalogKeys.filter(key => !state.order.includes(key))]
}

/**
 * Apply one customize or drag change and return the overlay to persist.
 * Catalog ids the stored order has never seen are appended and marked hidden
 * first, so an action the user never ordered cannot appear by accident.
 * Ids the host does not currently provide keep their order slot.
 * A rect change writes only the rect and leaves the order and hidden fields to the canonical blob.
 */
export function applyQuickToolbarLayoutChange(
  state: QuickToolbarSuiteState,
  overlay: QuickToolbarSuiteLayout | undefined,
  change: QuickToolbarLayoutChange,
): QuickToolbarSuiteLayout {
  if (change.type === 'rect') {
    return { ...(overlay ?? {}), rect: { x: change.x, y: change.y } }
  }
  const missing = change.catalogKeys.filter(key => !state.order.includes(key))
  const order = [...state.order, ...missing]
  const hidden = new Set([...state.hidden, ...missing])
  if (change.type === 'visibility') {
    if (change.visible) hidden.delete(change.key)
    else hidden.add(change.key)
    return { ...(overlay ?? {}), actionOrder: order, hiddenActionIds: [...hidden] }
  }
  const moved = reorderWithinFiltered(order.map(id => ({ id })), change.visibleIds, change.key, change.direction)
  return { ...(overlay ?? {}), actionOrder: moved.map(item => item.id), hiddenActionIds: [...hidden] }
}
