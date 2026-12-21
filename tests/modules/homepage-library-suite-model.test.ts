import { describe, expect, test } from 'bun:test'

import {
  HOMEPAGE_TAG_COLOR_SLOTS,
  applyCharacterPage,
  buildHomepageSummaryParams,
  clampHomepagePanelImageHeight,
  clampHomepagePanelWidth,
  createCharacterPageState,
  exhaustedCharacterPageState,
  fitHomepagePreviewImageSize,
  fitHomepagePreviewPaneWidth,
  getHomepageAvatarUrl,
  getHomepageCardMetadata,
  getHomepageCompactFooterMaxHeight,
  getHomepageGridMetrics,
  getHomepagePreviewAvailableImageHeightWithGrowth,
  getHomepagePreviewStableFrameWidth,
  getHomepageTagColorRgb,
  getHomepageVisibleTags,
  hasMorePages,
  hashHomepageTag,
  homepageQueryKey,
  mergeCharacterPage,
  nextPageOffset,
  resolveHomepageSelectedId,
  resolveHomepageSortField,
  scaleHomepagePreviewImageWidth,
  shouldLoadMore,
} from '../../src/modules/homepage_library/suite-model'

type Row = { id: string; name?: string }

function rows(from: number, count: number): Row[] {
  return Array.from({ length: count }, (_, index) => ({ id: `c${from + index}` }))
}

describe('homepage suite model: paging', () => {
  test('mergeCharacterPage keeps the first occurrence and drops repeats', () => {
    const merged = mergeCharacterPage(
      [{ id: 'a', name: 'first' }],
      [{ id: 'a', name: 'second' }, { id: 'b', name: 'b' }, { id: 'b', name: 'duplicate' }],
    )
    expect(merged).toEqual([{ id: 'a', name: 'first' }, { id: 'b', name: 'b' }])
  })

  test('hasMorePages stops on a short page, a reached total, or a missing page size', () => {
    expect(hasMorePages({ loaded: 60, total: 120, lastPageSize: 60, pageSize: 60 })).toBe(true)
    expect(hasMorePages({ loaded: 120, total: 120, lastPageSize: 60, pageSize: 60 })).toBe(false)
    expect(hasMorePages({ loaded: 60, total: 120, lastPageSize: 12, pageSize: 60 })).toBe(false)
    expect(hasMorePages({ loaded: 60, total: null, lastPageSize: 60, pageSize: 60 })).toBe(true)
    expect(hasMorePages({ loaded: 0, total: 0, lastPageSize: 60, pageSize: 0 })).toBe(false)
  })

  test('applyCharacterPage accumulates pages and marks the last one exhausted', () => {
    const first = applyCharacterPage(createCharacterPageState<Row>(1), { generation: 1, data: rows(0, 60), total: 120 })
    expect(first.characters).toHaveLength(60)
    expect(first.received).toBe(60)
    expect(first.total).toBe(120)
    expect(first.exhausted).toBe(false)
    expect(nextPageOffset(first)).toBe(60)

    const second = applyCharacterPage(first, { generation: 1, data: rows(60, 60), total: 120 })
    expect(second.characters).toHaveLength(120)
    expect(second.exhausted).toBe(true)
  })

  test('applyCharacterPage returns the same state object for a stale generation', () => {
    const first = applyCharacterPage(createCharacterPageState<Row>(1), { generation: 1, data: rows(0, 60), total: 120 })
    const stale = applyCharacterPage(first, { generation: 0, data: rows(60, 60), total: 120 })
    expect(stale).toBe(first)
  })

  test('applyCharacterPage keeps the first row for a repeated id and advances by raw rows received', () => {
    const state = applyCharacterPage(createCharacterPageState<Row>(1), {
      generation: 1,
      data: [{ id: 'c0', name: 'first' }, { id: 'c0', name: 'again' }, { id: 'x' }],
      total: 3,
    })
    expect(state.characters.map(row => row.id)).toEqual(['c0', 'x'])
    expect(state.characters[0]?.name).toBe('first')
    expect(state.received).toBe(3)
  })

  test('applyCharacterPage treats a short page as the end even when the total is larger', () => {
    const state = applyCharacterPage(createCharacterPageState<Row>(1), { generation: 1, data: rows(0, 5), total: 500 })
    expect(state.exhausted).toBe(true)
  })

  test('applyCharacterPage raises the total to the number of loaded characters', () => {
    const state = applyCharacterPage(createCharacterPageState<Row>(1), { generation: 1, data: rows(0, 3), total: 2 })
    expect(state.total).toBe(3)
  })

  test('shouldLoadMore respects in-flight loads, exhaustion and an empty first page', () => {
    const loaded = applyCharacterPage(createCharacterPageState<Row>(1), { generation: 1, data: rows(0, 60), total: 120 })
    const idle = { loading: false, loadingMore: false }
    expect(shouldLoadMore(loaded, idle)).toBe(true)
    expect(shouldLoadMore(loaded, { loading: true, loadingMore: false })).toBe(false)
    expect(shouldLoadMore(loaded, { loading: false, loadingMore: true })).toBe(false)
    expect(shouldLoadMore(exhaustedCharacterPageState<Row>(1), idle)).toBe(false)
    expect(shouldLoadMore(createCharacterPageState<Row>(1), idle)).toBe(false)
  })
})

