import { describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { LUCIDE_ICON_NODES } from '../../src/modules/quick_toolbar/suite-icon-paths'
import {
  createSuiteIconElement,
  resolveSuiteIcon,
  SUITE_ICON_BY_KEY,
  SUITE_ICON_STROKE_WIDTH,
  suiteIconSize,
} from '../../src/modules/quick_toolbar/suite-icons'
import { createSuiteToolbarView, type SuiteToolbarModel } from '../../src/modules/quick_toolbar/suite-renderer'

const dom = new JSDOM('<!doctype html><html><body></body></html>')
const doc = dom.window.document

/** Extension and Suite-module icon names that the catalog can carry in iconName. */
const DECLARED_NAMES = [
  'waypoints',
  'book',
  'image',
  'settings',
  'sparkles',
  'message-square',
  'users',
  'map',
  'split-panel',
  'workspace-maximize',
  'gauge',
]

describe('suite icon resolution', () => {
  test('every built-in key maps to lucide geometry that actually exists', () => {
    for (const key of Object.keys(SUITE_ICON_BY_KEY)) {
      const resolution = resolveSuiteIcon(key)
      expect(resolution.kind).toBe('lucide')
      if (resolution.kind === 'lucide') expect(LUCIDE_ICON_NODES[resolution.name]).toBeDefined()
    }
  })

  test('every declared extension and Suite icon name resolves to lucide geometry', () => {
    for (const name of DECLARED_NAMES) {
      const resolution = resolveSuiteIcon('lumiverse_suite.example', name)
      expect(resolution.kind).toBe('lucide')
    }
  })

  test('PascalCase names from extensions resolve to the kebab-case lucide icon', () => {
    expect(resolveSuiteIcon('ext.x', 'MessageSquare')).toEqual({ kind: 'lucide', name: 'message-square' })
    expect(resolveSuiteIcon('ext.x', 'Gauge')).toEqual({ kind: 'lucide', name: 'gauge' })
  })

  test('split-panel and workspace-maximize map to the icons core uses for the same actions', () => {
    expect(resolveSuiteIcon('x', 'split-panel')).toEqual({ kind: 'lucide', name: 'columns-2' })
    expect(resolveSuiteIcon('x', 'workspace-maximize')).toEqual({ kind: 'lucide', name: 'maximize-2' })
  })

  test('a declared iconName wins over the built-in key map', () => {
    expect(resolveSuiteIcon('characters', 'map')).toEqual({ kind: 'lucide', name: 'map' })
  })

  test('a URL iconName is never used as a lookup and falls back to the key map', () => {
    expect(resolveSuiteIcon('profile', 'https://example.com/icon.svg')).toEqual({ kind: 'lucide', name: 'user' })
  })

  test('an unknown key and no usable iconName produce the generic dot', () => {
    expect(resolveSuiteIcon('ext.unknown.thing')).toEqual({ kind: 'dot' })
    expect(resolveSuiteIcon('ext.unknown.thing', 'not-a-real-icon')).toEqual({ kind: 'dot' })
    expect(resolveSuiteIcon('constructor')).toEqual({ kind: 'dot' })
  })

  test('the generated table carries real geometry, not placeholders', () => {
    expect(LUCIDE_ICON_NODES.plus).toEqual([['path', { d: 'M5 12h14' }], ['path', { d: 'M12 5v14' }]])
  })
})

describe('suite icon elements', () => {
  test('lucide icons are inline SVG with core stroke width, no text, and no lucide-* class', () => {
    const svg = createSuiteIconElement(doc, resolveSuiteIcon('chat.new'), 14)
    expect(svg.tagName.toLowerCase()).toBe('svg')
    expect(svg.getAttribute('stroke-width')).toBe(String(SUITE_ICON_STROKE_WIDTH))
    expect(SUITE_ICON_STROKE_WIDTH).toBe(1.75)
    expect(svg.getAttribute('width')).toBe('14')
    expect(svg.getAttribute('height')).toBe('14')
    expect(svg.getAttribute('stroke')).toBe('currentColor')
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
    expect(svg.children.length).toBeGreaterThan(0)
    expect(svg.textContent).toBe('')
    expect(Array.from(svg.classList).some(name => name.startsWith('lucide-'))).toBe(false)
  })

  test('the dot fallback is an SVG circle, not a letter', () => {
    const svg = createSuiteIconElement(doc, { kind: 'dot' }, 14)
    expect(svg.getAttribute('data-quick-toolbar-icon')).toBe('dot')
    expect(svg.querySelector('circle')).not.toBeNull()
    expect(svg.textContent).toBe('')
  })

  test('icon size is core\'s v2IconSize in V2 and 16 in V1', () => {
    expect(suiteIconSize('v2')).toBe(28)
    expect(suiteIconSize('v2', 16)).toBe(16)
    expect(suiteIconSize('v1', 16)).toBe(16)
  })

  test('toolbar buttons render an icon glyph, never a first-letter glyph', () => {
    const view = createSuiteToolbarView(doc.body, { onInvoke() {}, onVisibility() {}, onMove() {}, onDragEnd() {} })
    doc.body.append(view.element)
    const model: SuiteToolbarModel = {
      variant: 'v2',
      items: [
        { key: 'profile', label: 'Profile', pressed: false, hidden: false },
        { key: 'ext.unknown.thing', label: 'Zebra', pressed: false, hidden: false },
      ],
      customizable: [],
      labels: false,
      density: 'comfortable',
      rect: { x: 0, y: 0 },
      iconSize: 28,
      labelTextSize: 11,
      fill: false,
    }
    view.update(model)

    const profileGlyph = view.element.querySelector('[data-quick-toolbar-action="profile"] .lumiverse-quick-toolbar__glyph')!
    expect(profileGlyph.querySelector('svg')?.getAttribute('data-quick-toolbar-icon')).toBe('user')
    expect(profileGlyph.textContent).toBe('')

    const zebraGlyph = view.element.querySelector('[data-quick-toolbar-action="ext.unknown.thing"] .lumiverse-quick-toolbar__glyph')!
    expect(zebraGlyph.querySelector('svg')?.getAttribute('data-quick-toolbar-icon')).toBe('dot')
    expect(zebraGlyph.textContent).toBe('')
    view.destroy()
  })
})
