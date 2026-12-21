import { describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'

import {
  createHomepageIcon,
  HOMEPAGE_ICON_NODES,
  HOMEPAGE_ICON_STROKE_WIDTH,
  type HomepageIconName,
} from '../../src/modules/homepage_library/suite-icons'

const dom = new JSDOM('<!doctype html><html><body></body></html>')
const doc = dom.window.document
const SVG_NS = 'http://www.w3.org/2000/svg'

/** The icons core's HomepageCharacterLibrary.tsx renders, by the lucide name each one comes from. */
const CORE_ICONS: readonly HomepageIconName[] = ['search', 'settings', 'pin', 'pin-off', 'x', 'pen-line', 'message-square']

describe('homepage library icon geometry', () => {
  test('the table covers exactly the icons core renders in the library', () => {
    expect(Object.keys(HOMEPAGE_ICON_NODES).sort()).toEqual([...CORE_ICONS].sort())
  })

  test('every icon has real drawing nodes with the lucide shape elements', () => {
    for (const name of CORE_ICONS) {
      const nodes = HOMEPAGE_ICON_NODES[name]
      expect(nodes.length).toBeGreaterThan(0)
      for (const [tag, attrs] of nodes) {
        expect(['path', 'circle', 'line', 'rect', 'polyline', 'ellipse']).toContain(tag)
        expect(Object.keys(attrs).length).toBeGreaterThan(0)
      }
    }
  })

  test('the pin-off glyph draws the slash that distinguishes it from the pin glyph', () => {
    expect(HOMEPAGE_ICON_NODES['pin-off']).toContainEqual(['path', { d: 'm2 2 20 20' }])
    expect(HOMEPAGE_ICON_NODES.pin.some(([, attrs]) => attrs.d === 'm2 2 20 20')).toBe(false)
  })

  test('the stroke width is lucide\'s default, which core uses for these icons', () => {
    expect(HOMEPAGE_ICON_STROKE_WIDTH).toBe(2)
  })
})

describe('homepage library icon elements', () => {
  test('an icon is decorative inline SVG sized by the caller, with no text and no lucide-* class', () => {
    const svg = createHomepageIcon(doc, 'search', 14)
    expect(svg.namespaceURI).toBe(SVG_NS)
    expect(svg.tagName.toLowerCase()).toBe('svg')
    expect(svg.getAttribute('width')).toBe('14')
    expect(svg.getAttribute('height')).toBe('14')
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
    expect(svg.getAttribute('fill')).toBe('none')
    expect(svg.getAttribute('stroke')).toBe('currentColor')
    expect(svg.getAttribute('stroke-width')).toBe('2')
    expect(svg.getAttribute('stroke-linecap')).toBe('round')
    expect(svg.getAttribute('stroke-linejoin')).toBe('round')
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('focusable')).toBe('false')
    expect(svg.textContent).toBe('')
    expect(Array.from(svg.classList).some(name => name.startsWith('lucide'))).toBe(false)
    expect(svg.classList.contains('hl-icon')).toBe(true)
  })

  test('each icon carries its name and one SVG child per geometry node, in table order', () => {
    for (const name of CORE_ICONS) {
      const svg = createHomepageIcon(doc, name, 15)
      expect(svg.getAttribute('data-hl-icon')).toBe(name)
      const children = Array.from(svg.children)
      expect(children.map(child => child.namespaceURI)).toEqual(children.map(() => SVG_NS))
      expect(children.map(child => child.tagName.toLowerCase())).toEqual(HOMEPAGE_ICON_NODES[name].map(([tag]) => tag))
      HOMEPAGE_ICON_NODES[name].forEach(([, attrs], index) => {
        for (const [attr, value] of Object.entries(attrs)) {
          expect(children[index]?.getAttribute(attr)).toBe(value)
        }
      })
    }
  })

  test('the pin-off icon has four drawing nodes, one of them the slash', () => {
    const svg = createHomepageIcon(doc, 'pin-off', 15)
    expect(svg.children.length).toBe(4)
    expect(svg.querySelector('path[d="m2 2 20 20"]')).not.toBeNull()
  })
})
