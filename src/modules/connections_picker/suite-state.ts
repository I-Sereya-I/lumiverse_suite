import { buildSettingPath } from '../../shared/settings'
import { normalizeConnectionsPickerSettings, type ConnectionsPickerSettings } from './settings-model'
import { CONNECTIONS_PICKER_VARIANTS, type ConnectionPickerTag, type ConnectionsPickerRect, type ConnectionsPickerVariant } from './types'

/** Per-module renderer switch. `core` (default) keeps the host surface path; `suite` opts in. */
export const CONNECTIONS_PICKER_RENDERER_KEY = buildSettingPath('connections_picker', 'renderer')
/** Suite-owned picker state. The core `connectionsPickerSettings` blob is host-owned and read-only here. */
export const CONNECTIONS_PICKER_SUITE_STATE_KEY = buildSettingPath('connections_picker', 'suiteState')

export type ConnectionsPickerRenderer = 'suite' | 'core'

export function normalizeConnectionsPickerRenderer(value: unknown): ConnectionsPickerRenderer {
  return value === 'suite' ? 'suite' : 'core'
}

const MAX_RECENTS = 8

export interface ConnectionsPickerSuiteState {
  readonly version: 1
  readonly variant: ConnectionsPickerVariant
  /** Only variants the user has positioned or resized appear here; absent means "use defaults". */
  readonly variantRects: Readonly<Partial<Record<ConnectionsPickerVariant, ConnectionsPickerRect>>>
  readonly favoriteProfileIds: readonly string[]
  readonly recentProfileIds: readonly string[]
  /**
   * False until the user changes a favourite in the Suite. While false the favourites mirror core's
   * list, so a row written before the Suite owned them still shows the user's real favourites.
   */
  readonly favoritesEdited: boolean
  /** False until the Suite records a recent connection. While false the recents mirror core's list. */
  readonly recentsEdited: boolean
}

export interface ConnectionsPickerViewSettings {
  readonly variant: ConnectionsPickerVariant
  readonly variantRects: Readonly<Partial<Record<ConnectionsPickerVariant, ConnectionsPickerRect>>>
  readonly favoriteProfileIds: readonly string[]
  readonly recentProfileIds: readonly string[]
  readonly showFavorites: boolean
  readonly showRecents: boolean
  readonly showSearch: boolean
  readonly density: 'compact' | 'balanced' | 'spacious'
  readonly opacity: number
  readonly tags: readonly ConnectionPickerTag[]
  readonly visibleTagIds: readonly string[]
}

const isRect = (value: unknown): value is ConnectionsPickerRect => {
  if (typeof value !== 'object' || value === null) return false
  const rect = value as Record<string, unknown>
  return ['x', 'y', 'width', 'height'].every(key => typeof rect[key] === 'number' && Number.isFinite(rect[key] as number))
    && (rect.width as number) > 0
    && (rect.height as number) > 0
}

const uniqueStrings = (value: unknown, limit = Number.MAX_SAFE_INTEGER): string[] => Array.isArray(value)
  ? [...new Set(value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))].slice(0, limit)
  : []

export function createConnectionsPickerSuiteState(overrides: Partial<Omit<ConnectionsPickerSuiteState, 'version'>> = {}): ConnectionsPickerSuiteState {
  return {
    version: 1,
    variant: 'A',
    variantRects: {},
    favoriteProfileIds: [],
    recentProfileIds: [],
    favoritesEdited: false,
    recentsEdited: false,
    ...overrides,
  }
}

/** Validates a persisted suite state; unknown or malformed fields fall back to defaults. */
export function normalizeConnectionsPickerSuiteState(value: unknown): ConnectionsPickerSuiteState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return createConnectionsPickerSuiteState()
  const source = value as Record<string, unknown>
  const variant = CONNECTIONS_PICKER_VARIANTS.includes(source.variant as ConnectionsPickerVariant)
    ? source.variant as ConnectionsPickerVariant
    : 'A'
  const variantRects: Partial<Record<ConnectionsPickerVariant, ConnectionsPickerRect>> = {}
  if (typeof source.variantRects === 'object' && source.variantRects !== null) {
    const rects = source.variantRects as Record<string, unknown>
    for (const id of CONNECTIONS_PICKER_VARIANTS) {
      if (isRect(rects[id])) variantRects[id] = { ...(rects[id] as ConnectionsPickerRect) }
    }
  }
  // Rows written before the edit flags existed have no flag: the lists stay core-mirrored until the user edits them.
  return createConnectionsPickerSuiteState({
    variant,
    variantRects,
    favoriteProfileIds: uniqueStrings(source.favoriteProfileIds),
    recentProfileIds: uniqueStrings(source.recentProfileIds, MAX_RECENTS),
    favoritesEdited: source.favoritesEdited === true,
    recentsEdited: source.recentsEdited === true,
  })
}

/**
 * Seeds suite state from the host-owned core blob the first time the suite
 * runs. Legacy variant names are mapped, and the core rect is only carried over
 * when the core picker had already been positioned by the user.
 */
export function seedConnectionsPickerSuiteState(canonical: unknown): ConnectionsPickerSuiteState {
  const legacy: ConnectionsPickerSettings = normalizeConnectionsPickerSettings(canonical)
  const source = typeof canonical === 'object' && canonical !== null ? canonical as Record<string, unknown> : {}
  const rects: Partial<Record<ConnectionsPickerVariant, ConnectionsPickerRect>> = {}
  if (source.positionInitialized === true && isRect(source.rect)) rects[legacy.variant] = { ...legacy.variantRects[legacy.variant] }
  return createConnectionsPickerSuiteState({
    variant: legacy.variant,
    variantRects: rects,
    favoriteProfileIds: [...legacy.favoriteProfileIds],
    recentProfileIds: legacy.recentProfileIds.slice(0, MAX_RECENTS),
  })
}

/**
 * Core owns the favourite and recent lists until the Suite edits them. Each list that the Suite has
 * not edited follows core's current list; an edited list is the Suite's own and core no longer
 * touches it. Mirroring is in memory only: the stored row keeps the edited lists and the flags.
 */
export function mirrorCoreConnectionsPickerLists(
  state: ConnectionsPickerSuiteState,
  canonical: Pick<ConnectionsPickerSettings, 'favoriteProfileIds' | 'recentProfileIds'>,
): ConnectionsPickerSuiteState {
  return {
    ...state,
    favoriteProfileIds: state.favoritesEdited ? [...state.favoriteProfileIds] : uniqueStrings(canonical.favoriteProfileIds),
    recentProfileIds: state.recentsEdited
      ? [...state.recentProfileIds]
      : uniqueStrings(canonical.recentProfileIds, MAX_RECENTS),
  }
}

/** Merges suite-owned state with the host display preferences that the suite mirrors read-only. */
export function composeConnectionsPickerViewSettings(
  state: ConnectionsPickerSuiteState,
  canonical: ConnectionsPickerSettings,
): ConnectionsPickerViewSettings {
  return {
    variant: state.variant,
    variantRects: { ...state.variantRects },
    favoriteProfileIds: [...state.favoriteProfileIds],
    recentProfileIds: [...state.recentProfileIds],
    showFavorites: canonical.showFavorites,
    showRecents: canonical.showRecents,
    showSearch: canonical.showSearch,
    density: canonical.density,
    opacity: canonical.opacity,
    tags: canonical.tags.map(tag => ({ ...tag })),
    visibleTagIds: [...canonical.visibleTagIds],
  }
}
