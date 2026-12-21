import { searchConnectionProfiles } from './profile-model'
import type { ConnectionPickerProfile, ConnectionPickerTag } from './types'

/** Provider tab ids: favourites, recent, a tag filter, or every connection. */
export type PickerTab = 'favorites' | 'recent' | 'all' | `tag:${string}`

export type PickerNavigation = 'next' | 'previous' | 'first' | 'last'

export interface PickerTabInput {
  readonly showFavorites: boolean
  readonly showRecents: boolean
  /** Tags already filtered by the user's visible-tag selection. */
  readonly tags: readonly ConnectionPickerTag[]
}

export function selectableProfiles(profiles: readonly ConnectionPickerProfile[]): ConnectionPickerProfile[] {
  return profiles.filter(profile => !profile.isModelRoulette)
}

export function visibleTagsFor(tags: readonly ConnectionPickerTag[], visibleTagIds: readonly string[]): ConnectionPickerTag[] {
  const visible = new Set(visibleTagIds)
  return tags
    .filter(tag => visible.size === 0 || visible.has(tag.id))
    .sort((left, right) => left.order - right.order || left.name.localeCompare(right.name))
}

/** Applies the tag scope and then the free-text query. Empty queries keep host order. */
export function filterPickerProfiles(
  profiles: readonly ConnectionPickerProfile[],
  tags: readonly ConnectionPickerTag[],
  query: string,
  tagId: string | null = null,
): ConnectionPickerProfile[] {
  const scoped = selectableProfiles(profiles).filter(profile => tagId === null || (profile.tagIds ?? []).includes(tagId))
  const needle = query.trim()
  if (!needle) return scoped
  return searchConnectionProfiles(scoped, [...tags], needle).map(result => result.profile)
}

export function pickerTabs(input: PickerTabInput): PickerTab[] {
  const tabs: PickerTab[] = []
  if (input.showFavorites) tabs.push('favorites')
  if (input.showRecents) tabs.push('recent')
  for (const tag of input.tags) tabs.push(`tag:${tag.id}`)
  tabs.push('all')
  return tabs
}

export function resolvePickerTab(
  requested: PickerTab,
  tabs: readonly PickerTab[],
  counts: { readonly favorites: number; readonly recent: number },
): PickerTab {
  const fallback: PickerTab = tabs.includes('favorites') && counts.favorites > 0 ? 'favorites' : 'all'
  if (!tabs.includes(requested)) return fallback
  if (requested === 'favorites' && counts.favorites === 0) return fallback
  if (requested === 'recent' && counts.recent === 0) return fallback
  return requested
}

export function favoriteProfiles(profiles: readonly ConnectionPickerProfile[], favoriteIds: readonly string[]): ConnectionPickerProfile[] {
  const favorites = new Set(favoriteIds)
  return profiles.filter(profile => favorites.has(profile.id))
}

/** Recent connections in most-recent order, restricted to the profiles that are currently visible. */
export function recentProfiles(profiles: readonly ConnectionPickerProfile[], recentIds: readonly string[]): ConnectionPickerProfile[] {
  return recentIds.flatMap(id => profiles.find(profile => profile.id === id) ?? [])
}

export function profilesForTab(
  tab: PickerTab,
  filtered: readonly ConnectionPickerProfile[],
  state: { readonly favoriteProfileIds: readonly string[]; readonly recentProfileIds: readonly string[] },
): ConnectionPickerProfile[] {
  if (tab === 'favorites') return favoriteProfiles(filtered, state.favoriteProfileIds)
  if (tab === 'recent') return recentProfiles(filtered, state.recentProfileIds)
  return [...filtered]
}

export function resolveSelectedProfileId(
  selectedId: string | null,
  activeId: string | null,
  profiles: readonly ConnectionPickerProfile[],
): string | null {
  if (selectedId && profiles.some(profile => profile.id === selectedId)) return selectedId
  if (activeId && profiles.some(profile => profile.id === activeId)) return activeId
  return profiles[0]?.id ?? null
}

export function nextPickerIndex(current: number, count: number, navigation: PickerNavigation): number {
  if (count <= 0) return -1
  switch (navigation) {
    case 'next': return current < 0 ? 0 : Math.min(count - 1, current + 1)
    case 'previous': return current < 0 ? count - 1 : Math.max(0, current - 1)
    case 'first': return 0
    case 'last': return count - 1
  }
}

export function navigationForKey(key: string): PickerNavigation | undefined {
  switch (key) {
    case 'ArrowDown': return 'next'
    case 'ArrowUp': return 'previous'
    case 'Home': return 'first'
    case 'End': return 'last'
    default: return undefined
  }
}
