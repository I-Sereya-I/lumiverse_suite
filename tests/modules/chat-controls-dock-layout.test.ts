import { afterEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import type { SuiteModuleContext } from '../../src/suite'
import { createChatControlsModule } from '../../src/modules/chat_controls'
import { DOCK_LAYOUT_CSS } from '../../src/modules/chat_controls/runtime'

// Generic top-dock layout rules. These mirror core fix daa527b5b, which is not in
// staging, and must stay owner-agnostic: no extension ids, no compact marker, no hashed classes.
const STRIP = '[data-spindle-mount="chat_top_dock"][data-spindle-occupied] > [data-dock-request="strip"]'
const HOST_FILL = `${STRIP}:is([data-dock-fill="true"], :has(> [data-spindle-host-surface], > [data-dock-fill="true"]))`
const RAIL_ROOT = '[data-spindle-mount="chat_top_dock"][data-spindle-occupied] > :is([data-spindle-ext-id], [data-spindle-ext], [data-spindle-extension-root]):not([data-dock-fill="true"], :has([data-spindle-host-surface], [data-component="QuickToolbar"], [data-dock-fill="true"]))'
const NATIVE_RIGHT = '[data-spindle-mount="chat_top_dock"][data-native-action-side="right"] > button'
const NATIVE_LEFT = '[data-spindle-mount="chat_top_dock"][data-native-action-side="left"] > button'

const cleanups: Array<() => void> = []
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup() })

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

/** Each rule as { prelude, declarations }; the generic rules use no comma lists at top level. */
function parseRules(css: string): Array<{ prelude: string; declarations: string[] }> {
  return [...stripComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({
    prelude: match[1]!.trim(),
    declarations: match[2]!.split(';').map(part => part.trim()).filter(Boolean),
  }))
}

function styleHarness(options: { granted?: unknown; failStyles?: boolean } = {}) {
  const css: Array<{ text: string; scope: unknown; removed: boolean }> = []
  const context = {
    moduleId: 'chat_controls',
    host: {
      ui: {},
      permissions: {
        getGranted: () => Promise.resolve(options.granted ?? []),
        request: () => Promise.resolve([]),
      },
      events: { on: () => () => undefined },
    },
    styles: {
      add: (text: string, styleOptions: { scope?: string }) => {
        if (options.failStyles) throw new Error('style unavailable')
        const entry = { text, scope: styleOptions.scope, removed: false }
        css.push(entry)
        return () => { entry.removed = true }
      },
    },
  } as unknown as SuiteModuleContext
  return { context, css }
}

/** Staging-shaped top dock: native group, a Quick Toolbar strip wrapper, one extension strip wrapper, one bare extension root, core QT and a direct core button. */
function railDocument(occupied = true) {
  const dom = new JSDOM(`<!doctype html><body>
    <div id="rail" data-spindle-mount="chat_top_dock" data-spindle-scope="chat:x:top-dock" data-dock-request="strip" data-native-action-side="right"${occupied ? ' data-spindle-occupied' : ''}>
      <div id="native" class="nativeDockActions"><button id="native-btn" type="button">Select</button></div>
      <div id="qt" data-spindle-extension-root="qt-root" data-spindle-ext-id="lumiverse_suite" data-dock-request="strip">
        <div data-spindle-host-surface="quick_toolbar.workspace"><div data-surface-id="quick_toolbar.workspace"><button type="button">QT</button></div></div>
      </div>
      <div id="ext" data-spindle-extension-root="ext-root" data-spindle-ext-id="third_party" data-dock-request="strip">
        <div><button data-toolbar-action="a" type="button">A</button><button data-toolbar-action="b" type="button">B</button></div>
      </div>
      <div id="bare" data-spindle-ext-id="no_dock"><span>Inline</span></div>
      <div id="core-qt" data-component="QuickToolbar"><button type="button">Core QT</button></div>
      <button id="direct" type="button">Direct</button>
    </div>
  </body>`)
  cleanups.push(() => dom.window.close())
  const doc = dom.window.document
  const byId = (id: string) => doc.getElementById(id)!
  const matchedIds = (selector: string) => [...doc.querySelectorAll('[id]')]
    .filter(element => element.matches(selector)).map(element => element.id)
  return { doc, rail: byId('rail'), matchedIds }
}

describe('chat_controls dock layout style lifecycle', () => {
  test('module start installs the generic layout globally even without app_manipulation', async () => {
    const h = styleHarness({ granted: [] })
    const module = createChatControlsModule()
    cleanups.push(() => { void module.stop() })
    await module.start(h.context)
    const layout = h.css.filter(entry => entry.text === DOCK_LAYOUT_CSS)
    expect(layout).toHaveLength(1)
    expect(layout[0]!.scope).toBe('global')
    expect(layout[0]!.removed).toBe(false)
    await module.stop()
    expect(layout[0]!.removed).toBe(true)
  })

  test('restarting the module replaces the layout style instead of stacking it', async () => {
    const h = styleHarness()
    const module = createChatControlsModule()
    cleanups.push(() => { void module.stop() })
    await module.start(h.context)
    await module.start(h.context)
    expect(h.css.filter(entry => entry.text === DOCK_LAYOUT_CSS && !entry.removed)).toHaveLength(1)
    await module.stop()
    expect(h.css.every(entry => entry.removed)).toBe(true)
  })

  test('a host that refuses style injection does not stop the module from starting', async () => {
    const h = styleHarness({ failStyles: true })
    const module = createChatControlsModule()
    cleanups.push(() => { void module.stop() })
    await expect(module.start(h.context)).resolves.toBeUndefined()
    await module.stop()
  })
})