describe('homepage suite model: query identity and parameters', () => {
  test('homepageQueryKey trims the search and separates filters and favourite lists', () => {
    expect(homepageQueryKey({ search: '  ana ' })).toBe(homepageQueryKey({ search: 'ana' }))
    expect(homepageQueryKey({ filter: 'all' })).not.toBe(homepageQueryKey({ filter: 'favorites' }))
    expect(homepageQueryKey({ favoriteIds: ['a', 'b'] })).not.toBe(homepageQueryKey({ favoriteIds: ['b', 'a'] }))
  })

  test('buildHomepageSummaryParams maps shuffle to discover and sends favourites only for that filter', () => {
    const params = buildHomepageSummaryParams({
      search: '',
      tag: '',
      sortField: 'shuffle',
      sortDirection: 'asc',
      filter: 'all',
      chatId: 'chat-1',
      favoriteIds: ['c1'],
    })
    expect(params).toEqual({ limit: 60, sort: 'discover', direction: 'asc', filter: 'all' })
  })

  test('buildHomepageSummaryParams sends the trimmed search, tag and favourite ids for the favourites filter', () => {
    const params = buildHomepageSummaryParams({
      search: '  ana ',
      tag: 'fantasy',
      sortField: 'name',
      sortDirection: 'desc',
      filter: 'favorites',
      chatId: null,
      favoriteIds: ['c1', 'c2'],
    })
    expect(params).toEqual({
      limit: 60,
      search: 'ana',
      tags: 'fantasy',
      sort: 'name',
      direction: 'desc',
      filter: 'favorites',
      favorite_ids: 'c1,c2',
    })
  })

  test('buildHomepageSummaryParams uses the shared scope and the active chat id only for their filters', () => {
    const shared = buildHomepageSummaryParams({
      search: '',
      tag: '',
      sortField: 'recent',
      sortDirection: 'desc',
      filter: 'shared',
      chatId: 'chat-1',
      favoriteIds: [],
    })
    expect(shared).toEqual({ limit: 60, sort: 'recent', direction: 'desc', filter: 'all', scope: 'shared' })

    const thisChat = buildHomepageSummaryParams({
      search: '',
      tag: '',
      sortField: 'recent',
      sortDirection: 'desc',
      filter: 'this-chat',
      chatId: 'chat-9',
      favoriteIds: [],
    })
    expect(thisChat).toEqual({ limit: 60, sort: 'recent', direction: 'desc', filter: 'all', chat_id: 'chat-9' })
  })

  test('resolveHomepageSortField keeps discover and most-chats off the groups tab', () => {
    expect(resolveHomepageSortField('groups', 'shuffle')).toBe('recent')
    expect(resolveHomepageSortField('groups', 'most_chats')).toBe('recent')
    expect(resolveHomepageSortField('groups', 'name')).toBe('name')
    expect(resolveHomepageSortField('characters', 'shuffle')).toBe('shuffle')
  })
})

