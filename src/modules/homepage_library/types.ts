import { buildSettingPath } from '../../shared/settings'
import type {
  CharacterDisplayDensity,
  CharacterDisplayFilterTab,
  CharacterDisplayFooterMode,
  CharacterDisplayViewMode,
} from '../character_display/types'

export const HOMEPAGE_LIBRARY_MODULE_ID = 'homepage_library' as const

/** Private suite setting blob for the composed homepage library. */
export const HOMEPAGE_LIBRARY_SETTINGS_KEY = buildSettingPath(
  HOMEPAGE_LIBRARY_MODULE_ID,
  'homepageLibrarySettings',
)

/** Convenience path for callers that expose the module enable field directly. */
export const HOMEPAGE_LIBRARY_ENABLED_KEY = buildSettingPath(
  HOMEPAGE_LIBRARY_MODULE_ID,
  'enabled',
)

/** Private row selecting the renderer. Absent or unknown values mean `suite`. */
export const HOMEPAGE_LIBRARY_RENDERER_KEY = buildSettingPath(
  HOMEPAGE_LIBRARY_MODULE_ID,
  'renderer',
)

/**
 * Private row for panel state the Suite owns: width, image height, pin and last
 * selection. The canonical core blob is read-only to the Suite, so these writes
 * land here instead.
 */
export const HOMEPAGE_LIBRARY_PANEL_STATE_KEY = buildSettingPath(
  HOMEPAGE_LIBRARY_MODULE_ID,
  'panelState',
)

export type HomepageLibraryRenderer = 'suite' | 'core'

export function normalizeHomepageLibraryRenderer(value: unknown): HomepageLibraryRenderer {
  return value === 'suite' ? 'suite' : 'core'
}

export type HomepageLibraryScope = 'mine' | 'shared'

/** Core's homepage metadata options. Description, lorebooks and last chat are kept. */
export type HomepageLibraryMetadata = 'creator' | 'tags' | 'description' | 'lorebooks' | 'lastChat'

/** Core's homepage sort fields. `most_chats` is kept, unlike the character_display model. */
export type HomepageLibrarySortField = 'name' | 'recent' | 'most_chats' | 'created' | 'shuffle'

export interface HomepageLibrarySettings {
  readonly enabled: boolean
  readonly thumbnailWidth: number
  readonly thumbnailHeight: number
  readonly density: CharacterDisplayDensity
  readonly footerMode: CharacterDisplayFooterMode
  readonly visibleMetadata: readonly HomepageLibraryMetadata[]
  readonly tagRows: number
  readonly viewMode: CharacterDisplayViewMode
  readonly defaultSort: HomepageLibrarySortField
  readonly defaultFilter: CharacterDisplayFilterTab
  readonly maxVisibleTags: number
  readonly showNameBackground: boolean
  readonly panelWidth: number
  readonly panelImageHeight: number
  readonly panelPinned: boolean
  readonly lastSelectedCharacterId: string | null
}

/** Panel fields the Suite writes for itself. Every field is optional until the user changes it. */
export interface HomepagePanelState {
  readonly panelWidth?: number
  readonly panelImageHeight?: number
  readonly panelPinned?: boolean
  readonly lastSelectedCharacterId?: string | null
}

export interface HomepageLibrarySelection {
  readonly characterId: string | null
  readonly scope?: HomepageLibraryScope
  readonly surface?: 'homepage'
  readonly characterName?: string
}

export interface HomepageLibrarySelectionChangedPayload {
  readonly characterId: string | null
  readonly scope?: HomepageLibraryScope
  readonly surface: 'homepage'
}

export interface HomepageLibraryPreviewPayload {
  readonly characterId: string
  readonly scope?: HomepageLibraryScope
  readonly surface: 'homepage'
}

export interface HomepageLibraryPreviewClosedPayload {
  readonly characterId: string | null
  readonly surface: 'homepage'
}

export interface HomepageLibraryBusPayloads {
  readonly 'homepage-library/selection-changed': HomepageLibrarySelectionChangedPayload
  readonly 'homepage-library/open-preview': HomepageLibraryPreviewPayload
  readonly 'homepage-library/preview-closed': HomepageLibraryPreviewClosedPayload
}

const DEFAULT_VISIBLE_METADATA: readonly HomepageLibraryMetadata[] = Object.freeze(['creator', 'tags'])

export const DEFAULT_HOMEPAGE_LIBRARY_SETTINGS: Readonly<HomepageLibrarySettings> = Object.freeze({
  enabled: true,
  thumbnailWidth: 170,
  thumbnailHeight: 226,
  density: 'compact',
  footerMode: 'balanced',
  visibleMetadata: DEFAULT_VISIBLE_METADATA,
  tagRows: 1,
  viewMode: 'grid',
  defaultSort: 'recent',
  defaultFilter: 'characters',
  maxVisibleTags: 6,
  showNameBackground: false,
  panelWidth: 420,
  panelImageHeight: 320,
  panelPinned: true,
  lastSelectedCharacterId: null,
})

