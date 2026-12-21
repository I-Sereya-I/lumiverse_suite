/** Every selector is scoped under the module root attribute so host styles and other modules are untouched. */
const M = '[data-lumiverse-module="quick_toolbar"]'

export const SUITE_TOOLBAR_CSS = `
${M} { box-sizing: border-box; font-size: calc(12px * var(--lumiverse-font-scale, 1)); color: var(--lumiverse-text, #e8e4f0); }
${M} *, ${M} *::before, ${M} *::after { box-sizing: border-box; }
${M}.lumiverse-quick-toolbar--v2 { width: 100%; min-width: 0; position: relative; }
${M}.lumiverse-quick-toolbar--v1 { position: fixed; z-index: 50; display: inline-flex; align-items: center; padding: 4px; border-radius: 12px; background: var(--lumiverse-bg-elevated, #1c1826); border: 1px solid var(--lumiverse-border, rgba(255,255,255,.12)); box-shadow: 0 8px 24px rgba(0,0,0,.3); }
${M}.lumiverse-quick-toolbar--v1.lumiverse-quick-toolbar--vertical .lumiverse-quick-toolbar__strip { flex-direction: column; width: auto; }
${M}.lumiverse-quick-toolbar__strip { display: flex; align-items: center; gap: 6px; min-width: 0; width: 100%; overflow: hidden; }
${M}.lumiverse-quick-toolbar--v2.lumiverse-quick-toolbar--fill { width: 100%; flex: 1 1 auto; min-width: 0; }
${M}.lumiverse-quick-toolbar--v2.lumiverse-quick-toolbar--fill .lumiverse-quick-toolbar__strip { width: 100%; flex: 1 1 auto; min-width: 0; }
[data-spindle-ext-id="lumiverse_suite"][data-dock-fill="true"]:has(> ${M}) { width: 100%; flex: 1 1 auto; min-width: 0; }
${M}.lumiverse-quick-toolbar__action, ${M}.lumiverse-quick-toolbar__overflow, ${M}.lumiverse-quick-toolbar__customize-open, ${M}.lumiverse-quick-toolbar__grip { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 4px 10px; border-radius: 8px; border: 1px solid var(--lumiverse-border, rgba(255,255,255,.12)); background: var(--lumiverse-fill-subtle, rgba(255,255,255,.04)); color: inherit; font: inherit; cursor: pointer; white-space: nowrap; flex: 0 0 auto; transition: background var(--lumiverse-transition-fast, 120ms) ease; }
${M}.lumiverse-quick-toolbar__action:hover, ${M}.lumiverse-quick-toolbar__overflow:hover, ${M}.lumiverse-quick-toolbar__customize-open:hover, ${M}.lumiverse-quick-toolbar__grip:hover { background: var(--lumiverse-fill-hover, rgba(255,255,255,.08)); }
${M} button:focus-visible { outline: 2px solid var(--lumiverse-primary, #8b7cf6); outline-offset: 2px; }
${M} [aria-pressed="true"] { background: var(--lumiverse-primary-015, rgba(139,124,246,.15)); border-color: var(--lumiverse-primary, #8b7cf6); }
${M}.lumiverse-quick-toolbar--v2 .lumiverse-quick-toolbar__action { min-height: max(32px, calc(var(--lumiverse-quick-toolbar-icon-size, 28px) + 12px)); }
${M}.lumiverse-quick-toolbar--compact .lumiverse-quick-toolbar__action { min-height: 26px; padding: 2px 8px; }
${M}.lumiverse-quick-toolbar__label { font-size: var(--lumiverse-quick-toolbar-label-size, 11px); }
${M}.lumiverse-quick-toolbar__glyph { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; line-height: 0; color: inherit; }
${M}.lumiverse-quick-toolbar__icon { display: block; flex: 0 0 auto; overflow: visible; }
${M}.lumiverse-quick-toolbar__label--hidden { display: none; }
${M}.lumiverse-quick-toolbar__action[hidden], ${M}.lumiverse-quick-toolbar__overflow[hidden] { display: none; }
${M}.lumiverse-quick-toolbar__grip { cursor: grab; touch-action: none; padding: 4px 6px; }
${M}.lumiverse-quick-toolbar__menu { position: absolute; z-index: 40; right: 0; top: calc(100% + 6px); display: flex; flex-direction: column; gap: 4px; min-width: 180px; padding: 6px; border-radius: 10px; background: var(--lumiverse-bg-elevated, #1c1826); border: 1px solid var(--lumiverse-border, rgba(255,255,255,.12)); box-shadow: 0 10px 30px rgba(0,0,0,.35); }
${M}.lumiverse-quick-toolbar__menu[hidden] { display: none; }
${M}.lumiverse-quick-toolbar__menu-item { text-align: left; padding: 6px 8px; border-radius: 8px; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }
${M}.lumiverse-quick-toolbar__menu-item:hover { background: var(--lumiverse-fill-hover, rgba(255,255,255,.08)); }
${M}.lumiverse-quick-toolbar__customize { position: fixed; left: 16px; right: 16px; bottom: 16px; z-index: 60; max-height: 60vh; overflow: auto; padding: 12px; border-radius: 12px; background: var(--lumiverse-bg-elevated, #1c1826); border: 1px solid var(--lumiverse-border, rgba(255,255,255,.12)); box-shadow: 0 12px 36px rgba(0,0,0,.4); }
${M}.lumiverse-quick-toolbar__customize[hidden] { display: none; }
${M}.lumiverse-quick-toolbar__customize h2 { margin: 0 0 8px; font-size: 13px; font-weight: 600; }
${M}.lumiverse-quick-toolbar__search { width: 100%; margin-bottom: 8px; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--lumiverse-border, rgba(255,255,255,.12)); background: var(--lumiverse-bg, #111); color: inherit; font: inherit; }
${M}.lumiverse-quick-toolbar__customize-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
${M}.lumiverse-quick-toolbar__customize-list li { display: flex; align-items: center; gap: 6px; }
${M}.lumiverse-quick-toolbar__customize-action { flex: 1 1 auto; text-align: left; min-height: 30px; padding: 4px 8px; border-radius: 8px; border: 1px solid var(--lumiverse-border, rgba(255,255,255,.12)); background: var(--lumiverse-fill-subtle, rgba(255,255,255,.04)); color: inherit; font: inherit; cursor: pointer; }
${M}.lumiverse-quick-toolbar__move-up, ${M}.lumiverse-quick-toolbar__move-down, ${M}.lumiverse-quick-toolbar__close { min-height: 30px; min-width: 30px; border-radius: 8px; border: 1px solid var(--lumiverse-border, rgba(255,255,255,.12)); background: transparent; color: inherit; font: inherit; cursor: pointer; }
${M}.lumiverse-quick-toolbar__close { margin-top: 8px; }
`

const SUITE_ROOT_EXCLUSIONS = ':not([data-spindle-ext-id]):not([data-lumiverse-module="quick_toolbar"])'

/**
 * Hides core's own QuickToolbar while a Suite toolbar of that variant is mounted.
 * V2 targets core's docked root inside chat_top_dock. V1 targets core's floating
 * root, which core portals to document.body. The Suite's own roots are excluded
 * by both attributes. Each rule is added with the mount and disposed with it.
 */
export const CORE_TOOLBAR_HIDE_CSS: Readonly<Record<'v1' | 'v2', string>> = Object.freeze({
  v2: `[data-spindle-mount="chat_top_dock"] [data-component="QuickToolbar"]${SUITE_ROOT_EXCLUSIONS} { display: none !important; }`,
  v1: `[data-component="QuickToolbar"]${SUITE_ROOT_EXCLUSIONS}:not([data-quick-toolbar-placement="chat_top_dock"]) { display: none !important; }`,
})
