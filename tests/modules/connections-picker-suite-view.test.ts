import { describe, expect, test } from 'bun:test'
import { normalizeConnectionsPickerSettings } from '../../src/modules/connections_picker/settings-model'
import {
  CONNECTIONS_PICKER_BOUNDS,
  fitVariantRect,
  resolveOpenRect,
  sameRect,
} from '../../src/modules/connections_picker/geometry'
import { redactedProfile } from '../../src/modules/connections_picker/host-adapter'
import {
  CONNECTIONS_PICKER_RENDERER_KEY,
  CONNECTIONS_PICKER_SUITE_STATE_KEY,
  composeConnectionsPickerViewSettings,
  createConnectionsPickerSuiteState,
  mirrorCoreConnectionsPickerLists,
  normalizeConnectionsPickerRenderer,
  normalizeConnectionsPickerSuiteState,
  seedConnectionsPickerSuiteState,
} from '../../src/modules/connections_picker/suite-state'
import {
  filterPickerProfiles,
  navigationForKey,
  nextPickerIndex,
  pickerTabs,
  profilesForTab,
  resolvePickerTab,
  resolveSelectedProfileId,
} from '../../src/modules/connections_picker/view-model'
import type { ConnectionPickerProfile, ConnectionPickerTag } from '../../src/modules/connections_picker/types'

const TAGS: ConnectionPickerTag[] = [{ id: 't1', name: 'Work', color: '#2563eb', order: 0 }]

const PROFILES: ConnectionPickerProfile[] = [
  { id: 'p1', name: 'Work OpenAI', provider: 'openai', model: 'gpt-4o', tagIds: ['t1'] },
  { id: 'p2', name: 'Claude Home', provider: 'anthropic', model: 'claude-3', tagIds: [] },
  { id: 'p3', name: 'Roulette', provider: 'model_roulette', model: '', tagIds: ['t1'], isModelRoulette: true },
]

describe('connections picker renderer switch and keys', () => {
  test('defaults to the core renderer and only "suite" selects the Suite renderer', () => {
    expect(normalizeConnectionsPickerRenderer(undefined)).toBe('core')
    expect(normalizeConnectionsPickerRenderer('bogus')).toBe('core')
    expect(normalizeConnectionsPickerRenderer('core')).toBe('core')
    expect(normalizeConnectionsPickerRenderer('suite')).toBe('suite')
  })

  test('keys live under the connections_picker module namespace', () => {
    expect(CONNECTIONS_PICKER_RENDERER_KEY).toBe('connections_picker:renderer')
    expect(CONNECTIONS_PICKER_SUITE_STATE_KEY).toBe('connections_picker:suiteState')
  })
})

describe('suite state', () => {
  test('seeds from the legacy core blob, carrying the rect only when the user positioned it', () => {
    const positioned = seedConnectionsPickerSuiteState({
      variant: 'split',
      positionInitialized: true,
      rect: { x: 10, y: 20, width: 700, height: 500 },
      favoriteProfileIds: ['p2'],
      recentProfileIds: ['p1', 'p2'],
    })
    expect(positioned.variant).toBe('B')
    expect(positioned.variantRects.B).toEqual({ x: 10, y: 20, width: 700, height: 500 })
    expect(positioned.favoriteProfileIds).toEqual(['p2'])
    expect(positioned.recentProfileIds).toEqual(['p1', 'p2'])

    const untouched = seedConnectionsPickerSuiteState({ variant: 'A', rect: { x: 1, y: 2, width: 300, height: 200 } })
    expect(untouched.variantRects).toEqual({})
  })

  test('normalizes stored state: unknown variant, malformed rects, duplicate ids and recents cap', () => {
    const state = normalizeConnectionsPickerSuiteState({
      variant: 'Z',
      variantRects: {
        A: { x: 1, y: 2, width: 300, height: 200 },
        B: { x: 1, y: 2, width: 0, height: 9 },
      },
      favoriteProfileIds: ['a', 'a', 3, ''],
      recentProfileIds: Array.from({ length: 12 }, (_, index) => `r${index}`),
    })
    expect(state.variant).toBe('A')
    expect(Object.keys(state.variantRects)).toEqual(['A'])
    expect(state.favoriteProfileIds).toEqual(['a'])
    expect(state.recentProfileIds).toHaveLength(8)
  })

  test('composes view settings from suite state and the read-only core display preferences', () => {
    const canonical = normalizeConnectionsPickerSettings({
      showFavorites: false,
      density: 'compact',
      tags: [{ id: 't1', name: 'Work', color: '#2563eb', order: 0 }],
      visibleTagIds: ['t1'],
    })
    const view = composeConnectionsPickerViewSettings(
      createConnectionsPickerSuiteState({ variant: 'C', favoriteProfileIds: ['p1'] }),
      canonical,
    )
    expect(view.variant).toBe('C')
    expect(view.showFavorites).toBe(false)
    expect(view.density).toBe('compact')
    expect(view.favoriteProfileIds).toEqual(['p1'])
    expect(view.visibleTagIds).toEqual(['t1'])
    expect(view.tags).toHaveLength(1)
  })
})