describe('homepage suite model: cards and grid metrics', () => {
  test('getHomepageCardMetadata hides ownership labels from the creator and the tags', () => {
    expect(getHomepageCardMetadata({ creator: ' Mine ', tags: ['mine', 'fantasy', 'My Characters'] }))
      .toEqual({ creator: null, tags: ['fantasy'] })
    expect(getHomepageCardMetadata({ creator: 'Ana', tags: [] })).toEqual({ creator: 'Ana', tags: [] })
    expect(getHomepageCardMetadata({ creator: undefined, tags: ['x'] })).toEqual({ creator: null, tags: ['x'] })
  })

  test('getHomepageVisibleTags caps the visible tags and hides them all when there are no tag rows', () => {
    expect(getHomepageVisibleTags(['a', 'b', 'c', 'd'], 2, 1)).toEqual({ visibleTags: ['a', 'b'], hiddenTagCount: 2 })
    expect(getHomepageVisibleTags(['a', 'b', 'c', 'd'], 2, 0)).toEqual({ visibleTags: [], hiddenTagCount: 4 })
    expect(getHomepageVisibleTags(['a', 'b', 'c', 'd'], 0, 1)).toEqual({ visibleTags: ['a'], hiddenTagCount: 3 })
  })

  test('getHomepageGridMetrics derives gap, footer and row height from density and footer mode', () => {
    expect(getHomepageGridMetrics({ thumbnailWidth: 170, thumbnailHeight: 226, density: 'compact', footerMode: 'balanced' }))
      .toEqual({ cardMinWidth: 170, imageHeight: 226, footerHeight: 72, gap: 10, rowHeight: 308 })
    expect(getHomepageGridMetrics({ thumbnailWidth: 170, thumbnailHeight: 226, density: 'large', footerMode: 'spacious' }).rowHeight)
      .toBe(226 + 92 + 18)
    expect(getHomepageGridMetrics({ thumbnailWidth: 170, thumbnailHeight: 226, density: 'balanced', footerMode: 'compact' }).footerHeight)
      .toBe(52)
  })

  test('getHomepageCompactFooterMaxHeight adds the description and tag-row budgets', () => {
    expect(getHomepageCompactFooterMaxHeight(0, false)).toBe(44)
    expect(getHomepageCompactFooterMaxHeight(1, true)).toBe(100)
    expect(getHomepageCompactFooterMaxHeight(2, false)).toBe(88)
  })
})

describe('homepage suite model: tag colours and avatars', () => {
  test('tag colours are stable, use a palette triple, and fit into the slot count', () => {
    expect(HOMEPAGE_TAG_COLOR_SLOTS).toBe(12)
    expect(hashHomepageTag('')).toBe(0)
    const rgb = getHomepageTagColorRgb('fantasy')
    expect(rgb).toMatch(/^\d{1,3}, \d{1,3}, \d{1,3}$/)
    expect(getHomepageTagColorRgb('fantasy')).toBe(rgb)
    const slots = new Set(Array.from({ length: 200 }, (_, index) => getHomepageTagColorRgb(`tag-${index}`)))
    expect(slots.size).toBeLessThanOrEqual(HOMEPAGE_TAG_COLOR_SLOTS)
  })

  test('avatar urls prefer the image row and fall back to the character avatar route', () => {
    expect(getHomepageAvatarUrl('c1', 'img 1')).toBe('/api/v1/images/img%201?size=lg')
    expect(getHomepageAvatarUrl('c 1', null)).toBe('/api/v1/characters/c%201/avatar?size=lg')
  })
})

