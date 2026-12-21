import { describe, expect, test } from 'bun:test'

import { HOMEPAGE_SUITE_CSS } from '../../src/modules/homepage_library/suite-styles'

const ROOT = '[data-lumiverse-module="homepage_library"]'

/** The sheet without comments, so the selector scan never reads prose as a selector. */
const CSS = HOMEPAGE_SUITE_CSS.replace(/\/\*[\s\S]*?\*\//g, '')

/** Every rule's selector text, with `@media` preludes skipped. */
function selectors(css: string): string[] {
  const found: string[] = []
  for (const match of css.matchAll(/([^{}]+)\{/g)) {
    const prelude = match[1].trim()
    if (prelude.startsWith('@')) continue
    for (const selector of prelude.split(',')) found.push(selector.trim())
  }
  return found
}

/** The declaration block of the rule whose selector list starts with `prefix` (up to and including its `{`). */
function block(prefix: string): string {
  const start = CSS.indexOf(prefix)
  expect(start).toBeGreaterThanOrEqual(0)
  return CSS.slice(start, CSS.indexOf('}', start) + 1)
}

describe('homepage library suite stylesheet', () => {
  test('every selector is scoped under the module root so it cannot leak into the landing page', () => {
    const all = selectors(CSS)
    expect(all.length).toBeGreaterThan(40)
    for (const selector of all) expect(selector.startsWith(ROOT)).toBe(true)
  })

  test('headings keep the host heading size, as core does', () => {
    const rule = block(`${ROOT} .hl-header h2,`)
    expect(rule).toContain('margin: 0')
    expect(rule).not.toContain('font-size')
  })

  test('the shared button uses core\'s border and radius tokens, not the Suite-only medium radius', () => {
    const base = block(`${ROOT} .hl-btn,\n${ROOT} .hl-btn-primary {`)
    expect(base).toContain('border: 1px solid var(--lumiverse-border, ')
    expect(base).toContain('border-radius: var(--lumiverse-radius, 8px)')
    expect(base).toContain('background: transparent')
    expect(base).toContain('font-weight: 500')
    expect(base).not.toContain('radius-md')
  })

  test('the secondary button is small, and the primary button is default size with core\'s contrast colour', () => {
    expect(block(`${ROOT} .hl-btn {`)).toContain('padding: 5px 10px')
    // The shared base rule also ends with `.hl-btn-primary {`, so anchor on the primary rule's first declaration.
    const primary = block(`${ROOT} .hl-btn-primary {\n  padding: 8px 14px;`)
    expect(primary).toContain('padding: 8px 14px')
    expect(primary).toContain('color: var(--lumiverse-primary-contrast, #fff)')
    expect(block(`${ROOT} .hl-btn-primary:hover {`)).toContain('var(--lumiverse-primary-hover')
  })

  test('the Edit button is ghost-styled until hover, and disabled buttons dim like core', () => {
    expect(block(`${ROOT} .hl-btn-ghost {`)).toContain('border-color: transparent')
    const disabled = block(`${ROOT} .hl-btn:disabled,`)
    expect(disabled).toContain('opacity: 0.4')
    expect(disabled).toContain('cursor: not-allowed')
  })

  test('filter chips are pills with a primary-soft active fill', () => {
    expect(block(`${ROOT} .hl-filter {`)).toContain('border-radius: 999px')
    expect(block(`${ROOT} .hl-filter[aria-pressed='true'] {`)).toContain('var(--lumiverse-primary-soft')
  })
})