const SCOPE_VALUES = new Set<HomepageLibraryScope>(['mine', 'shared'])
const METADATA_VALUES = new Set<HomepageLibraryMetadata>(['creator', 'tags', 'description', 'lorebooks', 'lastChat'])
const SORT_VALUES = new Set<HomepageLibrarySortField>(['name', 'recent', 'most_chats', 'created', 'shuffle'])
const FILTER_VALUES = new Set<CharacterDisplayFilterTab>(['characters', 'favorites', 'groups'])
const DENSITY_VALUES = new Set<CharacterDisplayDensity>(['compact', 'balanced', 'large', 'custom'])
const FOOTER_VALUES = new Set<CharacterDisplayFooterMode>(['compact', 'balanced', 'spacious'])
const VIEW_VALUES = new Set<CharacterDisplayViewMode>(['grid', 'single', 'list'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function integer(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function enumValue<T extends string>(value: unknown, values: ReadonlySet<T>, fallback: T): T {
  return typeof value === 'string' && values.has(value as T) ? value as T : fallback
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function scopeOrUndefined(value: unknown): HomepageLibraryScope | undefined {
  return typeof value === 'string' && SCOPE_VALUES.has(value as HomepageLibraryScope)
    ? value as HomepageLibraryScope
    : undefined
}

function normalizeVisibleMetadata(value: unknown): HomepageLibraryMetadata[] {
  if (!Array.isArray(value)) return [...DEFAULT_VISIBLE_METADATA]
  const metadata: HomepageLibraryMetadata[] = []
  for (const item of value) {
    if (typeof item === 'string' && METADATA_VALUES.has(item as HomepageLibraryMetadata) && !metadata.includes(item as HomepageLibraryMetadata)) {
      metadata.push(item as HomepageLibraryMetadata)
    }
  }
  return metadata
}

/**
 * Normalize persisted values with core's homepage semantics. Unknown enum values fall back
 * to the defaults; caller-owned arrays and objects are never retained.
 */
export function normalizeHomepageLibrarySettings(value: unknown): HomepageLibrarySettings {
  const source = isRecord(value) ? value : {}
  const defaults = DEFAULT_HOMEPAGE_LIBRARY_SETTINGS
  return {
    enabled: source.enabled !== false,
    thumbnailWidth: integer(source.thumbnailWidth, 96, 360, defaults.thumbnailWidth),
    thumbnailHeight: integer(source.thumbnailHeight, 120, 520, defaults.thumbnailHeight),
    density: enumValue(source.density, DENSITY_VALUES, defaults.density),
    footerMode: enumValue(source.footerMode, FOOTER_VALUES, defaults.footerMode),
    visibleMetadata: normalizeVisibleMetadata(source.visibleMetadata),
    tagRows: integer(source.tagRows, 0, 5, defaults.tagRows),
    viewMode: enumValue(source.viewMode, VIEW_VALUES, defaults.viewMode),
    defaultSort: enumValue(source.defaultSort, SORT_VALUES, defaults.defaultSort),
    defaultFilter: enumValue(source.defaultFilter, FILTER_VALUES, defaults.defaultFilter),
    maxVisibleTags: integer(source.maxVisibleTags, 1, 20, defaults.maxVisibleTags),
    showNameBackground: source.showNameBackground === true,
    panelWidth: integer(source.panelWidth, 360, 720, defaults.panelWidth),
    panelImageHeight: integer(source.panelImageHeight, 180, 560, defaults.panelImageHeight),
    panelPinned: source.panelPinned !== false,
    lastSelectedCharacterId: stringOrNull(source.lastSelectedCharacterId),
  }
}

export function defaultHomepageLibrarySettings(): HomepageLibrarySettings {
  return normalizeHomepageLibrarySettings(DEFAULT_HOMEPAGE_LIBRARY_SETTINGS)
}

/** Keep only the fields the Suite owns. Absent fields stay absent so canonical values show through. */
export function normalizeHomepagePanelState(value: unknown): HomepagePanelState {
  if (!isRecord(value)) return {}
  const state: { panelWidth?: number; panelImageHeight?: number; panelPinned?: boolean; lastSelectedCharacterId?: string | null } = {}
  if (typeof value.panelWidth === 'number') state.panelWidth = integer(value.panelWidth, 360, 720, DEFAULT_HOMEPAGE_LIBRARY_SETTINGS.panelWidth)
  if (typeof value.panelImageHeight === 'number') state.panelImageHeight = integer(value.panelImageHeight, 180, 560, DEFAULT_HOMEPAGE_LIBRARY_SETTINGS.panelImageHeight)
  if (typeof value.panelPinned === 'boolean') state.panelPinned = value.panelPinned
  if ('lastSelectedCharacterId' in value) state.lastSelectedCharacterId = stringOrNull(value.lastSelectedCharacterId)
  return state
}

export function normalizeHomepageLibrarySelection(value: unknown): HomepageLibrarySelection | null {
  if (!isRecord(value)) return null
  const characterId = stringOrNull(value.characterId ?? value.character_id ?? value.id)
  const scope = scopeOrUndefined(value.scope ?? value.libraryScope ?? value.library_scope)
  const characterName = stringOrNull(value.characterName ?? value.character_name ?? value.name)
  if (!characterId && !scope && !characterName) return null
  return {
    characterId,
    ...(scope ? { scope } : {}),
    surface: 'homepage',
    ...(characterName ? { characterName } : {}),
  }
}

export function sameHomepageLibrarySettings(
  left: HomepageLibrarySettings,
  right: HomepageLibrarySettings,
): boolean {
  return left.enabled === right.enabled
    && left.thumbnailWidth === right.thumbnailWidth
    && left.thumbnailHeight === right.thumbnailHeight
    && left.density === right.density
    && left.footerMode === right.footerMode
    && left.tagRows === right.tagRows
    && left.viewMode === right.viewMode
    && left.defaultSort === right.defaultSort
    && left.defaultFilter === right.defaultFilter
    && left.maxVisibleTags === right.maxVisibleTags
    && left.showNameBackground === right.showNameBackground
    && left.panelWidth === right.panelWidth
    && left.panelImageHeight === right.panelImageHeight
    && left.panelPinned === right.panelPinned
    && left.lastSelectedCharacterId === right.lastSelectedCharacterId
    && left.visibleMetadata.length === right.visibleMetadata.length
    && left.visibleMetadata.every((item, index) => item === right.visibleMetadata[index])
}
