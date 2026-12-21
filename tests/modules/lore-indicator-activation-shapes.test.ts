import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'

import { normalizeLoreActivationPayload } from '../../src/modules/lore_indicator/activation-adapter'
import { createLorePanel } from '../../src/modules/lore_indicator/panel'
import { createV4BottomStrip, type LoreGeometryPort } from '../../src/modules/lore_indicator/variants'
import { defaultLoreIndicatorSettings } from '../../src/modules/lore_indicator/settings-model'
import { NEUTRAL_ACTIVATION_MARKER, activationMarker, provenanceLabel } from '../../src/modules/lore_indicator/utils'

// The row shape core sends today on WORLD_INFO_ACTIVATED: only `source` identifies
// the trigger, and there is no activationType, activationProvenance or activationOrder.
const coreRows = [
  { id: 'appearance', comment: 'Appearance Display', keys: ['look'], source: 'keyword', bookId: 'book-1', bookName: 'Book One', estimatedTokens: 10 },
  { id: 'mei', comment: 'Mei Xuanhua', keys: ['mei'], source: 'vector', score: 0.81, bookId: 'book-1', bookName: 'Book One', estimatedTokens: 20 },
  { id: 'unrecorded', comment: 'No Trigger Field', keys: [], source: 'keyword', bookId: 'book-2', bookName: 'Book Two', estimatedTokens: 5 },
]
const coreStats = { estimatedTokens: 35, recursionPassesUsed: 0, totalActivated: 3, keywordActivated: 2, vectorActivated: 1 }

const geometry: LoreGeometryPort = {
  layoutViewportSize: () => ({ width: 1200, height: 800 }),
  layoutElementRect: () => ({ x: 40, y: 700, width: 1100, height: 32 }),
  layoutElementSize: () => ({ width: 72, height: 32 }),
  toLayoutDelta: (x, y) => ({ x, y }),
  readPointer: () => ({ x: 0, y: 0 }),
}

let dom: JSDOM

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://lumiverse.test/' })
})

afterEach(() => dom.window.close())

describe('lore activation adapter accepts every emitted row shape', () => {
  test('keeps the H13 activationProvenance origin for each trigger', () => {
    const result = normalizeLoreActivationPayload({
      entries: [
        { id: 'c', activationOrder: 0, activationProvenance: { origin: 'constant' } },
        { id: 's', activationOrder: 1, activationProvenance: { origin: 'sticky' } },
        { id: 'k', activationOrder: 2, activationProvenance: { origin: 'keyword', activationPass: 1, matchedPrimaryKeys: ['moon'], matchedSecondaryKeys: [] } },
        { id: 'v', activationOrder: 3, activationProvenance: { origin: 'vector' } },
      ],
      stats: { estimatedTokens: 1 },
    })
    expect(result?.entries.map((entry) => [entry.id, entry.provenance.origin])).toEqual([
      ['c', 'constant'],
      ['s', 'sticky'],
      ['k', 'keyword'],
      ['v', 'vector'],
    ])
  })

  test('reads the legacy bare activationType shape', () => {
    const result = normalizeLoreActivationPayload({
      entries: [
        { id: 'c', activationOrder: 0, activationType: 'constant' },
        { id: 's', activationOrder: 1, activationType: 'sticky' },
        { id: 'k', activationOrder: 2, activationType: 'keyword' },
        { id: 'v', activationOrder: 3, activationType: 'vector' },
      ],
      stats: { estimatedTokens: 1 },
    })
    expect(result?.entries.map((entry) => entry.provenance.origin)).toEqual(['constant', 'sticky', 'keyword', 'vector'])
  })

  test('keeps core rows that only carry source instead of rejecting the whole payload', () => {
    const result = normalizeLoreActivationPayload({ entries: coreRows, stats: coreStats })
    expect(result).not.toBeNull()
    expect(result?.entries.map((entry) => entry.id)).toEqual(['appearance', 'mei', 'unrecorded'])
    expect(result?.entries.map((entry) => entry.activationOrder)).toEqual([0, 1, 2])
    expect(result?.entries.map((entry) => entry.provenance.origin)).toEqual(['unknown', 'vector', 'unknown'])
    expect(result?.entries[1].score).toBe(0.81)
    expect(result?.stats).toMatchObject({ totalActivated: 3, keywordActivated: 2, vectorActivated: 1 })
  })

  test('does not guess constant, sticky or keyword from a keyword source', () => {
    const result = normalizeLoreActivationPayload({ entries: [coreRows[0]], stats: coreStats })
    expect(result?.entries[0].provenance).toEqual({ origin: 'unknown' })
  })

  test('still rejects an explicit invalid order or malformed provenance', () => {
    expect(normalizeLoreActivationPayload({ entries: [{ id: 'bad', activationOrder: -1, activationType: 'constant' }] })).toBeNull()
    expect(normalizeLoreActivationPayload({ entries: [{ id: 'bad', activationOrder: 'first', source: 'vector' }] })).toBeNull()
    expect(normalizeLoreActivationPayload({
      entries: [{ id: 'bad', activationOrder: 0, activationProvenance: { origin: 'keyword', activationPass: '0', matchedPrimaryKeys: [], matchedSecondaryKeys: [] } }],
    })).toBeNull()
  })
})

