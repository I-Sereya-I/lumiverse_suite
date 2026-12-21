/**
 * Pure model for the Suite-owned homepage character library.
 *
 * Ported from the core homepage library: paging arithmetic, query identity, display
 * metrics, tag colour slots and preview image fitting. Nothing here touches the DOM,
 * the host or the network, so every rule can be tested directly.
 */
import type { HomepageLibrarySettings, HomepageLibrarySortField } from './types'

/** The server page size. One request per scroll-to-bottom, 60 rows at a time. */
export const HOMEPAGE_CHARACTER_PAGE_SIZE = 60
/** Typing fires a request per keystroke without this. */
export const HOMEPAGE_SEARCH_DEBOUNCE_MS = 250

export const HOMEPAGE_PANEL_WIDTH_MIN = 360
export const HOMEPAGE_PANEL_WIDTH_MAX = 720
export const HOMEPAGE_PANEL_IMAGE_HEIGHT_MIN = 180
export const HOMEPAGE_PANEL_IMAGE_HEIGHT_MAX = 560
export const HOMEPAGE_PANEL_IMAGE_HEIGHT_DEFAULT = 320

export const HOMEPAGE_PROFILE_TAG_LIMIT = 8
export const HOMEPAGE_PREVIEW_METADATA_MIN_CONTENT_WIDTH = 300
export const HOMEPAGE_PREVIEW_DESKTOP_GUTTER = 48
export const HOMEPAGE_PREVIEW_MOBILE_GUTTER = 24
export const HOMEPAGE_MOBILE_MEDIA_QUERY = '(max-width: 760px)'

export type HomepageFilter = 'all' | 'this-chat' | 'favorites' | 'shared'

export const HOMEPAGE_FILTER_ORDER: readonly HomepageFilter[] = ['all', 'this-chat', 'favorites', 'shared']

export const HOMEPAGE_FILTER_LABELS: Readonly<Record<HomepageFilter, string>> = {
  all: 'All',
  'this-chat': 'This Chat',
  favorites: 'Favorites',
  shared: 'Shared',
}

export const HOMEPAGE_SORT_OPTIONS: readonly { readonly value: HomepageLibrarySortField; readonly label: string }[] = [
  { value: 'recent', label: 'Recently used' },
  { value: 'most_chats', label: 'Most chats' },
  { value: 'name', label: 'Name' },
  { value: 'created', label: 'Created' },
  { value: 'shuffle', label: 'Discover' },
]

export type HomepageSortDirection = 'asc' | 'desc'

/* ----------------------------------------------------------------------------- paging */

/** The only shape the paging helpers need from a character row. */
export interface IdentifiedRow {
  id: string
}

/**
 * Append `incoming` onto `existing`, dropping ids that are already present. The FIRST
 * occurrence wins so `characters[0]` (and the selection fallback) stays stable.
 */
export function mergeCharacterPage<T extends IdentifiedRow>(
  existing: readonly T[],
  incoming: readonly T[],
): T[] {
  const seen = new Set<string>()
  const merged: T[] = []
  for (const row of existing) {
    if (seen.has(row.id)) continue
    seen.add(row.id)
    merged.push(row)
  }
  for (const row of incoming) {
    if (seen.has(row.id)) continue
    seen.add(row.id)
    merged.push(row)
  }
  return merged
}

export interface HasMorePagesInput {
  /** Rows the server has handed back so far, before dedupe. This is the next offset. */
  loaded: number
  /** The server's reported row count for this query. Non-finite means unknown. */
  total: number | null | undefined
  /** How many rows the most recent response actually contained. */
  lastPageSize: number
  pageSize: number
}

export function hasMorePages({ loaded, total, lastPageSize, pageSize }: HasMorePagesInput): boolean {
  if (pageSize <= 0) return false
  if (lastPageSize < pageSize) return false
  if (typeof total !== 'number' || !Number.isFinite(total)) return true
  return loaded < total
}

export interface CharacterPageState<T extends IdentifiedRow> {
  readonly generation: number
  readonly characters: readonly T[]
  readonly received: number
  readonly total: number
  readonly exhausted: boolean
}

export function createCharacterPageState<T extends IdentifiedRow>(generation = 0): CharacterPageState<T> {
  return { generation, characters: [], received: 0, total: 0, exhausted: false }
}

