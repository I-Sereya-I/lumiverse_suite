import { describe, expect, test } from 'bun:test'

import { SUITE_STYLES } from '../../src/modules/lorebook_workspace/suite/styles'

/** The rule whose selector list starts with `selector`, up to its closing brace. */
function ruleFor(selector: string): string {
  const start = SUITE_STYLES.indexOf(`${selector}{`)
  expect(start).toBeGreaterThanOrEqual(0)
  return SUITE_STYLES.slice(start, SUITE_STYLES.indexOf('}', start) + 1)
}

describe('lorebook workspace suite stylesheet', () => {
  test('root rules use a compound selector so they match the workspace root itself', () => {
    expect(SUITE_STYLES).toContain('.lw-suite.lw-workspace{')
    // The root carries `.lw-suite` on the same node, so a descendant selector never matches it.
    // Children such as `.lw-suite .lw-workspace-head` are fine; only the root name itself is checked.
    expect(SUITE_STYLES).not.toMatch(/\.lw-suite \.lw-workspace(?![\w-])/)
  })

  test('the enhanced workspace covers the same area as core\'s full-screen overlay', () => {
    const rule = ruleFor('.lw-suite.lw-workspace[data-lumiverse-lorebook-mode=enhanced]')
    expect(rule).toContain('position:fixed')
    expect(rule).toContain('inset:0')
    expect(rule).toContain('width:calc(100vw / var(--lumiverse-ui-scale,1))')
    expect(rule).toContain('height:var(--app-scaled-viewport-height,calc(100dvh / var(--lumiverse-ui-scale,1)))')
  })

  test('the half workspace fills its mount area instead of a fixed size', () => {
    const rule = ruleFor('.lw-suite.lw-workspace')
    expect(rule).toContain('width:100%')
    expect(rule).toContain('height:100%')
    expect(rule).toContain('display:flex')
  })

  test('the workspace body is a two-pane grid that can shrink', () => {
    const rule = ruleFor('.lw-suite .lw-workspace-body')
    expect(rule).toContain('grid-template-columns:minmax(0,1.1fr) minmax(0,1fr)')
    expect(rule).toContain('min-height:0')
  })

  test('the in-page layout is a two-column grid with a bounded height', () => {
    const rule = ruleFor('.lw-suite.lw-inpage')
    expect(rule).toContain('display:grid')
    expect(rule).toContain('grid-template-columns:minmax(0,1.15fr) minmax(0,1fr)')
    expect(rule).toContain('height:min(72vh,720px)')
  })

  test('the entry table is laid out with fixed columns and a minimum width', () => {
    expect(SUITE_STYLES).toContain('table.lw-entries{width:100%;min-width:720px;')
    expect(SUITE_STYLES).toContain('table-layout:fixed')
    expect(SUITE_STYLES).toContain('.lw-suite .lw-entries .lw-col-keys{width:24%}')
  })

  test('colours come from host variables with fallbacks, never fixed page colours alone', () => {
    expect(SUITE_STYLES).toContain('--lw-bg:var(--lumiverse-bg,#1c1826)')
    expect(SUITE_STYLES).toContain('--lw-primary:var(--lumiverse-primary,#9370db)')
  })
})
