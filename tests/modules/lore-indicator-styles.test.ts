import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { LORE_INDICATOR_CSS } from '../../src/modules/lore_indicator/styles'

describe('lore indicator stylesheet', () => {
  test('the injected string matches lore-indicator.css, so the authoring source cannot drift', () => {
    const source = readFileSync(join(import.meta.dir, '../../src/modules/lore_indicator/lore-indicator.css'), 'utf8')
    // Template literals store line breaks as LF; compare on that normalized form.
    expect(LORE_INDICATOR_CSS).toBe(source.split('\r\n').join('\n'))
  })

  test('every top-level rule is scoped to the lore indicator', () => {
    const css = LORE_INDICATOR_CSS.replace(/\/\*[\s\S]*?\*\//g, '')
    const selectors = css.split('}')
      .map(block => block.split('{')[0]?.trim())
      .filter((selector): selector is string => Boolean(selector) && !selector.startsWith('@'))
    expect(selectors.length).toBeGreaterThan(0)
    for (const selector of selectors) {
      expect(selector.includes('lore_indicator') || selector.includes('lumiverse-lore-indicator__')).toBe(true)
    }
  })
})