export function exhaustedCharacterPageState<T extends IdentifiedRow>(generation: number): CharacterPageState<T> {
  return { generation, characters: [], received: 0, total: 0, exhausted: true }
}

export interface CharacterPage<T extends IdentifiedRow> {
  /** The generation that was current when the request was issued. */
  generation: number
  data: readonly T[]
  total: number
  pageSize?: number
}

/**
 * Fold one server response into the accumulated state. Returns `state` by identity when
 * the response is stale (the query changed while it was in flight).
 */
export function applyCharacterPage<T extends IdentifiedRow>(
  state: CharacterPageState<T>,
  page: CharacterPage<T>,
): CharacterPageState<T> {
  if (page.generation !== state.generation) return state

  const pageSize = page.pageSize ?? HOMEPAGE_CHARACTER_PAGE_SIZE
  const characters = mergeCharacterPage(state.characters, page.data)
  const received = state.received + page.data.length
  const total = typeof page.total === 'number' && Number.isFinite(page.total)
    ? Math.max(page.total, characters.length)
    : characters.length

  return {
    generation: state.generation,
    characters,
    received,
    total,
    exhausted: !hasMorePages({ loaded: received, total, lastPageSize: page.data.length, pageSize }),
  }
}

export function nextPageOffset<T extends IdentifiedRow>(state: CharacterPageState<T>): number {
  return state.received
}

export interface LoadMoreGuard {
  loading: boolean
  loadingMore: boolean
}

/** `received === 0` stops a reset window from requesting offset 0 a second time. */
export function shouldLoadMore<T extends IdentifiedRow>(state: CharacterPageState<T>, guard: LoadMoreGuard): boolean {
  if (guard.loading || guard.loadingMore) return false
  if (state.exhausted) return false
  if (state.received === 0) return false
  return true
}

/* ------------------------------------------------------------------------- queries */

export interface HomepageQueryIdentity {
  search?: string
  tag?: string
  sortField?: string
  sortDirection?: string
  filter?: string
  chatId?: string | null
  favoriteIds?: readonly string[] | string | null
}

/** Stable identity for "the query the grid is paging through". Search is trimmed. */
export function homepageQueryKey(params: HomepageQueryIdentity): string {
  const favorites = Array.isArray(params.favoriteIds)
    ? params.favoriteIds.join(',')
    : params.favoriteIds ?? ''
  return JSON.stringify([
    (params.search ?? '').trim(),
    params.tag ?? '',
    params.sortField ?? '',
    params.sortDirection ?? '',
    params.filter ?? '',
    params.chatId ?? '',
    favorites,
  ])
}

export interface HomepageSummaryParams {
  limit?: number
  offset?: number
  search?: string
  tags?: string
  sort?: string
  direction?: string
  filter?: string
  favorite_ids?: string
  scope?: string
  chat_id?: string
}

export interface HomepageQueryInput {
  /** The debounced search text. Trimmed here so the request matches the query key. */
  search: string
  tag: string
  sortField: HomepageLibrarySortField
  sortDirection: HomepageSortDirection
  filter: HomepageFilter
  chatId: string | null
  favoriteIds: readonly string[]
  limit?: number
}

/** Map the library query onto the `/characters/summary` parameters, as core does. */
export function buildHomepageSummaryParams(input: HomepageQueryInput): HomepageSummaryParams {
  return {
    limit: input.limit ?? HOMEPAGE_CHARACTER_PAGE_SIZE,
    search: input.search.trim() || undefined,
    tags: input.tag || undefined,
    sort: input.sortField === 'shuffle' ? 'discover' : input.sortField,
    direction: input.sortDirection,
    filter: input.filter === 'favorites' ? 'favorites' : 'all',
    favorite_ids: input.filter === 'favorites' ? input.favoriteIds.join(',') : undefined,
    scope: input.filter === 'shared' ? 'shared' : undefined,
    chat_id: input.filter === 'this-chat' ? input.chatId ?? undefined : undefined,
  }
}

/** Groups-tab defaults never sort by discover or most chats (core behaviour). */
export function resolveHomepageSortField(
  defaultFilter: string,
  sortField: HomepageLibrarySortField,
): HomepageLibrarySortField {
  if (defaultFilter === 'groups' && (sortField === 'shuffle' || sortField === 'most_chats')) return 'recent'
  return sortField
}

