/**
 * Inline lucide icons for the connections picker. The geometry is copied from lucide-react
 * v0.468.0, the version core renders, and matches the format of quick_toolbar/suite-icon-paths.ts.
 * Copied rather than imported so this module stays independent of the quick toolbar module.
 * Lucide is distributed under the ISC License (see quick_toolbar/suite-icon-paths.ts for the notice).
 */

type LucideNode = readonly [tag: 'path' | 'line' | 'circle', attrs: Readonly<Record<string, string>>]

export type ConnectionsPickerIconName = 'x' | 'chevron-left' | 'chevron-right' | 'check' | 'link-2' | 'search' | 'settings-2'

const SVG_NS = 'http://www.w3.org/2000/svg'
const ICON_STROKE_WIDTH = 1.75

const NODES: Readonly<Record<ConnectionsPickerIconName, readonly LucideNode[]>> = Object.freeze({
  'x': [['path', { d: 'M18 6 6 18' }], ['path', { d: 'm6 6 12 12' }]],
  'chevron-left': [['path', { d: 'm15 18-6-6 6-6' }]],
  'chevron-right': [['path', { d: 'm9 18 6-6-6-6' }]],
  'check': [['path', { d: 'M20 6 9 17l-5-5' }]],
  'link-2': [
    ['path', { d: 'M9 17H7A5 5 0 0 1 7 7h2' }],
    ['path', { d: 'M15 7h2a5 5 0 1 1 0 10h-2' }],
    ['line', { x1: '8', x2: '16', y1: '12', y2: '12' }],
  ],
  'search': [['circle', { cx: '11', cy: '11', r: '8' }], ['path', { d: 'm21 21-4.3-4.3' }]],
  'settings-2': [
    ['path', { d: 'M20 7h-9' }],
    ['path', { d: 'M14 17H5' }],
    ['circle', { cx: '17', cy: '17', r: '3' }],
    ['circle', { cx: '7', cy: '7', r: '3' }],
  ],
})

/** Builds the decorative inline SVG for a named icon. The element is aria-hidden; the caller labels the control. */
export function createConnectionsPickerIcon(doc: Document, name: ConnectionsPickerIconName, size = 14): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', 'connections-picker__icon')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', String(ICON_STROKE_WIDTH))
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  for (const [tag, attrs] of NODES[name]) {
    const node = doc.createElementNS(SVG_NS, tag)
    for (const [attr, value] of Object.entries(attrs)) node.setAttribute(attr, value)
    svg.append(node)
  }
  return svg
}