describe('chat_controls dock layout CSS', () => {
  test('is exactly the five generic rules, each scoped to an occupied chat_top_dock or its native-side rail', () => {
    expect(parseRules(DOCK_LAYOUT_CSS).map(rule => rule.prelude)).toEqual([STRIP, HOST_FILL, RAIL_ROOT, NATIVE_RIGHT, NATIVE_LEFT])
  })

  test('has no owner allowlist, no compact-marker dependency and no hashed CSS-module class names', () => {
    const css = stripComments(DOCK_LAYOUT_CSS)
    for (const owner of ['prism', 'visual_novel_preview', 'lumiverse_suite', 'unknown_tools', 'data-lcs-', 'data-prism', 'data-vn-']) {
      expect(css).not.toContain(owner)
    }
    expect(css).not.toMatch(/\.(chatToolbar|chatColumnInner|toolbarBtn|nativeDockActions)/)
    expect(css).not.toMatch(/__[A-Za-z0-9]{4,}/)
  })

  test('every declaration is !important so it beats the non-important hashed core rules', () => {
    for (const rule of parseRules(DOCK_LAYOUT_CSS)) {
      expect(rule.declarations.length).toBeGreaterThan(0)
      for (const declaration of rule.declarations) expect(declaration).toMatch(/!important$/)
    }
  })

  test('sizes each strip wrapper to content and lets only the host-surface wrapper fill the rail', () => {
    const rules = parseRules(DOCK_LAYOUT_CSS)
    const strip = rules.find(rule => rule.prelude === STRIP)!.declarations.join(';')
    expect(strip).toContain('flex: 0 0 auto !important')
    expect(strip).toContain('width: auto !important')
    expect(strip).toContain('align-items: center !important')
    expect(strip).toContain('justify-content: flex-start !important')
    expect(strip).not.toMatch(/width:\s*100%/)
    const fill = rules.find(rule => rule.prelude === HOST_FILL)!.declarations.join(';')
    expect(fill).toContain('flex: 1 1 auto !important')
    expect(fill).toContain('width: 100% !important')
    expect(fill).toContain('justify-content: center !important')
    expect(fill).toContain('align-items: stretch !important')
  })

  test('selectors match the staging rail shape: wrappers, host-surface fill, non-shrinking roots and native side order', () => {
    const { matchedIds, rail } = railDocument()
    expect(rail.hasAttribute('data-spindle-occupied')).toBe(true)
    expect(matchedIds(STRIP)).toEqual(['qt', 'ext'])
    expect(matchedIds(HOST_FILL)).toEqual(['qt'])
    expect(matchedIds(RAIL_ROOT)).toEqual(['ext', 'bare'])
    expect(matchedIds(NATIVE_RIGHT)).toEqual(['direct'])
    expect(matchedIds(NATIVE_LEFT)).toEqual([])
  })

  test('a Suite-rendered toolbar root opting in with data-dock-fill fills the rail and may shrink', () => {
    const { doc, matchedIds } = railDocument()
    const suiteQt = doc.createElement('div')
    suiteQt.id = 'suite-qt'
    suiteQt.setAttribute('data-spindle-ext-id', 'lumiverse_suite')
    suiteQt.setAttribute('data-dock-request', 'strip')
    suiteQt.setAttribute('data-dock-fill', 'true')
    doc.getElementById('rail')!.appendChild(suiteQt)
    expect(matchedIds(HOST_FILL)).toEqual(['qt', 'suite-qt'])
    expect(matchedIds(RAIL_ROOT)).not.toContain('suite-qt')
  })

  test('nothing in the rail matches while the mount is unoccupied', () => {
    const { matchedIds } = railDocument(false)
    expect(matchedIds(STRIP)).toEqual([])
    expect(matchedIds(HOST_FILL)).toEqual([])
    expect(matchedIds(RAIL_ROOT)).toEqual([])
  })

  test('native-side rules follow the rail attribute, so a left rail maps buttons to order 1', () => {
    const { rail, matchedIds } = railDocument()
    rail.setAttribute('data-native-action-side', 'left')
    expect(matchedIds(NATIVE_RIGHT)).toEqual([])
    expect(matchedIds(NATIVE_LEFT)).toEqual(['direct'])
    const declared = parseRules(DOCK_LAYOUT_CSS)
    expect(declared.find(rule => rule.prelude === NATIVE_LEFT)!.declarations).toEqual(['order: 1 !important'])
    expect(declared.find(rule => rule.prelude === NATIVE_RIGHT)!.declarations).toEqual(['order: 2 !important'])
  })
})
