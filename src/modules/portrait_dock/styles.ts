/**
 * Suite-owned portrait dock stylesheet, ported from core `PortraitDock.module.css`. Inlined as a
 * string so the bundle does not depend on `.css` import semantics; every selector is scoped to the
 * module root or the `portrait-dock__` namespace.
 *
 * Placement is read from `data-placement`: `body` is core's fixed card (floating layer or the
 * narrow/coarse-pointer `mobileDock`), `side` is core's docked flex lane. Geometry arrives through
 * the `--portrait-dock-*` variables written by the runtime and the host preview.
 */
export const PORTRAIT_DOCK_CSS = `
[data-lumiverse-module='portrait_dock'] {
  --portrait-dock-border: var(--lumiverse-border-subtle, rgb(148 163 184 / 18%));
  --portrait-dock-control-bg: color-mix(in srgb, var(--lumiverse-surface, #111827) 90%, transparent);
  --portrait-dock-focus: var(--lumiverse-primary, #a78bfa);
  box-sizing: border-box;
  color: var(--lumiverse-text, #f8fafc);
  min-height: 0;
  min-width: 0;
}
[data-lumiverse-module='portrait_dock'] *,
[data-lumiverse-module='portrait_dock'] *::before,
[data-lumiverse-module='portrait_dock'] *::after { box-sizing: border-box; }
/* Core's ChatView.module.css flattens any [data-surface-id='portrait_dock.workspace'] in
   chat_surface_side to display: contents. The Suite root carries that marker so core hides its
   native panel, so it must reclaim its own box or the surface stretches over the whole column. */
[data-lumiverse-module='portrait_dock'][data-placement]:not([hidden]):not([data-open='false']) { display: flex !important; }
[data-lumiverse-module='portrait_dock'][hidden],
[data-lumiverse-module='portrait_dock'][data-open='false'] { display: none !important; }
[data-lumiverse-module='portrait_dock'][data-placement='body'] { animation: portraitDrawerIn 180ms cubic-bezier(0.2, 0.8, 0.2, 1); height: var(--portrait-dock-height, 520px); left: var(--portrait-dock-x, 0px); max-height: calc(100vh - 20px); max-width: calc(100vw - 20px); position: fixed; top: var(--portrait-dock-y, 0px); width: var(--portrait-dock-width, 360px); z-index: 10002; }
[data-lumiverse-module='portrait_dock'][data-placement='body'][data-mode='floating'] { animation: none; max-height: calc(100vh - 24px); max-width: calc(100vw - 24px); pointer-events: none; z-index: 10900; }
[data-lumiverse-module='portrait_dock'][data-placement='side'] { align-self: flex-start; display: flex; flex: 0 0 auto; height: var(--portrait-dock-height, 520px); max-height: 100%; min-height: 0; min-width: 0; position: relative; top: var(--portrait-dock-y, 0px); width: var(--portrait-dock-width, 360px); z-index: 30; }
.portrait-dock__surface { background: transparent; border: 1px solid var(--portrait-dock-border); border-radius: var(--lumiverse-radius-lg, 18px); box-shadow: var(--lumiverse-shadow-lg, 0 18px 48px rgb(0 0 0 / 32%)); cursor: move; display: grid; flex: 1 1 auto; height: 100%; isolation: isolate; min-height: 0; min-width: 0; overflow: hidden; pointer-events: auto; position: relative; touch-action: none; user-select: none; width: 100%; }
.portrait-dock__header { display: contents; }
.portrait-dock__name,
.portrait-dock__caption { display: none; }
.portrait-dock__figure { display: grid; height: 100%; margin: 0; min-height: 0; min-width: 0; overflow: hidden; place-items: stretch; }
.portrait-dock__image { display: block; height: 100%; min-height: 0; min-width: 0; object-fit: cover; object-position: center bottom; pointer-events: none; width: 100%; }
.portrait-dock__placeholder { align-items: center; background: var(--portrait-dock-control-bg); color: var(--lumiverse-text-muted, #b8b6c3); display: flex; inset: 0; justify-content: center; padding: 24px; position: absolute; text-align: center; }
.portrait-dock__placeholder[hidden] { display: none; }
.portrait-dock__controls { align-items: center; background: var(--portrait-dock-control-bg); border: 1px solid var(--portrait-dock-border); border-radius: 8px; box-shadow: var(--lumiverse-shadow-sm, 0 4px 12px rgb(0 0 0 / 22%)); display: inline-flex; gap: 2px; opacity: 0; padding: 3px; pointer-events: none; position: absolute; right: 6px; top: 6px; transition: opacity var(--lumiverse-transition-fast, 120ms); z-index: 5; }
.portrait-dock__controls[hidden] { display: none; }
.portrait-dock__surface:hover .portrait-dock__controls,
.portrait-dock__surface:focus-within .portrait-dock__controls { opacity: 1; pointer-events: auto; }
.portrait-dock__control { align-items: center; background: transparent; border: 0; border-radius: 6px; color: var(--lumiverse-text, #f8fafc); cursor: pointer; display: inline-flex; font: inherit; font-size: calc(11px * var(--lumiverse-font-scale, 1)); font-weight: 700; height: max(28px, var(--portrait-dock-hover-control-size, 28px)); justify-content: center; min-width: max(28px, var(--portrait-dock-hover-control-size, 28px)); padding: 0; transition: background var(--lumiverse-transition-fast, 120ms), color var(--lumiverse-transition-fast, 120ms), transform var(--lumiverse-transition-fast, 120ms); }
.portrait-dock__control:hover,
.portrait-dock__control:focus-visible { background: var(--lumiverse-surface-hover, rgb(148 163 184 / 14%)); color: var(--portrait-dock-focus); outline: 0; transform: translateY(-1px); }
.portrait-dock__control[aria-pressed='true'] { color: var(--portrait-dock-focus); }
.portrait-dock__size-menu { background: var(--portrait-dock-control-bg); border: 1px solid var(--portrait-dock-border); border-radius: 8px; box-shadow: var(--lumiverse-shadow-md, 0 12px 30px rgb(0 0 0 / 30%)); color: inherit; display: grid; gap: 2px; max-height: calc(100% - 54px); min-width: 180px; overflow: auto; padding: 4px; position: absolute; right: 6px; top: 46px; z-index: 6; }
.portrait-dock__size-menu[hidden] { display: none; }
.portrait-dock__size-menu > [role='separator'] { background: var(--portrait-dock-border); height: 1px; margin: 3px 2px; }
.portrait-dock__size-menu-item { background: transparent; border: 0; border-radius: 6px; color: inherit; cursor: pointer; font: inherit; font-size: calc(12px * var(--lumiverse-font-scale, 1)); padding: 7px 9px; text-align: left; }
.portrait-dock__size-menu-item:hover,
.portrait-dock__size-menu-item:focus-visible { background: var(--lumiverse-surface-hover, rgb(148 163 184 / 14%)); outline: 0; }
.portrait-dock__size-menu-item[data-active='true'] { color: var(--portrait-dock-focus); }
.portrait-dock__resize-handles { inset: 0; pointer-events: none; position: absolute; z-index: 4; }
.portrait-dock__resize-handle { background: transparent; border: 0; display: block; opacity: 0; padding: 0; pointer-events: auto; position: absolute; touch-action: none; }
.portrait-dock__surface:hover .portrait-dock__resize-handle,
.portrait-dock__surface:focus-within .portrait-dock__resize-handle { opacity: 1; }
.portrait-dock__resize-handle[data-resize-handle='n'], .portrait-dock__resize-handle[data-resize-handle='s'] { height: 10px; left: 12px; right: 12px; }
.portrait-dock__resize-handle[data-resize-handle='n'] { cursor: ns-resize; top: 0; }
.portrait-dock__resize-handle[data-resize-handle='s'] { bottom: 0; cursor: ns-resize; }
.portrait-dock__resize-handle[data-resize-handle='e'], .portrait-dock__resize-handle[data-resize-handle='w'] { bottom: 12px; top: 12px; width: 10px; }
.portrait-dock__resize-handle[data-resize-handle='e'] { cursor: ew-resize; right: 0; }
.portrait-dock__resize-handle[data-resize-handle='w'] { cursor: ew-resize; left: 0; }
.portrait-dock__resize-handle[data-resize-handle='ne'], .portrait-dock__resize-handle[data-resize-handle='nw'], .portrait-dock__resize-handle[data-resize-handle='se'], .portrait-dock__resize-handle[data-resize-handle='sw'] { height: 24px; width: 24px; }
.portrait-dock__resize-handle[data-resize-handle='ne'] { cursor: nesw-resize; right: 0; top: 0; }
.portrait-dock__resize-handle[data-resize-handle='nw'] { cursor: nwse-resize; left: 0; top: 0; }
.portrait-dock__resize-handle[data-resize-handle='se'] { bottom: 0; cursor: nwse-resize; right: 0; }
.portrait-dock__resize-handle[data-resize-handle='sw'] { bottom: 0; cursor: nesw-resize; left: 0; }
.portrait-dock__resize-handle[data-resize-handle='ne']::after,
.portrait-dock__resize-handle[data-resize-handle='nw']::after,
.portrait-dock__resize-handle[data-resize-handle='se']::after,
.portrait-dock__resize-handle[data-resize-handle='sw']::after { border-color: color-mix(in srgb, var(--portrait-dock-focus) 72%, white); border-style: solid; content: ''; height: 9px; opacity: 0; position: absolute; transition: opacity var(--lumiverse-transition-fast, 120ms); width: 9px; }
.portrait-dock__surface:hover .portrait-dock__resize-handle[data-resize-handle]::after,
.portrait-dock__resize-handle:focus-visible::after { opacity: 1; }
.portrait-dock__resize-handle[data-resize-handle='ne']::after { border-width: 2px 2px 0 0; right: 4px; top: 4px; }
.portrait-dock__resize-handle[data-resize-handle='nw']::after { border-width: 2px 0 0 2px; left: 4px; top: 4px; }
.portrait-dock__resize-handle[data-resize-handle='se']::after { border-width: 0 2px 2px 0; bottom: 4px; right: 4px; }
.portrait-dock__resize-handle[data-resize-handle='sw']::after { border-width: 0 0 2px 2px; bottom: 4px; left: 4px; }
@media (prefers-reduced-motion: reduce) {
  [data-lumiverse-module='portrait_dock'][data-placement='body'] { animation: none; }
  .portrait-dock__controls { transition: none; }
}
@keyframes portraitDrawerIn {
  from { opacity: 0; transform: translateY(14px) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
`