describe('geometry', () => {
  test('variant A anchors above the chat actions and keeps its bounds', () => {
    const rect = resolveOpenRect({
      variant: 'A',
      remembered: undefined,
      viewport: { width: 1280, height: 800 },
      anchor: { left: 600, top: 700, width: 200 },
    })
    expect(rect).toEqual({ x: 520, y: 340, width: 360, height: 360 })
  })

  test('first open of a non-anchored variant is centred in the viewport', () => {
    const rect = resolveOpenRect({ variant: 'B', remembered: undefined, viewport: { width: 1280, height: 800 }, anchor: undefined })
    expect(rect).toEqual({ x: 210, y: 120, width: 860, height: 560 })
  })

  test('a remembered rect is clamped back into the viewport and the variant bounds', () => {
    const rect = fitVariantRect({ x: 5000, y: 5000, width: 900, height: 600 }, 'B', { width: 1280, height: 800 }, false)
    expect(rect).toEqual({ x: 380, y: 200, width: 900, height: 600 })
    const small = fitVariantRect({ x: 0, y: 0, width: 10, height: 10 }, 'C', { width: 1280, height: 800 }, false)
    expect(small.width).toBe(CONNECTIONS_PICKER_BOUNDS.C.minWidth)
    expect(small.height).toBe(CONNECTIONS_PICKER_BOUNDS.C.minHeight)
    expect(sameRect(rect, { ...rect })).toBe(true)
    expect(sameRect(rect, undefined)).toBe(false)
  })
})

describe('profile filtering and tabs', () => {
  test('excludes model roulette and applies the tag scope and free-text query', () => {
    expect(filterPickerProfiles(PROFILES, TAGS, '').map(profile => profile.id)).toEqual(['p1', 'p2'])
    expect(filterPickerProfiles(PROFILES, TAGS, '', 't1').map(profile => profile.id)).toEqual(['p1'])
    expect(filterPickerProfiles(PROFILES, TAGS, 'claude').map(profile => profile.id)).toEqual(['p2'])
    expect(filterPickerProfiles(PROFILES, TAGS, 'roulette')).toEqual([])
  })

  test('tabs include favourites and recents only when enabled, and fall back when empty', () => {
    const tabs = pickerTabs({ showFavorites: true, showRecents: false, tags: TAGS })
    expect(tabs).toEqual(['favorites', 'tag:t1', 'all'])
    expect(resolvePickerTab('recent', ['favorites', 'all'], { favorites: 0, recent: 2 })).toBe('all')
    expect(resolvePickerTab('favorites', tabs, { favorites: 1, recent: 0 })).toBe('favorites')
    expect(resolvePickerTab('favorites', tabs, { favorites: 0, recent: 0 })).toBe('all')
  })

  test('recent tab keeps most-recent order among the visible profiles', () => {
    const list = profilesForTab('recent', PROFILES, { favoriteProfileIds: [], recentProfileIds: ['p2', 'gone', 'p1'] })
    expect(list.map(profile => profile.id)).toEqual(['p2', 'p1'])
  })

  test('selection falls back from a missing id to the active connection and then to the first profile', () => {
    expect(resolveSelectedProfileId('missing', 'p2', PROFILES)).toBe('p2')
    expect(resolveSelectedProfileId(null, null, PROFILES)).toBe('p1')
    expect(resolveSelectedProfileId(null, null, [])).toBeNull()
  })
})

