import { describe, expect, test } from 'bun:test'
import type { QuickToolbarSurface } from '../../src/modules/quick_toolbar/host-adapter'
import { CORE_DESIGN_DEFAULT_IDS } from '../../src/modules/quick_toolbar/core-ids'
import {
  CORE_ACTION_ALIASES,
  CORE_NATIVE_UNSUPPORTED_ACTION_IDS,
  buildSuiteToolbarCatalog,
} from '../../src/modules/quick_toolbar/suite-catalog'
import {
  DEFAULT_QUICK_TOOLBAR_RENDERER,
  QUICK_TOOLBAR_RENDERER_SETTINGS_KEY,
  normalizeQuickToolbarRenderer,
} from '../../src/modules/quick_toolbar/renderer-mode'
import {
  QUICK_TOOLBAR_SUITE_LAYOUT_KEY,
  applyQuickToolbarLayoutChange,
  customizeActionKeys,
  normalizeSuiteLayout,
  resolveQuickToolbarSuiteState,
  visibleActionKeys,
} from '../../src/modules/quick_toolbar/suite-layout'
import { countFittingWidths, splitForOverflow } from '../../src/modules/quick_toolbar/suite-overflow'

describe('quick toolbar renderer mode', () => {
  test('defaults to the core renderer and only an explicit suite value opts in', () => {
    expect(DEFAULT_QUICK_TOOLBAR_RENDERER).toBe('core')
    expect(QUICK_TOOLBAR_RENDERER_SETTINGS_KEY).toBe('quick_toolbar:renderer')
    expect(normalizeQuickToolbarRenderer(undefined)).toBe('core')
    expect(normalizeQuickToolbarRenderer(null)).toBe('core')
    expect(normalizeQuickToolbarRenderer('bogus')).toBe('core')
    expect(normalizeQuickToolbarRenderer('suite')).toBe('suite')
    expect(normalizeQuickToolbarRenderer('core')).toBe('core')
  })
})

describe('quick toolbar suite layout state', () => {
  test('a blob that is not loaded resolves to core\'s design defaults, never to a literal stock list', () => {
    const state = resolveQuickToolbarSuiteState(undefined)
    expect(state.variant).toBe('v2')
    expect(state.enabled).toBe(true)
    expect(state.coreDocked).toBe(false)
    expect(state.order).toEqual([...CORE_DESIGN_DEFAULT_IDS])
    expect(state.hidden).toEqual([])
  })

  test('derives variant, placement, hidden set and rect from a core-shaped blob', () => {
    const state = resolveQuickToolbarSuiteState({
      enabled: true,
      variant: 'v1-free',
      quickToolbarPlacement: 'chat_top_dock',
      visibleTabIds: ['profile', 'presets'],
      iconOrder: ['presets', 'profile', 'settings'],
      rectVersion: 1,
      rect: { x: 10, y: 20, width: 300, height: 40 },
    })
    expect(state.variant).toBe('v1')
    expect(state.coreDocked).toBe(true)
    expect(state.order).toEqual(['presets', 'profile', 'settings'])
    expect(state.hidden).toEqual(['settings'])
    expect(state.rect).toEqual({ x: 10, y: 20, width: 300, height: 40 })
  })

  test('the Suite overlay wins only for the fields it edited', () => {
    const canonical = {
      variant: 'v2-settings-adjacent',
      visibleTabIds: ['profile', 'presets'],
      iconOrder: ['profile', 'presets'],
      rectVersion: 1,
      rect: { x: 10, y: 20, width: 0, height: 0 },
    }
    const state = resolveQuickToolbarSuiteState(canonical, { actionOrder: ['presets'], hiddenActionIds: [] })
    expect(state.order).toEqual(['presets'])
    expect(state.hidden).toEqual([])
    expect(state.rect).toEqual({ x: 10, y: 20, width: 0, height: 0 })

    const moved = resolveQuickToolbarSuiteState(canonical, { rect: { x: 99, y: 7 } })
    expect(moved.rect).toEqual({ x: 99, y: 7, width: 0, height: 0 })
    expect(moved.order).toEqual(['profile', 'presets'])
  })

  test('drops malformed overlay fields field by field', () => {
    expect(normalizeSuiteLayout(null)).toBeUndefined()
    expect(normalizeSuiteLayout({ actionOrder: ['a', 1, '  ', 'a'], hiddenActionIds: 'x', rect: { x: 'no', y: 2 } })).toEqual({ actionOrder: ['a'] })
    expect(normalizeSuiteLayout({ rect: { x: 4, y: 5 } })).toEqual({ rect: { x: 4, y: 5 } })
  })

  test('visible actions keep persisted order and skip hidden or unknown ids', () => {
    const state = resolveQuickToolbarSuiteState(undefined, { actionOrder: ['a', 'b', 'c', 'missing'], hiddenActionIds: ['b'] })
    expect(visibleActionKeys(state, ['a', 'b', 'c'])).toEqual(['a', 'c'])
  })

  test('customize listing puts ordered ids first and unseen catalog ids last', () => {
    const state = resolveQuickToolbarSuiteState(undefined, { actionOrder: ['b', 'a'] })
    expect(customizeActionKeys(state, ['a', 'b', 'c'])).toEqual(['b', 'a', 'c'])
  })

  test('visibility changes add never-ordered catalog ids as hidden first', () => {
    const state = resolveQuickToolbarSuiteState(undefined, { actionOrder: ['a'], hiddenActionIds: [] })
    const hidden = applyQuickToolbarLayoutChange(state, undefined, { type: 'visibility', key: 'b', visible: false, catalogKeys: ['a', 'b'] })
    expect(hidden.actionOrder).toEqual(['a', 'b'])
    expect(hidden.hiddenActionIds).toEqual(['b'])

    const shown = applyQuickToolbarLayoutChange(resolveQuickToolbarSuiteState(undefined, hidden), hidden, { type: 'visibility', key: 'b', visible: true, catalogKeys: ['a', 'b'] })
    expect(shown.hiddenActionIds).toEqual([])
  })

  test('move swaps with the nearest visible neighbour and keeps hidden entries in place', () => {
    const state = resolveQuickToolbarSuiteState(undefined, { actionOrder: ['a', 'b', 'c'], hiddenActionIds: [] })
    const next = applyQuickToolbarLayoutChange(state, undefined, { type: 'move', key: 'c', direction: 'up', visibleIds: ['a', 'b', 'c'], catalogKeys: ['a', 'b', 'c'] })
    expect(next.actionOrder).toEqual(['a', 'c', 'b'])
  })

  test('a rect change writes only the rect so order keeps following the canonical blob', () => {
    const state = resolveQuickToolbarSuiteState({ visibleTabIds: ['a'], iconOrder: ['a'] })
    const next = applyQuickToolbarLayoutChange(state, undefined, { type: 'rect', x: 5, y: 6 })
    expect(next).toEqual({ rect: { x: 5, y: 6 } })
    expect(QUICK_TOOLBAR_SUITE_LAYOUT_KEY).toBe('quick_toolbar:suiteLayout')
  })
})