describe('homepage suite model: selection and panel clamps', () => {
  test('resolveHomepageSelectedId keeps a visible last selection and otherwise takes the first row', () => {
    const characters = [{ id: 'c1' }, { id: 'c2' }]
    expect(resolveHomepageSelectedId('c2', characters)).toBe('c2')
    expect(resolveHomepageSelectedId('gone', characters)).toBe('c1')
    expect(resolveHomepageSelectedId(null, [])).toBeNull()
  })

  test('panel width and image height clamp to the core bounds', () => {
    expect(clampHomepagePanelWidth(100)).toBe(360)
    expect(clampHomepagePanelWidth(9999)).toBe(720)
    expect(clampHomepagePanelWidth(500.4)).toBe(500)
    expect(clampHomepagePanelImageHeight(10)).toBe(180)
    expect(clampHomepagePanelImageHeight(9999)).toBe(560)
  })
})

describe('homepage suite model: preview image fitting', () => {
  test('fitHomepagePreviewImageSize keeps the aspect ratio under the preferred height', () => {
    expect(fitHomepagePreviewImageSize({
      frameWidth: 400,
      naturalWidth: 800,
      naturalHeight: 1000,
      preferredMaxHeight: 320,
      absoluteMaxHeight: 560,
    })).toEqual({ width: 256, height: 320, aspectRatio: 0.8, stableWidth: 256 })
  })

  test('fitHomepagePreviewImageSize shrinks to the available height but keeps the stable width', () => {
    expect(fitHomepagePreviewImageSize({
      frameWidth: 400,
      naturalWidth: 800,
      naturalHeight: 1000,
      availableHeight: 200,
      preferredMaxHeight: 320,
      absoluteMaxHeight: 560,
    })).toEqual({ width: 160, height: 200, aspectRatio: 0.8, stableWidth: 256 })
  })

  test('fitHomepagePreviewImageSize returns null for an empty frame or image', () => {
    expect(fitHomepagePreviewImageSize({
      frameWidth: 0,
      naturalWidth: 800,
      naturalHeight: 1000,
      preferredMaxHeight: 320,
      absoluteMaxHeight: 560,
    })).toBeNull()
    expect(scaleHomepagePreviewImageWidth(0, 1, 300)).toBe(1)
  })

  test('fitHomepagePreviewPaneWidth uses the manual maximum until an image width is known', () => {
    expect(fitHomepagePreviewPaneWidth({ imageWidth: null, metadataMinWidth: 300, chromeWidth: 20, manualMaxWidth: 720 })).toBe(720)
    expect(fitHomepagePreviewPaneWidth({ imageWidth: 200, metadataMinWidth: 300, chromeWidth: 20, manualMaxWidth: 720 })).toBe(320)
    expect(fitHomepagePreviewPaneWidth({ imageWidth: 600, metadataMinWidth: 300, chromeWidth: 20, manualMaxWidth: 720 })).toBe(620)
  })

  test('getHomepagePreviewStableFrameWidth takes the smaller of the panel and the viewport', () => {
    expect(getHomepagePreviewStableFrameWidth({ panelMaxWidth: 720, layoutViewportWidth: 1000, gutter: 48, chromeWidth: 20 })).toBe(700)
    expect(getHomepagePreviewStableFrameWidth({ panelMaxWidth: 720, layoutViewportWidth: 400, gutter: 48, chromeWidth: 20 })).toBe(332)
  })

  test('getHomepagePreviewAvailableImageHeightWithGrowth adds remaining panel growth', () => {
    expect(getHomepagePreviewAvailableImageHeightWithGrowth(500, 100, 12, 300, 400)).toBe(488)
    expect(getHomepagePreviewAvailableImageHeightWithGrowth(500, 100, 12, 300, Number.POSITIVE_INFINITY)).toBe(388)
  })
})