describe('keyboard navigation', () => {
  test('moves through the list and clamps at the ends', () => {
    expect(nextPickerIndex(-1, 3, 'next')).toBe(0)
    expect(nextPickerIndex(2, 3, 'next')).toBe(2)
    expect(nextPickerIndex(-1, 3, 'previous')).toBe(2)
    expect(nextPickerIndex(0, 3, 'previous')).toBe(0)
    expect(nextPickerIndex(1, 3, 'last')).toBe(2)
    expect(nextPickerIndex(1, 0, 'next')).toBe(-1)
    expect(navigationForKey('ArrowDown')).toBe('next')
    expect(navigationForKey('End')).toBe('last')
    expect(navigationForKey('Enter')).toBeUndefined()
  })
})

describe('host profile redaction', () => {
  test('projects only the displayed fields and drops credentials and endpoints', () => {
    const projected = redactedProfile({
      id: 'p9',
      name: 'Secret Store',
      provider: 'openai',
      model: 'gpt-4o',
      metadata: { tagIds: ['t1', 7], favoriteModels: ['gpt-4o', 42, 'gpt-4o'], apiKey: 'sk-do-not-show' },
      // Credentials that a host might include on the profile object.
      ...({ apiKey: 'sk-do-not-show', baseUrl: 'https://example.invalid' } as Record<string, unknown>),
    } as never)
    expect(Object.keys(projected).sort()).toEqual(['favoriteModels', 'id', 'isModelRoulette', 'model', 'name', 'provider', 'tagIds'])
    expect(projected.tagIds).toEqual(['t1'])
    expect(projected.favoriteModels).toEqual(['gpt-4o'])
    expect(JSON.stringify(projected)).not.toContain('sk-do-not-show')
  })
})

describe('suite state favourites and recents follow core until the Suite edits them', () => {
  const core = normalizeConnectionsPickerSettings({
    variant: 'full',
    favoriteProfileIds: ['p1', 'p2', 'p1'],
    recentProfileIds: ['p2', 'p1'],
  })

  test('a row written before the edit flags existed mirrors core lists and keeps its layouts', () => {
    const migrated = normalizeConnectionsPickerSuiteState({
      version: 1,
      variant: 'C',
      variantRects: { C: { x: 247, y: 91, width: 1120, height: 680 } },
      favoriteProfileIds: [],
      recentProfileIds: [],
    })
    expect(migrated.favoritesEdited).toBe(false)
    expect(migrated.recentsEdited).toBe(false)
    const mirrored = mirrorCoreConnectionsPickerLists(migrated, core)
    expect(mirrored.favoriteProfileIds).toEqual(['p1', 'p2'])
    expect(mirrored.recentProfileIds).toEqual(['p2', 'p1'])
    expect(mirrored.variant).toBe('C')
    expect(mirrored.variantRects.C).toEqual({ x: 247, y: 91, width: 1120, height: 680 })
  })

  test('an edited list is the Suite own: core changes do not reach it, and the flag persists', () => {
    const edited = normalizeConnectionsPickerSuiteState({
      variant: 'A',
      favoriteProfileIds: ['p9'],
      favoritesEdited: true,
      recentProfileIds: ['p2'],
    })
    expect(edited.favoritesEdited).toBe(true)
    const next = mirrorCoreConnectionsPickerLists(edited, core)
    expect(next.favoriteProfileIds).toEqual(['p9'])
    // Recents were never edited in the Suite, so they still follow core.
    expect(next.recentProfileIds).toEqual(['p2', 'p1'])
  })

  test('mirroring never writes into the stored lists: the mirror is a view over the saved state', () => {
    const state = createConnectionsPickerSuiteState({ favoriteProfileIds: ['stored'] })
    const mirrored = mirrorCoreConnectionsPickerLists(state, core)
    expect(mirrored.favoriteProfileIds).toEqual(['p1', 'p2'])
    expect(state.favoriteProfileIds).toEqual(['stored'])
  })

  test('seeding from core marks neither list as edited', () => {
    const seeded = seedConnectionsPickerSuiteState({ favoriteProfileIds: ['p1'], recentProfileIds: ['p2'] })
    expect(seeded.favoritesEdited).toBe(false)
    expect(seeded.recentsEdited).toBe(false)
    expect(seeded.favoriteProfileIds).toEqual(['p1'])
  })
})