describe('lore activation trigger markers', () => {
  test('marks only recorded vector activations with V', () => {
    expect(activationMarker('vector')).toBe('V')
    expect(activationMarker('constant')).toBe('C')
    expect(activationMarker('sticky')).toBe('S')
    expect(activationMarker('keyword')).toBe('K')
    expect(activationMarker('unknown')).toBe(NEUTRAL_ACTIVATION_MARKER)
    expect(activationMarker('unknown')).not.toBe('V')
  })

  test('labels an unrecorded trigger without claiming it was semantic', () => {
    const [, , unrecorded] = normalizeLoreActivationPayload({ entries: coreRows, stats: coreStats })!.entries
    expect(provenanceLabel(unrecorded.provenance)).toBe('Trigger not recorded')
  })
})

describe('lore activation rendering of unrecorded triggers', () => {
  function renderCompact(markerMode: 'letters' | 'icons') {
    const normalized = normalizeLoreActivationPayload({ entries: coreRows, stats: coreStats })!
    const settings = defaultLoreIndicatorSettings()
    settings.v2.markerMode = markerMode
    const panel = createLorePanel({
      document: dom.window.document,
      mode: 'compact',
      entries: normalized.entries,
      stats: normalized.stats,
      settings,
    })
    dom.window.document.body.append(panel.element)
    return panel
  }

  test('shows the neutral marker, not V, for a row with no recorded trigger', () => {
    const panel = renderCompact('letters')
    const marker = (id: string) => panel.element.querySelector(`[data-entry-id="${id}"] .lumiverse-lore-indicator__marker`)?.textContent
    expect(marker('unrecorded')).toBe(NEUTRAL_ACTIVATION_MARKER)
    expect(marker('mei')).toBe('V')
    expect(marker('appearance')).toBe(NEUTRAL_ACTIVATION_MARKER)
    panel.destroy()
  })

  test('uses the neutral icon in icon marker mode for unrecorded rows', () => {
    const panel = renderCompact('icons')
    const marker = panel.element.querySelector('[data-entry-id="unrecorded"] .lumiverse-lore-indicator__marker') as HTMLElement
    expect(marker.querySelector('svg')).not.toBeNull()
    expect(marker.querySelector('.lumiverse-lore-indicator__type-icon')?.getAttribute('data-activation')).toBe('unknown')
    expect(marker.textContent).not.toBe('V')
    panel.destroy()
  })

  test('V4 strip counts are derived from rows and agree with the markers', () => {
    const mount = dom.window.document.createElement('div')
    mount.setAttribute('data-spindle-extension-root', '00000000-0000-0000-0000-000000000002')
    dom.window.document.body.append(mount)
    const normalized = normalizeLoreActivationPayload({ entries: coreRows, stats: coreStats })!
    const controller = createV4BottomStrip({
      document: dom.window.document,
      mount,
      entries: normalized.entries,
      stats: normalized.stats,
      settings: defaultLoreIndicatorSettings(),
      geometry,
    })
    const title = (id: string) => controller.element.querySelector<HTMLElement>(`[data-item-id="${id}"]`)?.title
    expect(title('vector')).toBe('1 vector')
    expect(title('constant')).toBe('0 constant')
    expect(title('keyword')).toBe('0 keyword')
    controller.destroy()
  })

  test('V4 strip counts H13 constant, keyword and vector rows', () => {
    const mount = dom.window.document.createElement('div')
    mount.setAttribute('data-spindle-extension-root', '00000000-0000-0000-0000-000000000003')
    dom.window.document.body.append(mount)
    const normalized = normalizeLoreActivationPayload({
      entries: [
        { id: 'c', activationOrder: 0, activationProvenance: { origin: 'constant' } },
        { id: 'k', activationOrder: 1, activationProvenance: { origin: 'keyword', activationPass: 0, matchedPrimaryKeys: ['moon'], matchedSecondaryKeys: [] } },
        { id: 'v', activationOrder: 2, activationProvenance: { origin: 'vector' } },
      ],
      stats: { estimatedTokens: 1, recursionPassesUsed: 2 },
    })!
    const controller = createV4BottomStrip({
      document: dom.window.document,
      mount,
      entries: normalized.entries,
      stats: normalized.stats,
      settings: defaultLoreIndicatorSettings(),
      geometry,
    })
    const title = (id: string) => controller.element.querySelector<HTMLElement>(`[data-item-id="${id}"]`)?.title
    expect([title('constant'), title('keyword'), title('vector'), title('passes')]).toEqual(['1 constant', '1 keyword', '1 vector', '2 passes'])
    controller.destroy()
  })
})