/* -------------------------------------------------------------------------- cards */

const OWNERSHIP_LABELS = new Set(['mine', 'my character', 'my characters'])

function normalizeLabel(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, ' ')
}

export function isHomepageOwnershipLabel(value: string | null | undefined): boolean {
  return !!value && OWNERSHIP_LABELS.has(normalizeLabel(value))
}

export function getHomepageCardMetadata(
  character: { readonly creator: string | null | undefined; readonly tags: readonly string[] },
): { creator: string | null; tags: string[] } {
  const creator = (character.creator ?? '').trim()
  return {
    creator: creator && !isHomepageOwnershipLabel(creator) ? creator : null,
    tags: character.tags.filter(tag => !isHomepageOwnershipLabel(tag)),
  }
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(Math.max(Math.round(value), min), max)
}

export function getHomepageVisibleTags(
  tags: readonly string[],
  maxVisibleTags: number,
  tagRows: number,
): { visibleTags: string[]; hiddenTagCount: number } {
  if (tagRows <= 0) return { visibleTags: [], hiddenTagCount: tags.length }
  const visibleTags = tags.slice(0, clampInt(maxVisibleTags, 1, 20))
  return { visibleTags, hiddenTagCount: Math.max(tags.length - visibleTags.length, 0) }
}

export interface HomepageGridMetrics {
  readonly cardMinWidth: number
  readonly imageHeight: number
  readonly footerHeight: number
  readonly gap: number
  readonly rowHeight: number
}

export function getHomepageGridMetrics(
  settings: Pick<HomepageLibrarySettings, 'thumbnailWidth' | 'thumbnailHeight' | 'density' | 'footerMode'>,
): HomepageGridMetrics {
  const gap = settings.density === 'compact' ? 10 : settings.density === 'large' ? 18 : 14
  const footerHeight = settings.footerMode === 'compact' ? 52 : settings.footerMode === 'spacious' ? 92 : 72
  return {
    cardMinWidth: settings.thumbnailWidth,
    imageHeight: settings.thumbnailHeight,
    footerHeight,
    gap,
    rowHeight: settings.thumbnailHeight + footerHeight + gap,
  }
}

/** Budget for the tag block in compact footers, in unscaled px. */
export function getHomepageTagRowsMaxHeight(tagRows: number): number {
  return tagRows > 0 ? tagRows * 20 + Math.max(tagRows - 1, 0) * 4 : 0
}

/** Budget for a compact footer: name row, optional description, tag rows. */
export function getHomepageCompactFooterMaxHeight(tagRows: number, showDescription: boolean): number {
  return 44 + (showDescription ? 36 : 0) + getHomepageTagRowsMaxHeight(tagRows)
}

/* ------------------------------------------------------------------- tag colours */

/** One `R, G, B` triple per slot. The stylesheet composes the alpha itself. */
export const HOMEPAGE_TAG_COLOR_SLOTS = 12
const PALETTE_RGB = [
  '147, 112, 219',
  '72, 160, 220',
  '80, 200, 160',
  '240, 180, 80',
  '220, 100, 120',
  '100, 180, 240',
  '200, 140, 220',
  '120, 210, 200',
  '240, 150, 100',
  '160, 200, 100',
  '220, 160, 180',
  '140, 170, 220',
] as const

export function hashHomepageTag(value: string): number {
  let hash = 0
  for (let index = 0; index < value.length; index++) {
    hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0
  }
  return Math.abs(hash)
}

export function getHomepageTagColorRgb(tag: string): string {
  return PALETTE_RGB[hashHomepageTag(tag) % HOMEPAGE_TAG_COLOR_SLOTS]
}

/* ----------------------------------------------------------------------- avatars */

/** Large avatar, preferring the image row and falling back to the character avatar route. */
export function getHomepageAvatarUrl(characterId: string, imageId: string | null | undefined): string {
  if (imageId) return `/api/v1/images/${encodeURIComponent(imageId)}?size=lg`
  return `/api/v1/characters/${encodeURIComponent(characterId)}/avatar?size=lg`
}

/* ----------------------------------------------------------------------- selection */