describe('quick toolbar overflow fitting', () => {
  test('counts the leading items that fit while reserving room for the overflow control', () => {
    expect(countFittingWidths([100, 100, 100, 100], 350, 40)).toBe(3)
    expect(countFittingWidths([100, 100], 1000, 40)).toBe(2)
  })

  test('an unmeasured container shows everything', () => {
    expect(countFittingWidths([100, 100, 100], 0, 40)).toBe(3)
    expect(countFittingWidths([100, 100, 100], Number.NaN, 40)).toBe(3)
  })

  test('splits the list into visible and overflow halves', () => {
    expect(splitForOverflow(['a', 'b', 'c'], 1)).toEqual({ visible: ['a'], overflow: ['b', 'c'] })
    expect(splitForOverflow(['a', 'b'], 5)).toEqual({ visible: ['a', 'b'], overflow: [] })
    expect(splitForOverflow(['a', 'b'], Number.NaN)).toEqual({ visible: ['a', 'b'], overflow: [] })
  })
})

describe('quick toolbar suite catalog', () => {
  const surfaces: QuickToolbarSurface[] = [
    { kind: 'drawer_tab', id: 'profile', label: 'Profile' },
    { kind: 'settings_tab', id: 'productivity', label: 'Productivity' },
    { kind: 'command', id: 'action-manage-chats', label: 'Manage Chats' },
    { kind: 'command', id: 'action-new-chat', label: 'New Chat' },
    { kind: 'ext_command', id: 'ext-cmd-ext-1-open', label: 'Open', owner: 'ext-1' },
    { kind: 'input_bar_action', id: 'spindle:suite-uuid:action:lumiverse_suite.lorebook.open_half:4', label: 'Lorebook', owner: 'suite-uuid' },
    { kind: 'input_bar_action', id: 'spindle:ext-1:action:quick-action:9', label: 'Quick action', owner: 'ext-1' },
    { kind: 'modal', id: 'character_editor', label: 'Character' },
    { kind: 'route', id: '/characters/:id', label: 'Route' },
    { kind: 'drawer_tab', id: 'hidden-drawer', label: 'Hidden', invocable: false },
    { kind: 'command', id: 'profile', label: 'Duplicate id' },
  ]

  test('keys entries by core\'s own ids and skips route, modal and non-invocable entries', () => {
    const keys = buildSuiteToolbarCatalog(surfaces).map(entry => entry.key)
    expect(keys).toEqual(expect.arrayContaining([
      'profile',
      'settings:productivity',
      'settings',
      'lumiverse_suite.lorebook.open_half',
      'ext-action:["input","ext-1","quick-action"]',
      'command:ext-cmd-ext-1-open',
      'command:action-new-chat',
      'chat.manage',
      'chat.new',
      'command:profile',
    ]))
    expect(keys).not.toContain('character_editor')
    expect(keys).not.toContain('/characters/:id')
    expect(keys).not.toContain('hidden-drawer')
    expect(keys).not.toContain('action-manage-chats')
    expect(keys.filter(key => key === 'profile')).toHaveLength(1)
  })

  test('core chat aliases invoke the public command they map to', () => {
    const manage = buildSuiteToolbarCatalog(surfaces).find(entry => entry.key === 'chat.manage')
    expect(manage?.label).toBe('Manage Chats')
    expect(manage?.target).toMatchObject({ kind: 'command', id: 'action-manage-chats' })
    expect(CORE_ACTION_ALIASES['chat.manage']).toEqual({ kind: 'command', id: 'action-manage-chats' })
  })

  test('core-native actions with no public surface are listed as unsupported and never rendered', () => {
    expect(CORE_NATIVE_UNSUPPORTED_ACTION_IDS).toEqual(expect.arrayContaining([
      'chat.convert-to-group',
      'chat.new-group',
      'chat.authors-note',
      'chat.recompile-memories',
    ]))
    expect(CORE_NATIVE_UNSUPPORTED_ACTION_IDS).not.toContain('chat.scroll-to-top')
    expect(CORE_NATIVE_UNSUPPORTED_ACTION_IDS).not.toContain('chat.settings')
    const keys = buildSuiteToolbarCatalog(surfaces).map(entry => entry.key)
    for (const native of CORE_NATIVE_UNSUPPORTED_ACTION_IDS) expect(keys).not.toContain(native)
  })
})
