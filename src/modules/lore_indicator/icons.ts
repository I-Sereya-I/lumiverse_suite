import type { LoreActivationOrigin } from './models'

/**
 * Inline lucide-style glyphs, hand-authored on a 24x24 grid with stroke = currentColor.
 * They are constant strings in this file, never built from entry or chat content.
 */
const SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
const SVG_CLOSE = '</svg>'

const GLYPHS: Record<LoreActivationOrigin, string> = {
  // Constant: infinity, always on.
  constant: '<path d="M6 16c-2.2 0-4-1.8-4-4s1.8-4 4-4c2.5 0 4.5 4 6 6s3.5 6 6 6c2.2 0 4-1.8 4-4s-1.8-4-4-4c-2.5 0-4.5 4-6 6s-3.5 6-6 6z"/>',
  // Sticky: clock, carried over by timed effect.
  sticky: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>',
  // Keyword: key, matched by text.
  keyword: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.8-9.8"/><path d="m17 7 3 3"/><path d="m15 9 2 2"/>',
  // Vector: sparkle, matched by embedding similarity.
  vector: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/>',
  // Unknown: neutral dot, trigger not recorded.
  unknown: '<circle cx="12" cy="12" r="3" fill="currentColor"/>',
}

/** Full inline SVG markup for a trigger type. */
export function triggerIconSvg(origin: LoreActivationOrigin): string {
  return `${SVG_OPEN}${GLYPHS[origin]}${SVG_CLOSE}`
}

/** Book glyph used by the indicator trigger and the compact book headings. */
export function bookIconSvg(): string {
  return `${SVG_OPEN}<path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z"/>${SVG_CLOSE}`
}

const TRIGGER_TITLES: Record<LoreActivationOrigin, string> = {
  constant: 'Constant: always active',
  sticky: 'Sticky: carried over by a timed effect',
  keyword: 'Keyword: matched recent chat text',
  vector: 'Vector: matched by similarity',
  unknown: 'Trigger not recorded',
}

/** Create a 16px icon element for a trigger type; the element is detached and safe to append. */
export function createTriggerIcon(document: Document, origin: LoreActivationOrigin, color: string): HTMLElement {
  const holder = document.createElement('span')
  holder.className = 'lumiverse-lore-indicator__type-icon'
  holder.dataset.activation = origin
  holder.title = TRIGGER_TITLES[origin]
  holder.style.color = color
  holder.innerHTML = triggerIconSvg(origin)
  return holder
}