/** The last selection if it is still on screen, otherwise the first row. */
export function resolveHomepageSelectedId(
  lastSelectedCharacterId: string | null,
  characters: readonly IdentifiedRow[],
): string | null {
  if (lastSelectedCharacterId && characters.some(character => character.id === lastSelectedCharacterId)) {
    return lastSelectedCharacterId
  }
  return characters[0]?.id ?? null
}

/* ------------------------------------------------------------------ panel clamps */

export function clampHomepagePanelWidth(value: number): number {
  return Math.min(HOMEPAGE_PANEL_WIDTH_MAX, Math.max(HOMEPAGE_PANEL_WIDTH_MIN, Math.round(value)))
}

export function clampHomepagePanelImageHeight(value: number): number {
  return Math.min(HOMEPAGE_PANEL_IMAGE_HEIGHT_MAX, Math.max(HOMEPAGE_PANEL_IMAGE_HEIGHT_MIN, Math.round(value)))
}

/* ------------------------------------------------------------------- image fit */

export interface HomepagePreviewImageFitInput {
  frameWidth: number
  naturalWidth: number
  naturalHeight: number
  availableHeight?: number
  preferredMaxHeight: number
  absoluteMaxHeight: number
}

export interface HomepagePreviewImageSize {
  width: number
  height: number
  aspectRatio: number
  stableWidth: number
}

export function getHomepagePreviewAvailableImageHeightWithGrowth(
  bodyHeight: number,
  metadataHeight: number,
  rowGap: number,
  previewHeight: number,
  maximumPreviewHeight: number,
): number {
  const remainingPanelGrowth = Number.isFinite(maximumPreviewHeight)
    ? Math.max(0, maximumPreviewHeight - previewHeight)
    : 0
  return bodyHeight + remainingPanelGrowth - metadataHeight - rowGap
}

export function scaleHomepagePreviewImageWidth(height: number, aspectRatio: number, maxWidth: number): number {
  return Math.max(1, Math.floor(Math.min(maxWidth, height * aspectRatio)))
}

export function fitHomepagePreviewImageSize({
  frameWidth,
  naturalWidth,
  naturalHeight,
  availableHeight,
  preferredMaxHeight,
  absoluteMaxHeight,
}: HomepagePreviewImageFitInput): HomepagePreviewImageSize | null {
  if (frameWidth <= 0 || naturalWidth <= 0 || naturalHeight <= 0) return null

  const aspectHeight = frameWidth * (naturalHeight / naturalWidth)
  const stableHeight = Math.min(aspectHeight, preferredMaxHeight, absoluteMaxHeight)
  const limits = [stableHeight]
  if (availableHeight !== undefined) limits.push(Math.max(1, availableHeight))

  const height = Math.max(1, Math.floor(Math.min(...limits)))
  const aspectRatio = naturalWidth / naturalHeight
  return {
    width: scaleHomepagePreviewImageWidth(height, aspectRatio, frameWidth),
    height,
    aspectRatio,
    stableWidth: scaleHomepagePreviewImageWidth(stableHeight, aspectRatio, frameWidth),
  }
}

export interface HomepagePreviewPaneWidthInput {
  imageWidth: number | null
  metadataMinWidth: number
  chromeWidth: number
  manualMaxWidth: number
}

export function fitHomepagePreviewPaneWidth({
  imageWidth,
  metadataMinWidth,
  chromeWidth,
  manualMaxWidth,
}: HomepagePreviewPaneWidthInput): number {
  if (imageWidth === null) return manualMaxWidth
  const desiredContentWidth = Math.max(metadataMinWidth, imageWidth)
  return Math.min(manualMaxWidth, Math.ceil(desiredContentWidth + Math.max(0, chromeWidth)))
}

export interface HomepagePreviewStableFrameWidthInput {
  panelMaxWidth: number
  layoutViewportWidth: number
  gutter: number
  chromeWidth: number
}

export function getHomepagePreviewStableFrameWidth({
  panelMaxWidth,
  layoutViewportWidth,
  gutter,
  chromeWidth,
}: HomepagePreviewStableFrameWidthInput): number {
  const paneWidth = Math.min(panelMaxWidth, Math.max(1, layoutViewportWidth - gutter))
  return Math.max(1, paneWidth - Math.max(0, chromeWidth))
}
